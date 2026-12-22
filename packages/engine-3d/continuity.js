// stick-it v2.0 — Film grammar, 180-degree rule checker, contact auditor & NLE edit timeline.
// Enforces continuity mathematically BEFORE rendering so scenes always add up on the first attempt!

import { cross2XZ, dist3, sub3 } from './physics3d.js';

/**
 * Returns which side of the XZ action axis (actorA -> actorB) a camera sits on (+1, -1, or 0 if neutral/overhead).
 */
export function cameraSideOfAxis(actorAPos, actorBPos, camPos, neutralTol = 0.35) {
  const axis = sub3(actorBPos, actorAPos);
  const toCam = sub3(camPos, actorAPos);
  const axisLen = Math.hypot(axis.x, axis.z);
  const camLen = Math.hypot(toCam.x, toCam.z);
  if (axisLen < 1e-4 || camLen < 1e-4) return 0;
  const sinAngle = cross2XZ(axis, toCam) / (axisLen * camLen);
  if (Math.abs(sinAngle) < neutralTol) return 0; // On-axis / overhead neutral bridge shot!
  return sinAngle > 0 ? 1 : -1;
}

/**
 * Audits consecutive shots in an edit list against the 180-degree rule.
 * Returns { ok, warnings[] }.
 */
export function check180Rule(editShots, cameraMap, actorAPos, actorBPos) {
  const warnings = [];
  let lastSide = 0;
  let lastShot = null;

  for (const shot of editShots) {
    if (shot.allowAxisCross) {
      lastSide = 0;
      lastShot = shot;
      continue;
    }
    const cam = cameraMap[shot.camera];
    if (!cam || !cam.pos) continue;
    const p = { x: cam.pos[0], y: cam.pos[1], z: cam.pos[2] };
    const side = cameraSideOfAxis(actorAPos, actorBPos, p);
    if (lastSide !== 0 && side !== 0 && side !== lastSide) {
      warnings.push({
        type: 'axis_cross_180',
        fromShot: lastShot?.id,
        toShot: shot.id,
        message: `Camera cut '${lastShot?.id}' -> '${shot.id}' crosses the 180° action line (side ${lastSide} -> ${side}). Insert a neutral on-axis/overhead bridge shot or set allowAxisCross: true.`,
      });
    }
    lastSide = side; // neutral (0) resets axis so the next shot may safely re-establish either side!
    lastShot = shot;
  }

  return { ok: warnings.length === 0, warnings };
}

/**
 * Audits every declared contact event to ensure objects physically meet within `tolerance` meters!
 */
export function auditContacts(contacts = [], sampleNodePosFn) {
  const results = [];
  for (const c of contacts) {
    const pA = sampleNodePosFn(c.a, c.time);
    const pB = sampleNodePosFn(c.b, c.time);
    const gap = pA && pB ? dist3(pA, pB) : Infinity;
    const tol = c.tolerance ?? 0.35;
    results.push({
      id: c.id || `${c.a}<->${c.b}@${c.time}`,
      time: c.time,
      a: c.a,
      b: c.b,
      gapMeters: +gap.toFixed(4),
      tolerance: tol,
      passed: gap <= tol,
    });
  }
  return {
    ok: results.every((r) => r.passed),
    results,
  };
}

/**
 * Resolve active editorial shot at timestamp `t` (plus optional smooth blend info).
 */
export function resolveEditShot(edit = [], t = 0) {
  for (let i = 0; i < edit.length; i++) {
    const s = edit[i];
    if (t >= s.startSec && t < s.startSec + s.durationSec) {
      const localT = t - s.startSec;
      const blendIn = s.blendInSec ?? 0;
      const prev = i > 0 ? edit[i - 1] : null;
      return { shot: s, prevShot: prev, localT, u: localT / Math.max(0.001, s.durationSec), blendFrac: blendIn > 0 && localT < blendIn ? localT / blendIn : 1.0 };
    }
  }
  const last = edit[edit.length - 1] || { id: 'default', camera: 'main', startSec: 0, durationSec: 10 };
  return { shot: last, prevShot: null, localT: Math.max(0, t - last.startSec), u: 1.0, blendFrac: 1.0 };
}

/**
 * Extract audio events honoring J-cuts (audioLeadSec > 0) and L-cuts (audioTrailSec > 0).
 */
export function extractAudioCuts(edit = []) {
  const cues = [];
  for (const s of edit) {
    if (!s.audioCue) continue;
    const start = Math.max(0, s.startSec - (s.audioLeadSec ?? 0));
    const end = s.startSec + s.durationSec + (s.audioTrailSec ?? 0);
    cues.push({ shotId: s.id, type: s.audioCue, time: +start.toFixed(3), end: +end.toFixed(3), intensity: s.audioGain ?? 0.7 });
  }
  return cues;
}
