// Shot director, camera moves, trauma-based screen shake, and clean transitions.

import { clamp, ease, lerp, noise1D } from './math.js';

export function resolveShot(shots = [], t = 0) {
  for (const s of shots) {
    if (t >= s.startSec && t < s.startSec + s.durationSec) return s;
  }
  return shots[shots.length - 1] || { id: 'default', startSec: 0, durationSec: 10, framing: 'wide_action', cameraMove: 'locked_subtle_breath' };
}

export function evaluateCamera(shot, t, focusX, w, h, trauma = 0) {
  const localT = t - shot.startSec;
  const u = clamp(localT / Math.max(0.01, shot.durationSec), 0, 1);

  let zoom = 1.0;
  let rollDeg = 0;
  let lookAhead = 0;

  if (shot.framing === 'medium_shot') zoom = 1.24;
  else if (shot.framing === 'close_up_silhouette') zoom = 1.56;
  else if (shot.framing === 'extreme_wide_establishing') zoom = 0.88;
  else if (shot.framing === 'dutch_tilt') { zoom = 1.18; rollDeg = -5.5; }

  const mv = shot.cameraMove || 'tracking_lead';
  if (mv === 'slow_push_in') zoom *= lerp(1.0, 1.16, ease('sine_in_out', u));
  else if (mv === 'crash_zoom') zoom *= lerp(1.0, 1.28, ease('expo_out', Math.min(1, localT / 0.22)));
  else if (mv === 'tracking_lead') lookAhead = w * 0.10;
  else if (mv === 'locked_subtle_breath') {
    lookAhead = Math.sin(t * 0.9) * 6;
  }

  // Subtle camera breath
  const breathY = Math.sin(t * 1.15) * 4;

  // Trauma-based decaying screen shake (GDC classic formula: trauma^2)
  const shakeAmt = trauma * trauma;
  const shakeX = shakeAmt * 28 * noise1D(t * 38, 1);
  const shakeY = shakeAmt * 22 * noise1D(t * 41, 2);
  const shakeRoll = shakeAmt * 1.8 * noise1D(t * 33, 3);

  const camX = (shot.cameraMove === 'locked_subtle_breath' ? 0 : focusX - w * 0.44 + lookAhead);

  return {
    camX,
    zoom,
    rollDeg: rollDeg + shakeRoll,
    shakeX,
    shakeY: breathY + shakeY,
    letterbox: !!shot.letterbox,
  };
}

export function drawLetterbox(ctx, w, h, ratio = 0.085) {
  const bar = Math.round(h * ratio);
  ctx.fillStyle = '#040508';
  ctx.fillRect(0, 0, w, bar);
  ctx.fillRect(0, h - bar, w, bar);
}

export function drawVignette(ctx, w, h, strength = 0.32) {
  if (strength <= 0) return;
  const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}
