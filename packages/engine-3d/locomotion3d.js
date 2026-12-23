// stick-it v3.0 — Unreal/Blender-style 3D root-motion gait solver, exact 2-bone analytical IK,
// and single-owner prop handoff resolver. ZERO dependencies. Eliminates foot sliding/skating!

import { clamp, dist3, ease, lerp, lerp3 } from './physics3d.js';

function norm3(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1e-6;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Exact 3D two-bone analytical IK solver (hips->knee->foot or shoulder->elbow->hand).
 * Returns world positions of `mid` (knee/elbow) and `end` (foot/hand) plus pitch/bend angles.
 */
export function solveTwoBoneIK3D(root, target, l1, l2, poleDir = { x: 0, y: 0, z: 1 }) {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const rawD = Math.hypot(dx, dy, dz) || 1e-6;
  const minR = Math.abs(l1 - l2) + 0.01;
  const maxR = l1 + l2 - 0.005;
  const d = clamp(rawD, minR, maxR);
  const dir = { x: dx / rawD, y: dy / rawD, z: dz / rawD };

  // Law of cosines: distance along root->target to knee projection
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Gram-Schmidt orthogonalize poleDir against dir
  const pDot = dot3(poleDir, dir);
  let bend = { x: poleDir.x - dir.x * pDot, y: poleDir.y - dir.y * pDot, z: poleDir.z - dir.z * pDot };
  if (Math.hypot(bend.x, bend.y, bend.z) < 1e-4) {
    bend = Math.abs(dir.y) < 0.9 ? cross3(dir, { x: 0, y: 1, z: 0 }) : cross3(dir, { x: 1, y: 0, z: 0 });
  }
  bend = norm3(bend);

  const mid = {
    x: root.x + dir.x * (l1 * cosA) + bend.x * (l1 * sinA),
    y: root.y + dir.y * (l1 * cosA) + bend.y * (l1 * sinA),
    z: root.z + dir.z * (l1 * cosA) + bend.z * (l1 * sinA),
  };
  const end = {
    x: root.x + dir.x * d,
    y: root.y + dir.y * d,
    z: root.z + dir.z * d,
  };
  return { root: { ...root }, mid, end, clamped: rawD > maxR };
}

/**
 * Convert world hip->knee->foot vectors into local Euler X rotations (rig +Z forward, +Y up, limb -Y down).
 */
export function solveLegAnglesLocal(hipWorld, footWorld, yawRad, thighLen = 0.44, shinLen = 0.44) {
  const cy = Math.cos(-yawRad);
  const sy = Math.sin(-yawRad);
  const dx = footWorld.x - hipWorld.x;
  const dy = footWorld.y - hipWorld.y;
  const dz = footWorld.z - hipWorld.z;
  // Rotate into actor local space (+Z forward, +Y up)
  const localX = dx * cy - dz * sy;
  const localZ = dx * sy + dz * cy;
  const localY = dy;

  const planarD = Math.hypot(localY, localZ);
  const maxR = thighLen + shinLen - 0.005;
  const minR = Math.abs(thighLen - shinLen) + 0.01;
  const d = clamp(planarD, minR, maxR);

  // Angle of hip->foot line from straight down (-Y) toward forward (+Z)
  const baseAngle = Math.atan2(localZ, -localY);
  const cosHip = clamp((thighLen * thighLen + d * d - shinLen * shinLen) / (2 * thighLen * d), -1, 1);
  const hipOffset = Math.acos(cosHip);
  // Knee bends backward (positive rotation.x rotates -Y toward -Z in Three.js right-handed coords: wait verify!)
  // Right-handed +X axis: rotating (0, -1, 0) by +theta around +X yields (0, -cos(t), -sin(t)) -> BACKWARD!
  // So negative rotation.x swings thigh FORWARD (+Z), positive rotation.x bends knee BACKWARD (-Z)!
  const thighLocalX = -(baseAngle + hipOffset);
  const cosKnee = clamp((thighLen * thighLen + shinLen * shinLen - d * d) / (2 * thighLen * shinLen), -1, 1);
  const kneeBend = Math.PI - Math.acos(cosKnee); // 0 = straight, >0 = bent back
  const hipRollZ = Math.atan2(localX, Math.max(0.1, -localY)) * 0.65;
  return { hipRotX: thighLocalX, hipRotZ: hipRollZ, kneeRotX: kneeBend };
}

/**
 * Pre-bake a deterministic, ZERO-SLIDE foot-locked walk or run cycle along ANY 3D path!
 * During stance phase each foot's world coordinate is MATHEMATICALLY FROZEN to (px, groundY, pz).
 * During swing phase it steps along a smooth cycloid arc from the old plant to the next landing spot.
 */
export function prebakeFootLockedGait3D(spec = {}, fps = 24) {
  const start = spec.startPos || [0, 0, 0];
  const end = spec.endPos || start;
  const p0 = { x: start[0], y: start[1], z: start[2] };
  const p1 = { x: end[0], y: end[1], z: end[2] };
  const dur = Math.max(0.1, spec.durationSec ?? 1.0);
  const scale = spec.scale ?? 1.0;
  const groundY = spec.groundY ?? p0.y;
  const easeName = spec.ease || 'sine_in_out';
  const isRun = !!spec.isRun;

  const hipOffsetX = 0.09 * scale;
  const legMax = (spec.thighLen ?? 0.44) * scale + (spec.shinLen ?? 0.44) * scale;
  const baseHipH = (isRun ? 0.86 : 0.89) * scale;
  const strideLen = (spec.stepLength ?? (isRun ? 0.92 : 0.62)) * scale;
  const stepHeight = (spec.stepHeight ?? (isRun ? 0.28 : 0.14)) * scale;

  const totalDist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  const fwd = totalDist > 1e-4 ? { x: (p1.x - p0.x) / totalDist, z: (p1.z - p0.z) / totalDist } : { x: 0, z: 1 };
  const right = { x: fwd.z, z: -fwd.x }; // +X in actor local when facing +Z
  const defaultYaw = Math.atan2(fwd.x, fwd.z);

  const frameCount = Math.max(2, Math.round(dur * fps) + 1);
  const dt = dur / Math.max(1, frameCount - 1);

  const footSpot = (center, sideSign, ahead = 0) => ({
    x: center.x + right.x * (hipOffsetX * sideSign) + fwd.x * ahead,
    y: groundY,
    z: center.z + right.z * (hipOffsetX * sideSign) + fwd.z * ahead,
  });

  // Initial planted feet under start position
  let leftPlant = footSpot(p0, 1, 0);
  let rightPlant = footSpot(p0, -1, 0);
  let activeSwing = null; // { side: 'L'|'R', from, to, t0, t1 }
  let nextSide = 'L';
  let lastMoveTime = 0;

  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    const t = i * dt;
    const u = clamp(t / dur, 0, 1);
    const ue = ease(easeName, u);
    const center = lerp3(p0, p1, ue);

    // Estimate instantaneous ground velocity from central difference along ease curve
    const uNext = clamp((t + dt * 0.5) / dur, 0, 1);
    const uPrev = clamp((t - dt * 0.5) / dur, 0, 1);
    const cNext = lerp3(p0, p1, ease(easeName, uNext));
    const cPrev = lerp3(p0, p1, ease(easeName, uPrev));
    const speed = Math.hypot(cNext.x - cPrev.x, cNext.z - cPrev.z) / Math.max(1e-4, (uNext - uPrev) * dur);
    if (speed > 0.05) lastMoveTime = t;

    // Trigger a new step whenever the furthest-behind foot lags behind the hip center beyond threshold!
    if (!activeSwing && totalDist > 0.08) {
      const lErr = (center.x - leftPlant.x) * fwd.x + (center.z - leftPlant.z) * fwd.z;
      const rErr = (center.x - rightPlant.x) * fwd.x + (center.z - rightPlant.z) * fwd.z;
      const trigDist = u > 0.92 ? 0.08 * scale : strideLen * 0.48;
      const wantL = nextSide === 'L' && lErr > trigDist;
      const wantR = nextSide === 'R' && rErr > trigDist;
      const either = (lErr > trigDist * 1.15 ? 'L' : (rErr > trigDist * 1.15 ? 'R' : null));
      const pick = wantL ? 'L' : (wantR ? 'R' : either);
      if (pick) {
        const swingDur = clamp((strideLen / Math.max(0.55, speed)) * (isRun ? 0.48 : 0.46), 0.16, 0.36);
        // Predictive lead placement so foot lands ahead of hips (zero slide while body passes over!)
        const lead = u > 0.88 ? 0 : Math.min(strideLen * 0.52, speed * swingDur * 0.55);
        const destCenter = lerp3(p0, p1, ease(easeName, clamp((t + swingDur) / dur, 0, 1)));
        const sideSign = pick === 'L' ? 1 : -1;
        const targetPos = footSpot(destCenter, sideSign, lead);
        const fromPos = pick === 'L' ? { ...leftPlant } : { ...rightPlant };
        // Skip degenerate tiny shuffles at very end
        if (dist3(fromPos, targetPos) > 0.03 * scale) {
          activeSwing = { side: pick, from: fromPos, to: targetPos, t0: t, t1: Math.min(dur, t + swingDur) };
          nextSide = pick === 'L' ? 'R' : 'L';
        }
      }
    }

    let leftFoot = { ...leftPlant };
    let rightFoot = { ...rightPlant };
    let leftPlanted = true;
    let rightPlanted = true;

    if (activeSwing) {
      const su = clamp((t - activeSwing.t0) / Math.max(1e-4, activeSwing.t1 - activeSwing.t0), 0, 1);
      const lift = Math.sin(su * Math.PI) * stepHeight;
      const cur = {
        x: lerp(activeSwing.from.x, activeSwing.to.x, ease('sine_in_out', su)),
        y: groundY + lift,
        z: lerp(activeSwing.from.z, activeSwing.to.z, ease('sine_in_out', su)),
      };
      if (activeSwing.side === 'L') {
        leftFoot = cur;
        leftPlanted = false;
      } else {
        rightFoot = cur;
        rightPlanted = false;
      }
      if (su >= 1 - 1e-4) {
        if (activeSwing.side === 'L') leftPlant = { ...activeSwing.to, y: groundY };
        else rightPlant = { ...activeSwing.to, y: groundY };
        activeSwing = null;
      }
    }

    // Clamp hip height so BOTH planted legs are always reachable (never stretch-detaches foot from floor!)
    const lDistXZ = Math.hypot(center.x + right.x * hipOffsetX - leftFoot.x, center.z + right.z * hipOffsetX - leftFoot.z);
    const rDistXZ = Math.hypot(center.x - right.x * hipOffsetX - rightFoot.x, center.z - right.z * hipOffsetX - rightFoot.z);
    const maxHipL = Math.sqrt(Math.max(0.04, legMax * legMax - Math.min(legMax * 0.96, lDistXZ) ** 2));
    const maxHipR = Math.sqrt(Math.max(0.04, legMax * legMax - Math.min(legMax * 0.96, rDistXZ) ** 2));
    const bob = activeSwing ? Math.sin(clamp((t - activeSwing.t0) / Math.max(1e-4, activeSwing.t1 - activeSwing.t0), 0, 1) * Math.PI) * (isRun ? 0.055 : 0.025) * scale : 0;
    const pelvisY = Math.min(baseHipH + bob, maxHipL * 0.99, maxHipR * 0.99) + (leftPlanted || rightPlanted ? 0 : (isRun ? 0.06 * scale : 0));

    // Lateral weight shift toward stance leg
    const sway = (leftPlanted && !rightPlanted) ? 0.025 * scale : ((rightPlanted && !leftPlanted) ? -0.025 * scale : 0);
    const pelvisWorld = {
      x: center.x + right.x * sway,
      y: groundY + pelvisY,
      z: center.z + right.z * sway,
    };

    const hipLWorld = { x: pelvisWorld.x + right.x * hipOffsetX, y: pelvisWorld.y - 0.02 * scale, z: pelvisWorld.z + right.z * hipOffsetX };
    const hipRWorld = { x: pelvisWorld.x - right.x * hipOffsetX, y: pelvisWorld.y - 0.02 * scale, z: pelvisWorld.z - right.z * hipOffsetX };
    const legL = solveLegAnglesLocal(hipLWorld, leftFoot, defaultYaw, 0.44 * scale, 0.44 * scale);
    const legR = solveLegAnglesLocal(hipRWorld, rightFoot, defaultYaw, 0.44 * scale, 0.44 * scale);

    // Opposite natural arm swing proportional to foot stride!
    const armSwing = clamp(((leftFoot.x - rightFoot.x) * fwd.x + (leftFoot.z - rightFoot.z) * fwd.z) / Math.max(0.1, strideLen), -1, 1);
    frames.push({
      t,
      pos: pelvisWorld,
      rootPos: { x: center.x, y: groundY, z: center.z },
      pelvisLocalY: pelvisY / scale,
      yawDeg: (defaultYaw * 180) / Math.PI,
      speed,
      leftFoot,
      rightFoot,
      leftPlanted,
      rightPlanted,
      legL,
      legR,
      armSwing,
      torsoLeanX: clamp(speed * (isRun ? 0.085 : 0.055), 0, 0.38),
      armLRotX: armSwing * (isRun ? 0.85 : 0.45),
      armRRotX: -armSwing * (isRun ? 0.85 : 0.45),
    });
  }

  return { frames, dt, dur, groundY, yawDeg: (defaultYaw * 180) / Math.PI, lastMoveTime };
}

/**
 * Sample a pre-baked zero-slide gait table at local time `localT`.
 */
export function sampleGait3D(baked, localT) {
  if (!baked || !baked.frames.length) return null;
  const fIdx = clamp(localT / Math.max(1e-4, baked.dt), 0, baked.frames.length - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(baked.frames.length - 1, i0 + 1);
  const f = fIdx - i0;
  const a = baked.frames[i0];
  const b = baked.frames[i1];
  return {
    rootPos: lerp3(a.rootPos, b.rootPos, f),
    pelvisLocalY: lerp(a.pelvisLocalY, b.pelvisLocalY, f),
    yawDeg: a.yawDeg,
    speed: lerp(a.speed, b.speed, f),
    leftFoot: lerp3(a.leftFoot, b.leftFoot, f),
    rightFoot: lerp3(a.rightFoot, b.rightFoot, f),
    leftPlanted: f < 0.5 ? a.leftPlanted : b.leftPlanted,
    rightPlanted: f < 0.5 ? a.rightPlanted : b.rightPlanted,
    legL: { hipRotX: lerp(a.legL.hipRotX, b.legL.hipRotX, f), hipRotZ: lerp(a.legL.hipRotZ, b.legL.hipRotZ, f), kneeRotX: lerp(a.legL.kneeRotX, b.legL.kneeRotX, f) },
    legR: { hipRotX: lerp(a.legR.hipRotX, b.legR.hipRotX, f), hipRotZ: lerp(a.legR.hipRotZ, b.legR.hipRotZ, f), kneeRotX: lerp(a.legR.kneeRotX, b.legR.kneeRotX, f) },
    torsoLeanX: lerp(a.torsoLeanX, b.torsoLeanX, f),
    armLRotX: lerp(a.armLRotX, b.armLRotX, f),
    armRRotX: lerp(a.armRRotX, b.armRRotX, f),
  };
}

/**
 * Resolve SINGLE-OWNER prop attachment/handoff at time `t`.
 * Impossible for a prop to float or double-render during handoff!
 * Example ownership list:
 *   [{ startSec: 0, owner: "world", pos: [2, 1.1, 0] }, { startSec: 2.0, owner: "hero.hand_r" }, { startSec: 4.5, owner: "cust.hand_r" }]
 */
export function resolvePropOwnerAt(ownership = [], t = 0) {
  let active = { startSec: 0, owner: 'world', pos: [0, 0, 0], offset: [0, 0, 0], rotDeg: [0, 0, 0] };
  for (const seg of ownership) {
    if (t >= (seg.startSec ?? 0)) active = seg;
  }
  return active;
}
