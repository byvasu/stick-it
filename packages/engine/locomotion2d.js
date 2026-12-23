// stick-it v3.0 — 2D exact two-bone analytical IK, foot-locked zero-slide walk solver & collision QA.
// Zero dependencies. Mirrors packages/engine-3d/locomotion3d.js for crisp 2D scenes!

import { clamp, ease, lerp } from './math.js';

/**
 * Exact 2D analytical 2-bone IK solver (+Y down canvas coords).
 * `bendSign`: +1 bends knee/elbow in +perp direction (forward knee), -1 bends backward.
 */
export function solveTwoBoneIK2D(root, target, l1, l2, bendSign = 1) {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawD = Math.hypot(dx, dy) || 1e-6;
  const minR = Math.abs(l1 - l2) + 0.5;
  const maxR = l1 + l2 - 0.5;
  const d = clamp(rawD, minR, maxR);
  const ux = dx / rawD;
  const uy = dy / rawD;
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const px = -uy * bendSign;
  const py = ux * bendSign;
  return {
    root: { ...root },
    mid: { x: root.x + ux * (l1 * cosA) + px * (l1 * sinA), y: root.y + uy * (l1 * cosA) + py * (l1 * sinA) },
    end: { x: root.x + ux * d, y: root.y + uy * d },
  };
}

/**
 * Pre-bake a ZERO-SLIDE foot-locked 2D walk cycle across `[x0 -> x1]` on `groundY`.
 * During stance phase, each foot's world X coordinate is frozen strictly until swing phase!
 */
export function prebakeFootLockedGait2D({
  x0 = 0,
  x1 = 400,
  groundY = 600,
  durationSec = 2.0,
  fps = 24,
  hipHeight = 82,
  stepLength = 62,
  stepHeight = 20,
  easeName = 'sine_in_out',
} = {}) {
  const dir = x1 >= x0 ? 1 : -1;
  const dist = Math.abs(x1 - x0);
  const count = Math.max(2, Math.round(durationSec * fps) + 1);
  const dt = durationSec / Math.max(1, count - 1);

  let lPlant = x0;
  let rPlant = x0;
  let swing = null;
  let nextSide = 'L';
  const frames = [];

  for (let i = 0; i < count; i++) {
    const t = i * dt;
    const u = clamp(t / Math.max(1e-4, durationSec), 0, 1);
    const hipX = lerp(x0, x1, ease(easeName, u));
    const uNext = clamp((t + dt * 0.5) / durationSec, 0, 1);
    const uPrev = clamp((t - dt * 0.5) / durationSec, 0, 1);
    const speed = Math.abs(lerp(x0, x1, ease(easeName, uNext)) - lerp(x0, x1, ease(easeName, uPrev))) / Math.max(1e-4, (uNext - uPrev) * durationSec);

    if (!swing && dist > 6) {
      const lLag = (hipX - lPlant) * dir;
      const rLag = (hipX - rPlant) * dir;
      const trig = u > 0.9 ? 8 : stepLength * 0.48;
      const pick = (nextSide === 'L' && lLag > trig) ? 'L' : ((nextSide === 'R' && rLag > trig) ? 'R' : (lLag > trig * 1.15 ? 'L' : (rLag > trig * 1.15 ? 'R' : null)));
      if (pick) {
        const swingDur = clamp((stepLength / Math.max(40, speed)) * 0.45, 0.16, 0.36);
        const destHip = lerp(x0, x1, ease(easeName, clamp((t + swingDur) / durationSec, 0, 1)));
        const lead = u > 0.88 ? 0 : Math.min(stepLength * 0.5, speed * swingDur * 0.52);
        const toX = destHip + dir * lead;
        const fromX = pick === 'L' ? lPlant : rPlant;
        if (Math.abs(toX - fromX) > 4) {
          swing = { side: pick, fromX, toX, t0: t, t1: Math.min(durationSec, t + swingDur) };
          nextSide = pick === 'L' ? 'R' : 'L';
        }
      }
    }

    let lFoot = { x: lPlant, y: groundY }, rFoot = { x: rPlant, y: groundY };
    let lPlanted = true, rPlanted = true;
    if (swing) {
      const su = clamp((t - swing.t0) / Math.max(1e-4, swing.t1 - swing.t0), 0, 1);
      const fx = lerp(swing.fromX, swing.toX, ease('sine_in_out', su));
      const fy = groundY - Math.sin(su * Math.PI) * stepHeight;
      if (swing.side === 'L') { lFoot = { x: fx, y: fy }; lPlanted = false; }
      else { rFoot = { x: fx, y: fy }; rPlanted = false; }
      if (su >= 1 - 1e-4) {
        if (swing.side === 'L') lPlant = swing.toX;
        else rPlant = swing.toX;
        swing = null;
      }
    }

    const bob = swing ? Math.sin(clamp((t - swing.t0) / Math.max(1e-4, swing.t1 - swing.t0), 0, 1) * Math.PI) * 5 : 0;
    frames.push({ t, hip: { x: hipX, y: groundY - hipHeight - bob }, lFoot, rFoot, lPlanted, rPlanted, speed, dir });
  }
  return { frames, dt };
}

export function auditFootSlide2D(frames = [], maxDriftPx = 3.0) {
  const warnings = [];
  let maxDrift = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (a.lPlanted && b.lPlanted) {
      const d = Math.abs(b.lFoot.x - a.lFoot.x);
      maxDrift = Math.max(maxDrift, d);
      if (d > maxDriftPx) warnings.push({ foot: 'left', t: b.t, driftPx: d });
    }
    if (a.rPlanted && b.rPlanted) {
      const d = Math.abs(b.rFoot.x - a.rFoot.x);
      maxDrift = Math.max(maxDrift, d);
      if (d > maxDriftPx) warnings.push({ foot: 'right', t: b.t, driftPx: d });
    }
  }
  return { ok: warnings.length === 0, maxDriftPx: Number(maxDrift.toFixed(2)), warnings };
}

export function aabbOverlap2D(a, b) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return (ox > 0 && oy > 0) ? { ox, oy, area: ox * oy } : null;
}
