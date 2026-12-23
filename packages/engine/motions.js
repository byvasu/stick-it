// Procedural & keyframe motion library matching dump/motions/locomotion-and-actions.json.
// Every motion evaluator returns a pose descriptor in normalized rig units (H) plus optional events.

import { clamp, ease, lerp } from './math.js';
import { blendPoses, neutralPose } from './rig.js';

function poseFrom(overrides = {}) {
  const base = neutralPose();
  return {
    ...base,
    ...overrides,
    pelvis: overrides.pelvis ? { ...overrides.pelvis } : base.pelvis,
    handL: overrides.handL ? { ...overrides.handL } : base.handL,
    handR: overrides.handR ? { ...overrides.handR } : base.handR,
    footL: overrides.footL ? { ...overrides.footL } : base.footL,
    footR: overrides.footR ? { ...overrides.footR } : base.footR,
    squash: overrides.squash ? [...overrides.squash] : base.squash,
  };
}

function evalKeyframes(keyframes, p, defaultEase = 'cubic_in_out') {
  const u = clamp(p, 0, 1);
  if (u <= keyframes[0].t) return keyframes[0].pose;
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (u <= b.t) {
      const local = (u - a.t) / Math.max(0.0001, b.t - a.t);
      return blendPoses(a.pose, b.pose, ease(b.ease || defaultEase, local));
    }
  }
  return keyframes[keyframes.length - 1].pose;
}

// ---------- Keyframe Sets ----------

const JUMP_FRAMES = [
  { t: 0.00, pose: poseFrom({ pelvis: { x: 0, y: -0.41 }, torsoLeanDeg: 14, footL: { x: -0.09, y: 0 }, footR: { x: 0.11, y: 0 }, handL: { x: -0.14, y: -0.42 }, handR: { x: 0.14, y: -0.46 } }) },
  { t: 0.18, ease: 'cubic_in', pose: poseFrom({ pelvis: { x: -0.02, y: -0.28 }, torsoLeanDeg: 34, spineCurveDeg: 10, squash: [1.18, 0.78], footL: { x: -0.08, y: 0 }, footR: { x: 0.09, y: 0 }, handL: { x: -0.26, y: -0.34 }, handR: { x: -0.18, y: -0.28 }, headTiltDeg: -10 }) },
  { t: 0.28, ease: 'expo_out', pose: poseFrom({ pelvis: { x: 0.03, y: -0.62 }, torsoLeanDeg: 12, spineCurveDeg: -6, squash: [0.82, 1.24], footL: { x: -0.14, y: -0.06 }, footR: { x: 0.08, y: -0.18 }, handL: { x: -0.12, y: -0.92 }, handR: { x: 0.22, y: -1.00 }, headTiltDeg: -8, smear: { limb: 'body' } }) },
  { t: 0.52, ease: 'sine_in_out', pose: poseFrom({ pelvis: { x: 0.02, y: -0.95 }, torsoLeanDeg: 28, spineCurveDeg: 16, squash: [1.0, 1.0], footL: { x: -0.16, y: -0.58 }, footR: { x: 0.22, y: -0.64 }, handL: { x: -0.24, y: -0.96 }, handR: { x: 0.26, y: -0.84 }, headTiltDeg: 6, expression: 'focus' }) },
  { t: 0.74, ease: 'quad_in', pose: poseFrom({ pelvis: { x: 0.0, y: -0.60 }, torsoLeanDeg: 16, spineCurveDeg: -2, squash: [0.88, 1.14], footL: { x: -0.12, y: -0.18 }, footR: { x: 0.14, y: -0.04 }, handL: { x: -0.22, y: -0.86 }, handR: { x: 0.18, y: -0.94 }, headTiltDeg: 12 }) },
  { t: 0.84, ease: 'expo_out', pose: poseFrom({ pelvis: { x: 0.02, y: -0.26 }, torsoLeanDeg: 38, spineCurveDeg: 14, squash: [1.22, 0.74], footL: { x: -0.12, y: 0 }, footR: { x: 0.18, y: 0 }, handL: { x: -0.22, y: -0.34 }, handR: { x: 0.22, y: -0.06 }, headTiltDeg: 10 }) },
  { t: 1.00, ease: 'back_out', pose: poseFrom({ pelvis: { x: 0, y: -0.43 }, torsoLeanDeg: 8, footL: { x: -0.08, y: 0 }, footR: { x: 0.10, y: 0 }, handL: { x: -0.11, y: -0.45 }, handR: { x: 0.15, y: -0.46 } }) },
];

const SLASH_FRAMES = [
  { t: 0.00, pose: poseFrom({ pelvis: { x: 0, y: -0.38 }, torsoLeanDeg: 18, footL: { x: -0.16, y: 0 }, footR: { x: 0.18, y: 0 }, handL: { x: -0.14, y: -0.50 }, handR: { x: 0.24, y: -0.48 }, weaponAngleDeg: -20 }) },
  { t: 0.30, ease: 'cubic_in_out', pose: poseFrom({ pelvis: { x: -0.08, y: -0.34 }, torsoLeanDeg: -16, spineCurveDeg: -12, footL: { x: -0.22, y: 0 }, footR: { x: 0.20, y: 0 }, handL: { x: -0.22, y: -0.66 }, handR: { x: -0.20, y: -0.86 }, headTiltDeg: 14, weaponAngleDeg: -155, expression: 'focus' }) },
  { t: 0.42, ease: 'expo_out', pose: poseFrom({ pelvis: { x: 0.10, y: -0.34 }, torsoLeanDeg: 34, spineCurveDeg: 14, squash: [1.14, 0.88], footL: { x: -0.24, y: 0 }, footR: { x: 0.28, y: 0 }, handL: { x: -0.26, y: -0.48 }, handR: { x: 0.36, y: -0.46 }, headTiltDeg: -12, weaponAngleDeg: 18, smear: { limb: 'weapon_arc', arcStartDeg: -145, arcEndDeg: 32 }, expression: 'focus' }) },
  { t: 0.62, ease: 'cubic_out', pose: poseFrom({ pelvis: { x: 0.12, y: -0.36 }, torsoLeanDeg: 38, spineCurveDeg: 10, footL: { x: -0.24, y: 0 }, footR: { x: 0.28, y: 0 }, handL: { x: -0.28, y: -0.52 }, handR: { x: 0.30, y: -0.32 }, headTiltDeg: -10, weaponAngleDeg: 34 }) },
  { t: 1.00, ease: 'sine_in_out', pose: poseFrom({ pelvis: { x: 0.06, y: -0.41 }, torsoLeanDeg: 10, footL: { x: -0.14, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: -0.16, y: -0.46 }, handR: { x: 0.20, y: -0.42 }, weaponAngleDeg: 26 }) },
];

const HERO_POSE_FRAMES = [
  { t: 0.00, pose: poseFrom({ pelvis: { x: 0, y: -0.39 }, torsoLeanDeg: 12, footL: { x: -0.14, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: -0.18, y: -0.50 }, handR: { x: 0.22, y: -0.46 }, weaponAngleDeg: 24 }) },
  { t: 0.35, ease: 'back_out', pose: poseFrom({ pelvis: { x: 0, y: -0.42 }, torsoLeanDeg: -4, spineCurveDeg: -4, footL: { x: -0.14, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: -0.18, y: -0.54 }, handR: { x: 0.20, y: -0.44 }, headTiltDeg: -4, weaponAngleDeg: 14, expression: 'focus' }) },
  { t: 1.00, ease: 'sine_in_out', pose: poseFrom({ pelvis: { x: 0, y: -0.425 }, torsoLeanDeg: -5, spineCurveDeg: -5, footL: { x: -0.14, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: -0.19, y: -0.56 }, handR: { x: 0.21, y: -0.45 }, headTiltDeg: -5, weaponAngleDeg: 16, expression: 'focus' }) },
];

const IDEA_AHA_FRAMES = [
  { t: 0.00, pose: poseFrom({ pelvis: { x: 0, y: -0.34 }, torsoLeanDeg: 16, headTiltDeg: 16, footL: { x: -0.12, y: 0 }, footR: { x: 0.14, y: 0 }, handL: { x: 0.14, y: -0.44 }, handR: { x: 0.18, y: -0.44 } }) },
  { t: 0.24, ease: 'cubic_in', pose: poseFrom({ pelvis: { x: 0, y: -0.30 }, torsoLeanDeg: 22, squash: [1.08, 0.90], headTiltDeg: 22, footL: { x: -0.12, y: 0 }, footR: { x: 0.14, y: 0 }, handL: { x: 0.10, y: -0.42 }, handR: { x: 0.12, y: -0.58 } }) },
  { t: 0.36, ease: 'back_out', pose: poseFrom({ pelvis: { x: 0, y: -0.46 }, torsoLeanDeg: -6, squash: [0.90, 1.14], headTiltDeg: -10, footL: { x: -0.12, y: 0 }, footR: { x: 0.14, y: 0 }, handL: { x: -0.16, y: -0.48 }, handR: { x: 0.16, y: -0.99 }, expression: 'happy' }) },
  { t: 0.56, ease: 'sine_in_out', pose: poseFrom({ pelvis: { x: 0, y: -0.42 }, torsoLeanDeg: -2, squash: [1.0, 1.0], headTiltDeg: -4, footL: { x: -0.12, y: 0 }, footR: { x: 0.14, y: 0 }, handL: { x: -0.15, y: -0.48 }, handR: { x: 0.18, y: -0.96 }, expression: 'happy' }) },
  { t: 1.00, ease: 'sine_in_out', pose: poseFrom({ pelvis: { x: 0, y: -0.36 }, torsoLeanDeg: 14, headTiltDeg: 12, footL: { x: -0.12, y: 0 }, footR: { x: 0.14, y: 0 }, handL: { x: 0.12, y: -0.44 }, handR: { x: 0.18, y: -0.44 } }) },
];

const SLIDE_FRAMES = [
  { t: 0.00, pose: poseFrom({ pelvis: { x: 0, y: -0.38 }, torsoLeanDeg: 24, footL: { x: -0.18, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: -0.22, y: -0.52 }, handR: { x: 0.16, y: -0.42 } }) },
  { t: 0.18, ease: 'expo_out', pose: poseFrom({ pelvis: { x: -0.02, y: -0.14 }, torsoLeanDeg: -56, spineCurveDeg: -10, footL: { x: 0.34, y: -0.01 }, footR: { x: 0.12, y: -0.10 }, handL: { x: -0.30, y: -0.05 }, handR: { x: 0.06, y: -0.42 }, headTiltDeg: 28, expression: 'focus', weaponAngleDeg: -165 }) },
  { t: 0.78, ease: 'linear', pose: poseFrom({ pelvis: { x: 0.0, y: -0.13 }, torsoLeanDeg: -54, spineCurveDeg: -8, footL: { x: 0.36, y: -0.01 }, footR: { x: 0.14, y: -0.08 }, handL: { x: -0.28, y: -0.04 }, handR: { x: 0.10, y: -0.40 }, headTiltDeg: 26, expression: 'focus', weaponAngleDeg: -160 }) },
  { t: 1.00, ease: 'cubic_out', pose: poseFrom({ pelvis: { x: 0.04, y: -0.38 }, torsoLeanDeg: 22, footL: { x: 0.18, y: 0 }, footR: { x: -0.14, y: 0 }, handL: { x: -0.16, y: -0.46 }, handR: { x: 0.22, y: -0.48 }, weaponAngleDeg: -22 }) },
];

const PUNCH_COMBO_FRAMES = [
  { t: 0.00, pose: poseFrom({ pelvis: { x: 0, y: -0.39 }, torsoLeanDeg: 14, footL: { x: -0.16, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: 0.16, y: -0.60 }, handR: { x: 0.06, y: -0.58 } }) },
  { t: 0.16, ease: 'cubic_in', pose: poseFrom({ pelvis: { x: -0.04, y: -0.38 }, torsoLeanDeg: 4, handL: { x: -0.12, y: -0.62 }, handR: { x: 0.14, y: -0.58 }, footL: { x: -0.18, y: 0 }, footR: { x: 0.18, y: 0 } }) },
  { t: 0.24, ease: 'expo_out', pose: poseFrom({ pelvis: { x: 0.08, y: -0.38 }, torsoLeanDeg: 24, handL: { x: 0.42, y: -0.64 }, handR: { x: -0.06, y: -0.54 }, footL: { x: -0.18, y: 0 }, footR: { x: 0.24, y: 0 }, smear: { limb: 'hand_l' } }) },
  { t: 0.42, ease: 'cubic_in', pose: poseFrom({ pelvis: { x: -0.04, y: -0.37 }, torsoLeanDeg: -6, handL: { x: 0.08, y: -0.58 }, handR: { x: -0.18, y: -0.62 }, footL: { x: -0.18, y: 0 }, footR: { x: 0.20, y: 0 } }) },
  { t: 0.50, ease: 'expo_out', pose: poseFrom({ pelvis: { x: 0.10, y: -0.37 }, torsoLeanDeg: 28, handL: { x: -0.12, y: -0.56 }, handR: { x: 0.46, y: -0.66 }, footL: { x: -0.22, y: 0 }, footR: { x: 0.26, y: 0 }, smear: { limb: 'hand_r' } }) },
  { t: 0.68, ease: 'cubic_in', pose: poseFrom({ pelvis: { x: 0.02, y: -0.27 }, torsoLeanDeg: 32, squash: [1.14, 0.80], handL: { x: -0.14, y: -0.36 }, handR: { x: 0.10, y: -0.18 }, footL: { x: -0.18, y: 0 }, footR: { x: 0.20, y: 0 } }) },
  { t: 0.80, ease: 'expo_out', pose: poseFrom({ pelvis: { x: 0.12, y: -0.50 }, torsoLeanDeg: -8, squash: [0.88, 1.18], handL: { x: -0.18, y: -0.54 }, handR: { x: 0.24, y: -1.04 }, footL: { x: -0.14, y: 0 }, footR: { x: 0.14, y: -0.12 }, smear: { limb: 'hand_r' } }) },
  { t: 1.00, ease: 'cubic_out', pose: poseFrom({ pelvis: { x: 0.04, y: -0.40 }, torsoLeanDeg: 10, footL: { x: -0.14, y: 0 }, footR: { x: 0.16, y: 0 }, handL: { x: 0.10, y: -0.56 }, handR: { x: 0.18, y: -0.58 } }) },
];

// ---------- Procedural Cyclic Motions ----------

function evalWalk(t, speed = 1.0) {
  const cycle = 0.92 / speed;
  const ph = ((t % cycle) + cycle) % cycle / cycle; // 0..1
  const a = ph * Math.PI * 2;
  const stride = 0.22;
  const lift = 0.085;
  const bob = -Math.abs(Math.sin(a)) * 0.032;

  const footRX = Math.sin(a) * stride;
  const footRY = Math.min(0, -Math.cos(a) * lift);
  const footLX = Math.sin(a + Math.PI) * stride;
  const footLY = Math.min(0, -Math.cos(a + Math.PI) * lift);

  return poseFrom({
    pelvis: { x: 0, y: -0.415 + bob },
    torsoLeanDeg: 7 + Math.sin(a * 2) * 1.6,
    spineCurveDeg: 2,
    headTiltDeg: Math.sin(a * 2) * -1.8,
    footR: { x: footRX, y: footRY },
    footL: { x: footLX, y: footLY },
    handR: { x: -footRX * 0.85, y: -0.41 - Math.abs(footRX) * 0.22 },
    handL: { x: -footLX * 0.85, y: -0.41 - Math.abs(footLX) * 0.22 },
  });
}

function evalRun(t, speed = 1.0) {
  const cycle = 0.50 / speed;
  const ph = ((t % cycle) + cycle) % cycle / cycle;
  const a = ph * Math.PI * 2;
  const stride = 0.34;
  const lift = 0.17;
  // Double-frequency vertical bounce with clear flight phase!
  const bob = -Math.sin(a * 2 - 0.5) * 0.065;

  const fRX = Math.sin(a) * stride;
  const fRY = Math.cos(a) > 0 ? -Math.cos(a) * lift : Math.cos(a) * 0.025;
  const fLX = Math.sin(a + Math.PI) * stride;
  const fLY = Math.cos(a + Math.PI) > 0 ? -Math.cos(a + Math.PI) * lift : Math.cos(a + Math.PI) * 0.025;

  const inFlight = Math.sin(a * 2 - 0.5) > 0.65;

  return poseFrom({
    pelvis: { x: 0, y: -0.395 + bob },
    torsoLeanDeg: 25 + Math.sin(a * 2) * 3,
    spineCurveDeg: 8,
    headTiltDeg: -10 + Math.sin(a * 2) * 2,
    footR: { x: fRX, y: Math.min(0, fRY) },
    footL: { x: fLX, y: Math.min(0, fLY) },
    handR: { x: -Math.sin(a) * 0.26 + 0.05, y: -0.50 - Math.max(0, -Math.sin(a)) * 0.14 },
    handL: { x: -Math.sin(a + Math.PI) * 0.26 + 0.05, y: -0.50 - Math.max(0, -Math.sin(a + Math.PI)) * 0.14 },
    squash: inFlight ? [0.94, 1.07] : [1.04, 0.96],
    expression: 'focus',
    weaponAngleDeg: -145,
  });
}

function evalIdle(t) {
  const b = Math.sin(t * 2.6);
  return poseFrom({
    pelvis: { x: 0, y: -0.425 + b * 0.01 },
    torsoLeanDeg: 4 + b * 1.4,
    headTiltDeg: Math.sin(t * 1.3) * 2.5,
    handL: { x: -0.09, y: -0.44 + b * 0.015 },
    handR: { x: 0.11, y: -0.43 + b * 0.015 },
    footL: { x: -0.09, y: 0 },
    footR: { x: 0.10, y: 0 },
  });
}

function evalSitAndType(t) {
  const keyL = Math.sin(t * 18) * 0.015;
  const keyR = Math.sin(t * 18 + Math.PI) * 0.015;
  const nod = Math.sin(t * 3.1) * 3.0;
  return poseFrom({
    pelvis: { x: -0.06, y: -0.27 },
    torsoLeanDeg: 18,
    spineCurveDeg: 8,
    headTiltDeg: 12 + nod,
    footL: { x: 0.16, y: 0 },
    footR: { x: 0.22, y: 0 },
    handL: { x: 0.24, y: -0.34 + keyL },
    handR: { x: 0.29, y: -0.345 + keyR },
    expression: 'focus',
  });
}

function evalVictoryBounce(t) {
  const ph = (t * 2.4) % 1;
  const hop = Math.abs(Math.sin(ph * Math.PI)) * 0.14;
  const squashY = hop < 0.02 ? 0.86 : hop > 0.11 ? 1.1 : 1.0;
  return poseFrom({
    pelvis: { x: 0, y: -0.43 - hop },
    torsoLeanDeg: Math.sin(ph * Math.PI * 2) * 5,
    handL: { x: -0.22, y: -0.94 - hop + Math.sin(ph * Math.PI * 2) * 0.05 },
    handR: { x: 0.24, y: -0.96 - hop - Math.sin(ph * Math.PI * 2) * 0.05 },
    footL: { x: -0.10, y: -hop * 0.65 },
    footR: { x: 0.11, y: -hop * 0.65 },
    squash: [1 / squashY, squashY],
    expression: 'happy',
  });
}

function evalWave(t) {
  const w = Math.sin(t * 9.5) * 0.10;
  return poseFrom({
    pelvis: { x: 0, y: -0.425 + Math.sin(t * 2.4) * 0.008 },
    torsoLeanDeg: -2,
    headTiltDeg: 6,
    handL: { x: -0.11, y: -0.43 },
    handR: { x: 0.24 + w, y: -0.84 + Math.abs(w) * 0.15 },
    footL: { x: -0.09, y: 0 },
    footR: { x: 0.10, y: 0 },
    expression: 'happy',
  });
}

function evalBvhClip(clipData, localT, loop = true) {
  const frames = clipData.frames || [];
  if (!frames.length) return neutralPose();
  const fps = clipData.fps || 30;
  let idx = localT * fps;
  if (loop) {
    idx = ((idx % frames.length) + frames.length) % frames.length;
  } else {
    idx = clamp(idx, 0, frames.length - 1);
  }
  const i0 = Math.floor(idx);
  const i1 = Math.min(frames.length - 1, i0 + 1);
  const frac = idx - i0;
  const f0 = frames[i0];
  const f1 = frames[i1];
  const directJoints = {};
  for (const key of Object.keys(f0)) {
    directJoints[key] = {
      x: lerp(f0[key][0], f1[key][0], frac),
      y: lerp(f0[key][1], f1[key][1], frac),
    };
  }
  return { directJoints, expression: 'none' };
}

// ---------- v0.3 General-Purpose Atomic Motor Behaviors ----------

function evalLocomote(t, params = {}) {
  const cadence = params.cadence ?? 1.1;
  const cycle = 0.9 / Math.max(0.1, cadence);
  const ph = ((t % cycle) + cycle) % cycle / cycle;
  const a = ph * Math.PI * 2;
  const stride = params.stride ?? 0.24;
  const lift = params.lift ?? 0.09;
  const bobAmp = params.bob ?? 0.035;
  const lean = params.torsoLeanDeg ?? 8;
  const armSwing = params.armSwing ?? 0.85;
  const bob = -Math.abs(Math.sin(a)) * bobAmp;

  const footRX = Math.sin(a) * stride;
  const footRY = Math.min(0, -Math.cos(a) * lift);
  const footLX = Math.sin(a + Math.PI) * stride;
  const footLY = Math.min(0, -Math.cos(a + Math.PI) * lift);

  return poseFrom({
    pelvis: { x: 0, y: -0.415 + bob },
    torsoLeanDeg: lean + Math.sin(a * 2) * 2.0,
    spineCurveDeg: lean > 16 ? 7 : 2,
    headTiltDeg: -lean * 0.35 + Math.sin(a * 2) * -1.6,
    footR: { x: footRX, y: footRY },
    footL: { x: footLX, y: footLY },
    handR: { x: -footRX * armSwing + 0.03, y: -0.42 - Math.abs(footRX) * 0.26 },
    handL: { x: -footLX * armSwing + 0.03, y: -0.42 - Math.abs(footLX) * 0.26 },
    expression: params.expression || 'none',
  });
}

function evalSpeakPulse(t, params = {}) {
  const hz = params.cadenceHz ?? 2.3;
  const emp = params.emphasisAmp ?? 0.11;
  const wave = Math.sin(t * hz * Math.PI * 2);
  const wave2 = Math.cos(t * hz * 0.7 * Math.PI * 2);
  const seated = !!params.seated;
  return poseFrom({
    pelvis: { x: 0, y: seated ? -0.27 : -0.425 + wave * 0.008 },
    torsoLeanDeg: 6 + wave2 * 3.5,
    headTiltDeg: -4 + wave * 5.0,
    handL: { x: 0.10 + wave2 * 0.05, y: -0.58 + Math.abs(wave) * emp * 0.5 },
    handR: { x: 0.22 + wave * emp, y: -0.68 - Math.max(0, wave) * emp * 1.1 },
    footL: { x: seated ? 0.16 : -0.10, y: 0 },
    footR: { x: seated ? 0.22 : 0.11, y: 0 },
    expression: 'focus',
  });
}

function evalCrowdCheer(t, params = {}) {
  const hz = params.freqHz ?? 2.6;
  const hopAmp = params.hopAmp ?? 0.07;
  const style = params.armStyle || 'raise';
  const ph = (t * hz) % 1;
  const hop = Math.abs(Math.sin(ph * Math.PI)) * hopAmp;
  const w = Math.sin(ph * Math.PI * 2);
  if (style === 'clap') {
    return poseFrom({
      pelvis: { x: 0, y: -0.425 - hop * 0.3 },
      torsoLeanDeg: 4 + w * 2,
      headTiltDeg: -4 + w * 4,
      handL: { x: 0.14 - Math.abs(w) * 0.06, y: -0.62 },
      handR: { x: 0.16 + Math.abs(w) * 0.06, y: -0.62 },
    });
  }
  return poseFrom({
    pelvis: { x: 0, y: -0.425 - hop },
    torsoLeanDeg: w * 4,
    headTiltDeg: -6 + w * 4,
    handL: { x: -0.18 + w * 0.06, y: -0.92 - hop * 0.6 },
    handR: { x: 0.20 - w * 0.06, y: -0.94 - hop * 0.6 },
    footL: { x: -0.09, y: -hop * 0.5 },
    footR: { x: 0.10, y: -hop * 0.5 },
  });
}

function evalGestureOscillate(t, params = {}) {
  const hz = params.freqHz ?? 2.8;
  const w = Math.sin(t * hz * Math.PI * 2);
  const ax = params.ampX ?? 0.09;
  const ay = params.ampY ?? 0.08;
  const base = params.basePose === 'sit' ? -0.27 : -0.425;
  const both = params.joint === 'both_hands';
  const isL = params.joint === 'hand_l';
  return poseFrom({
    pelvis: { x: 0, y: base },
    torsoLeanDeg: 4 + w * 2,
    headTiltDeg: -3 + w * 3,
    handL: (both || isL) ? { x: (isL ? 0.22 : -0.16) + w * ax, y: -0.76 + Math.abs(w) * ay } : { x: -0.11, y: -0.44 },
    handR: (both || !isL) ? { x: 0.24 + w * ax, y: -0.76 - w * ay } : { x: 0.11, y: -0.44 },
    footL: { x: params.basePose === 'sit' ? 0.16 : -0.10, y: 0 },
    footR: { x: params.basePose === 'sit' ? 0.22 : 0.11, y: 0 },
  });
}

function evalRecoilImpulse(u, params = {}) {
  const fallFlat = params.fallFlat !== false;
  const frames = fallFlat
    ? [
        { t: 0.0, pose: poseFrom({ pelvis: { x: 0, y: -0.42 }, torsoLeanDeg: 6, handL: { x: 0.12, y: -0.60 }, handR: { x: 0.18, y: -0.60 } }) },
        { t: 0.22, ease: 'expo_out', pose: poseFrom({ pelvis: { x: -0.14, y: -0.38 }, torsoLeanDeg: -38, spineCurveDeg: -16, handL: { x: 0.04, y: -0.82 }, handR: { x: -0.18, y: -0.78 }, footL: { x: 0.12, y: 0 }, footR: { x: 0.22, y: -0.08 } }) },
        { t: 0.65, ease: 'cubic_in', pose: poseFrom({ pelvis: { x: -0.20, y: -0.14 }, torsoLeanDeg: -74, handL: { x: -0.32, y: -0.22 }, handR: { x: -0.08, y: -0.18 }, footL: { x: 0.16, y: -0.02 }, footR: { x: 0.24, y: -0.04 } }) },
        { t: 1.0, ease: 'back_out', pose: poseFrom({ pelvis: { x: -0.20, y: -0.10 }, torsoLeanDeg: -78, handL: { x: -0.36, y: -0.12 }, handR: { x: -0.04, y: -0.10 }, footL: { x: 0.18, y: 0 }, footR: { x: 0.26, y: 0 } }) },
      ]
    : [
        { t: 0.0, pose: poseFrom({ pelvis: { x: 0, y: -0.42 }, torsoLeanDeg: 6 }) },
        { t: 0.35, ease: 'expo_out', pose: poseFrom({ pelvis: { x: -0.12, y: -0.38 }, torsoLeanDeg: -26, handL: { x: 0.12, y: -0.68 }, handR: { x: 0.06, y: -0.66 } }) },
        { t: 1.0, ease: 'sine_in_out', pose: poseFrom({ pelvis: { x: 0, y: -0.42 }, torsoLeanDeg: 4 }) },
      ];
  return evalKeyframes(frames, u);
}

function evalCustomKeyframes(params = {}, u = 0) {
  const kfs = (params.keyframes || []).map((k) => ({
    t: k.t ?? 0,
    ease: k.ease || 'cubic_in_out',
    pose: poseFrom(k.pose || {}),
  }));
  if (!kfs.length) return neutralPose();
  return evalKeyframes(kfs, u);
}

export function evaluateMotion(motionId, localT, durationSec, params = {}, clipRegistry = {}) {
  const u = durationSec > 0 ? clamp(localT / durationSec, 0, 1) : 0;
  switch (motionId) {
    // v0.3 General Atomic Behaviors
    case 'locomote': return evalLocomote(localT, params);
    case 'speak_pulse': return evalSpeakPulse(localT, params);
    case 'crowd_cheer': return evalCrowdCheer(localT, params);
    case 'gesture_oscillate': return evalGestureOscillate(localT, params);
    case 'recoil_impulse': return evalRecoilImpulse(u, params);
    case 'pose_hold': return poseFrom(params.pose || {});
    case 'keyframe_track': return evalCustomKeyframes(params, u);
    case 'sit_rest': return evalSitAndType(localT);
    case 'airborne_arc': return evalKeyframes(JUMP_FRAMES, u);
    case 'slide_low': return evalKeyframes(SLIDE_FRAMES, u);
    // v0.2 / v3.1 Backwards-compatible & 2D/3D parity motion IDs
    case 'idle':
    case 'idle_breathe': return evalIdle(localT);
    case 'walk':
    case 'walk_ik':
    case 'walk_cycle': return evalWalk(localT, params.speed || 1.0);
    case 'run':
    case 'run_ik':
    case 'run_cycle': return evalRun(localT, params.speed || 1.0);
    case 'celebrate':
    case 'victory_bounce': return evalVictoryBounce(localT);
    case 'sneak_tiptoe': return evalWalk(localT, 0.6);
    case 'jump_arc': return evalKeyframes(JUMP_FRAMES, u);
    case 'power_slide': return evalKeyframes(SLIDE_FRAMES, u);
    case 'sword_slash_arc': return evalKeyframes(SLASH_FRAMES, u);
    case 'hero_pose': return evalKeyframes(HERO_POSE_FRAMES, u);
    case 'idea_aha': return evalKeyframes(IDEA_AHA_FRAMES, u);
    case 'punch_combo_3hit': return evalKeyframes(PUNCH_COMBO_FRAMES, u);
    case 'sit_and_type': return evalSitAndType(localT);
    case 'wave_friendly': return evalWave(localT);
    case 'dramatic_walk_away': return evalWalk(localT, 0.8);
    case 'bvh_clip': {
      const clip = clipRegistry[params.clipId];
      return clip ? evalBvhClip(clip, localT, params.loop !== false) : evalIdle(localT);
    }
    default: return evalIdle(localT);
  }
}

/**
 * Returns deterministic audio/VFX events for a given motion track inside a scene.
 */
export function collectTrackEvents(track, actorId, groundSurface = 'concrete') {
  const events = [];
  const start = track.startSec;
  const dur = track.durationSec;
  const speed = track.params?.speed || 1.0;

  if (track.motion === 'run_cycle' || track.motion === 'run' || track.motion === 'run_ik') {
    const cycle = 0.50 / speed;
    const stepDt = cycle * 0.5;
    for (let t = 0; t < dur - 0.05; t += stepDt) {
      events.push({
        time: +(start + t).toFixed(3),
        type: groundSurface === 'puddle' ? 'footstep_puddle' : 'footstep_concrete',
        actorId,
        intensity: 0.72,
        vfx: 'dust_puff_small',
      });
    }
  } else if (track.motion === 'walk_cycle' || track.motion === 'walk' || track.motion === 'walk_ik' || track.motion === 'dramatic_walk_away') {
    const cycle = 0.92 / (track.motion === 'dramatic_walk_away' ? 0.8 : speed);
    const stepDt = cycle * 0.5;
    for (let t = 0; t < dur - 0.05; t += stepDt) {
      events.push({
        time: +(start + t).toFixed(3),
        type: groundSurface === 'puddle' ? 'footstep_puddle' : 'footstep_concrete',
        actorId,
        intensity: 0.42,
      });
    }
  } else if (track.motion === 'jump_arc') {
    events.push({ time: +(start + dur * 0.22).toFixed(3), type: 'jump_launch', actorId, intensity: 0.75, vfx: 'dust_burst' });
    events.push({ time: +(start + dur * 0.84).toFixed(3), type: 'land_thud', actorId, intensity: 0.92, vfx: 'dust_ring', cameraShake: 0.48 });
  } else if (track.motion === 'power_slide') {
    events.push({ time: +(start + dur * 0.14).toFixed(3), type: 'whoosh_fast', actorId, intensity: 0.82, vfx: 'sparks_trail' });
    events.push({ time: +(start + dur * 0.34).toFixed(3), type: 'footstep_puddle', actorId, intensity: 0.55 });
  } else if (track.motion === 'sword_slash_arc') {
    events.push({ time: +(start + dur * 0.36).toFixed(3), type: 'blade_whoosh', actorId, intensity: 0.95 });
    events.push({
      time: +(start + dur * 0.42).toFixed(3),
      type: 'metal_clang',
      actorId,
      intensity: 0.95,
      vfx: 'impact_star',
      hitstopSec: 0.14,
      cameraShake: 0.78,
      invertFlash: true,
    });
  } else if (track.motion === 'punch_combo_3hit') {
    events.push({ time: +(start + dur * 0.24).toFixed(3), type: 'punch_heavy', actorId, intensity: 0.55, cameraShake: 0.25 });
    events.push({ time: +(start + dur * 0.50).toFixed(3), type: 'punch_heavy', actorId, intensity: 0.72, cameraShake: 0.38 });
    events.push({ time: +(start + dur * 0.80).toFixed(3), type: 'punch_heavy', actorId, intensity: 0.96, vfx: 'impact_star', hitstopSec: 0.14, cameraShake: 0.8, invertFlash: true });
  } else if (track.motion === 'sit_and_type') {
    for (let t = 0.15; t < dur - 0.1; t += 0.22) {
      events.push({ time: +(start + t).toFixed(3), type: 'key_tap', actorId, intensity: 0.34 });
    }
  } else if (track.motion === 'idea_aha') {
    events.push({ time: +(start + dur * 0.36).toFixed(3), type: 'chime_bright', actorId, intensity: 0.82, vfx: 'lightbulb_pop' });
  }
  return events;
}
