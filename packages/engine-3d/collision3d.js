// stick-it v3.0 — Hard spatial collision, foot-slide, ground-contact & camera-occlusion QA.
// Replaces naive point-distance-only checks with real Unreal/Blender-style solid-volume audits!

import { clamp, dist3 } from './physics3d.js';

export function makeAABB(minOrCenter, maxOrSize, isCenterSize = false) {
  if (isCenterSize) {
    const [cx, cy, cz] = minOrCenter;
    const [sx, sy, sz] = maxOrSize;
    return {
      min: { x: cx - sx * 0.5, y: cy - sy * 0.5, z: cz - sz * 0.5 },
      max: { x: cx + sx * 0.5, y: cy + sy * 0.5, z: cz + sz * 0.5 },
    };
  }
  return {
    min: { x: minOrCenter[0], y: minOrCenter[1], z: minOrCenter[2] },
    max: { x: maxOrSize[0], y: maxOrSize[1], z: maxOrSize[2] },
  };
}

/**
 * Check penetration depth between a vertical actor capsule (standing from footY to footY + height)
 * and a solid world AABB. Returns depth > 0 when actor body penetrates inside the solid prop!
 */
export function capsuleVsAABBOverlap(pos, radius = 0.22, height = 1.78, box) {
  const footY = pos.y;
  const headY = pos.y + height;
  // Vertical interval overlap check (ignore tiny floor contact <= 0.04m)
  if (headY <= box.min.y + 0.04 || footY >= box.max.y - 0.04) return 0;

  const cx = clamp(pos.x, box.min.x, box.max.x);
  const cz = clamp(pos.z, box.min.z, box.max.z);
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const distXZ = Math.hypot(dx, dz);

  // If actor center is strictly inside XZ footprint, return exact escape depth!
  if (distXZ < 1e-6) {
    const penX = Math.min(pos.x - box.min.x, box.max.x - pos.x);
    const penZ = Math.min(pos.z - box.min.z, box.max.z - pos.z);
    return radius + Math.min(penX, penZ);
  }
  return Math.max(0, radius - distXZ);
}

/**
 * Check penetration depth between two standing vertical actor capsules.
 */
export function capsuleVsCapsuleOverlap(aPos, aRad, aH, bPos, bRad, bH) {
  if (aPos.y + aH <= bPos.y + 0.04 || bPos.y + bH <= aPos.y + 0.04) return 0;
  const d = Math.hypot(aPos.x - bPos.x, aPos.z - bPos.z);
  return Math.max(0, (aRad + bRad) - d);
}

/**
 * Slab-method ray vs AABB intersection test. Returns hit distance `t` in [0, maxDist] or null.
 */
export function rayVsAABB(origin, dir, maxDist, box) {
  let tMin = 0;
  let tMax = maxDist;
  for (const ax of ['x', 'y', 'z']) {
    const d = dir[ax];
    const o = origin[ax];
    if (Math.abs(d) < 1e-8) {
      if (o < box.min[ax] || o > box.max[ax]) return null;
    } else {
      let t1 = (box.min[ax] - o) / d;
      let t2 = (box.max[ax] - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  return tMin >= 0.02 && tMin <= maxDist ? tMin : null;
}

/**
 * HARD QA GATE #1 — Foot Slide / Moonwalk Detector!
 * Measures max horizontal world drift of each foot across consecutive planted stance frames.
 */
export function auditFootSlide(bakedGaits = [], maxDriftMeters = 0.035) {
  const warnings = [];
  let maxDrift = 0;
  for (const g of bakedGaits) {
    const frames = g.frames || [];
    for (let i = 1; i < frames.length; i++) {
      const prev = frames[i - 1];
      const cur = frames[i];
      if (prev.leftPlanted && cur.leftPlanted) {
        const d = Math.hypot(cur.leftFoot.x - prev.leftFoot.x, cur.leftFoot.z - prev.leftFoot.z);
        if (d > maxDrift) maxDrift = d;
        if (d > maxDriftMeters) {
          warnings.push({ actor: g.actorId, foot: 'left', time: Number(cur.t.toFixed(2)), driftMeters: Number(d.toFixed(4)), message: `${g.actorId} left foot slid ${d.toFixed(3)}m at t=${cur.t.toFixed(2)}s` });
        }
      }
      if (prev.rightPlanted && cur.rightPlanted) {
        const d = Math.hypot(cur.rightFoot.x - prev.rightFoot.x, cur.rightFoot.z - prev.rightFoot.z);
        if (d > maxDrift) maxDrift = d;
        if (d > maxDriftMeters) {
          warnings.push({ actor: g.actorId, foot: 'right', time: Number(cur.t.toFixed(2)), driftMeters: Number(d.toFixed(4)), message: `${g.actorId} right foot slid ${d.toFixed(3)}m at t=${cur.t.toFixed(2)}s` });
        }
      }
    }
  }
  return { ok: warnings.length === 0, maxDriftMeters: Number(maxDrift.toFixed(4)), toleranceMeters: maxDriftMeters, warnings: warnings.slice(0, 12) };
}

/**
 * HARD QA GATE #2 — Solid Interpenetration Detector (actor↔actor + actor↔solid prop/wall/closed door)!
 */
export function auditInterpenetration(samples = [], solidBoxes = [], { toleranceMeters = 0.045 } = {}) {
  const warnings = [];
  let maxPen = 0;
  for (const s of samples) {
    const actors = s.actors || [];
    // Actor vs actor
    for (let i = 0; i < actors.length; i++) {
      for (let j = i + 1; j < actors.length; j++) {
        const a = actors[i], b = actors[j];
        const pen = capsuleVsCapsuleOverlap(a.pos, a.radius ?? 0.22, a.height ?? 1.78, b.pos, b.radius ?? 0.22, b.height ?? 1.78);
        if (pen > maxPen) maxPen = pen;
        if (pen > toleranceMeters) {
          warnings.push({ kind: 'actor_actor', time: Number(s.t.toFixed(2)), a: a.id, b: b.id, depthMeters: Number(pen.toFixed(3)), message: `${a.id} overlaps ${b.id} by ${pen.toFixed(3)}m at t=${s.t.toFixed(2)}s` });
        }
      }
    }
    // Actor vs solid world boxes (dynamic callback supports opening doors!)
    const activeBoxes = typeof solidBoxes === 'function' ? solidBoxes(s.t) : solidBoxes;
    for (const a of actors) {
      for (const box of activeBoxes) {
        if (box.walkable) continue;
        const pen = capsuleVsAABBOverlap(a.pos, a.radius ?? 0.20, a.height ?? 1.78, box);
        if (pen > maxPen) maxPen = pen;
        if (pen > toleranceMeters) {
          warnings.push({ kind: 'actor_prop', time: Number(s.t.toFixed(2)), actor: a.id, prop: box.id || 'solid', depthMeters: Number(pen.toFixed(3)), message: `${a.id} clips into '${box.id || 'solid'}' by ${pen.toFixed(3)}m at t=${s.t.toFixed(2)}s` });
        }
      }
    }
  }
  return { ok: warnings.length === 0, maxDepthMeters: Number(maxPen.toFixed(4)), toleranceMeters, warnings: warnings.slice(0, 12) };
}

/**
 * HARD QA GATE #3 — Camera Occlusion Detector!
 * Catches BOTH solid stage meshes (walls, doors, cars) AND foreground non-focus actors
 * blocking the camera sightline between `camPos` and `target` / `focusHead`!
 */
export function auditCameraOcclusion(camSamples = [], occluderBoxesFn, actorBoxesFn = null) {
  const warnings = [];
  for (const s of camSamples) {
    const target = s.focusHead || s.look;
    const dx = target.x - s.pos.x;
    const dy = target.y - s.pos.y;
    const dz = target.z - s.pos.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.1) continue;
    const dir = { x: dx / len, y: dy / len, z: dz / len };
    const boxes = typeof occluderBoxesFn === 'function' ? occluderBoxesFn(s.t, s.focusActor) : occluderBoxesFn;
    let blocked = false;
    for (const box of boxes) {
      if (box.walkable || box.transparent) continue;
      // Stop ray slightly before target so the target's own bounding box doesn't self-occlude
      const hit = rayVsAABB(s.pos, dir, Math.max(0.05, len - 0.35), box);
      if (hit !== null) {
        warnings.push({ kind: 'prop_blocker', shot: s.shotId, time: Number(s.t.toFixed(2)), blocker: box.id || 'mesh', distMeters: Number(hit.toFixed(2)), message: `Shot '${s.shotId}' occluded by '${box.id || 'mesh'}' ${hit.toFixed(2)}m from lens at t=${s.t.toFixed(2)}s` });
        blocked = true;
        break;
      }
    }
    if (!blocked && actorBoxesFn && s.focusActor) {
      const aBoxes = typeof actorBoxesFn === 'function' ? actorBoxesFn(s.t, s.focusActor) : actorBoxesFn;
      for (const ab of aBoxes) {
        if (ab.id === s.focusActor) continue;
        // Stop ray 0.22m short of focus actor's face center so adjacent side-by-side contact never false-triggers
        const hit = rayVsAABB(s.pos, dir, Math.max(0.05, len - 0.22), ab);
        if (hit !== null) {
          warnings.push({ kind: 'actor_blocker', shot: s.shotId, time: Number(s.t.toFixed(2)), blocker: ab.id, distMeters: Number(hit.toFixed(2)), message: `Shot '${s.shotId}' focus '${s.focusActor}' blocked by actor '${ab.id}' ${hit.toFixed(2)}m from lens at t=${s.t.toFixed(2)}s` });
          break;
        }
      }
    }
  }
  return { ok: warnings.length === 0, warnings: warnings.slice(0, 12) };
}

/**
 * HARD QA GATE #4 — Ground Contact Detector!
 * Verifies grounded actors are neither floating above nor sunk below their true support surface.
 */
export function auditGroundContact(samples = [], supportYFn = () => 0, toleranceMeters = 0.04) {
  const warnings = [];
  let maxGap = 0;
  for (const s of samples) {
    for (const a of s.actors || []) {
      if (a.airborne) continue;
      const gy = supportYFn(a.pos, s.t);
      const gap = Math.abs(a.pos.y - gy);
      if (gap > maxGap) maxGap = gap;
      if (gap > toleranceMeters) {
        warnings.push({ actor: a.id, time: Number(s.t.toFixed(2)), gapMeters: Number(gap.toFixed(3)), message: `${a.id} ${a.pos.y > gy ? 'floating' : 'sunk'} ${gap.toFixed(3)}m vs surface at t=${s.t.toFixed(2)}s` });
      }
    }
  }
  return { ok: warnings.length === 0, maxGapMeters: Number(maxGap.toFixed(4)), toleranceMeters, warnings: warnings.slice(0, 12) };
}
