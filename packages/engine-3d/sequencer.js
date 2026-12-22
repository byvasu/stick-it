// stick-it v2.1 — Multi-act NLE sequencer, Hitchcock dolly-zoom math,
// transition evaluator, 3D->2D screen projection, and automated frustum visibility QA.

import { clamp, dist3 } from './physics3d.js';

/**
 * Hitchcock Vertigo dolly-zoom solver.
 * Computes exact vertical FOV (deg) so a subject of height `subjectHeight` at `camPos`
 * stays the exact same frame height as the camera dollies closer or farther!
 */
export function solveDollyZoomFovDeg(camPos, targetPos, referenceDist, referenceFovDeg) {
  const refH = 2 * referenceDist * Math.tan(((referenceFovDeg * Math.PI) / 180) * 0.5);
  const d = Math.max(0.5, dist3(camPos, targetPos));
  return clamp((2 * Math.atan(refH / (2 * d)) * 180) / Math.PI, 10, 95);
}

/**
 * Project a Three.js Vector3 world point to 2D canvas pixel coordinates (0..w, 0..h).
 */
export function projectWorldToScreen(worldVec, camera, w, h) {
  const v = worldVec.clone().project(camera);
  return {
    x: (v.x * 0.5 + 0.5) * w,
    y: (-v.y * 0.5 + 0.5) * h,
    z: v.z, // > 1 or < -1 means clipped outside near/far planes
    inFront: v.z >= -1 && v.z <= 1,
    inView: v.z >= -1 && v.z <= 1 && v.x >= -1.0 && v.x <= 1.0 && v.y >= -1.0 && v.y <= 1.0,
  };
}

/**
 * Compute screen transition overlay alpha for `dip_black` or `flash_white`.
 */
export function evalShotTransition(shot, localT, durationSec) {
  const trIn = shot.transitionIn;
  if (trIn && trIn.type && localT < (trIn.durationSec ?? 0.3)) {
    const u = 1 - clamp(localT / Math.max(0.01, trIn.durationSec ?? 0.3), 0, 1);
    return { type: trIn.type, alpha: u };
  }
  const trOut = shot.transitionOut;
  if (trOut && trOut.type && durationSec - localT < (trOut.durationSec ?? 0.3)) {
    const u = 1 - clamp((durationSec - localT) / Math.max(0.01, trOut.durationSec ?? 0.3), 0, 1);
    return { type: trOut.type, alpha: u };
  }
  return null;
}

/**
 * Flatten a multi-act script (`acts[]`) into one unified edit[] timeline with global timestamps!
 * Lets multiple acts/scripts stitch seamlessly onto ONE continuous stage & audio master bus.
 */
export function flattenActsToEdit(acts = []) {
  const edit = [];
  let cursor = 0;
  for (const act of acts) {
    const actStart = act.startSec != null ? act.startSec : cursor;
    let actMaxEnd = actStart;
    for (const sh of act.shots || act.edit || []) {
      const s = {
        ...sh,
        actId: act.id || 'act',
        startSec: +(actStart + (sh.startSec ?? 0)).toFixed(3),
      };
      edit.push(s);
      actMaxEnd = Math.max(actMaxEnd, s.startSec + s.durationSec);
    }
    cursor = actMaxEnd;
  }
  return edit.sort((a, b) => a.startSec - b.startSec);
}

/**
 * Automated 3D frustum QA: checks whether focus actors stay inside safe viewport bounds
 * at midpoints of their active shots (flags off-screen heroes & clipped heads!).
 */
export function auditFrustum(edit = [], sampleActorCheck) {
  const warnings = [];
  for (const sh of edit) {
    if (!sh.focusActor) continue;
    const midT = sh.startSec + sh.durationSec * 0.5;
    const check = sampleActorCheck(sh.focusActor, midT, sh);
    if (!check) continue;
    if (!check.inView) {
      warnings.push({
        type: 'frustum_offscreen',
        shot: sh.id,
        actor: sh.focusActor,
        time: +midT.toFixed(2),
        message: `Focus actor '${sh.focusActor}' is outside camera frustum in shot '${sh.id}' at ${midT.toFixed(2)}s.`,
      });
    } else if (check.headClipped) {
      warnings.push({
        type: 'frustum_head_clipped',
        shot: sh.id,
        actor: sh.focusActor,
        time: +midT.toFixed(2),
        message: `Focus actor '${sh.focusActor}' head is clipped near top edge in shot '${sh.id}' at ${midT.toFixed(2)}s.`,
      });
    }
  }
  return { ok: warnings.length === 0, warnings };
}
