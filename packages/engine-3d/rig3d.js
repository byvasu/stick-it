// stick-it v2.0 — Stylized 3D Toon Stickman Rig with Grease Pencil inverted-hull ink outlines.
// Uses true 3D transforms & named sockets so weapons, gear, hats & contacts line up from ALL 360° angles!

import * as THREE from './vendor/three.module.js';
import { clamp, ease, lerp } from './physics3d.js';

let _toonGradTex = null;
function getToonGradient() {
  if (_toonGradTex) return _toonGradTex;
  const canvas = document.createElement('canvas');
  canvas.width = 3; canvas.height = 1;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#5a5f70'; ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = '#b9c0d0'; ctx.fillRect(1, 0, 1, 1);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(2, 0, 1, 1);
  _toonGradTex = new THREE.CanvasTexture(canvas);
  _toonGradTex.minFilter = THREE.NearestFilter;
  _toonGradTex.magFilter = THREE.NearestFilter;
  return _toonGradTex;
}

export function createToonMaterial(color = '#f8fafc', emissive = null) {
  return new THREE.MeshToonMaterial({
    color: new THREE.Color(color),
    gradientMap: getToonGradient(),
    emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
    emissiveIntensity: emissive ? 0.35 : 0,
  });
}

export function createOutlineMaterial(color = '#070a12', thickness = 0.022) {
  return new THREE.ShaderMaterial({
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 p = position + normal * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color(color) },
    },
    side: THREE.BackSide,
  });
}

function makeOutlinedMesh(geo, mat, outlineMat, castShadow = true) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  if (outlineMat) {
    const out = new THREE.Mesh(geo, outlineMat);
    mesh.add(out);
  }
  return mesh;
}

/**
 * Build a 3D hierarchical stick-figure rig (height ~1.8m, standing feet at local y = 0).
 * Local +Z = forward facing direction, +Y = up.
 */
export function buildStickRig3D(spec = {}) {
  const scale = spec.scale ?? 1.0;
  const mat = createToonMaterial(spec.color || '#f4f6fa', spec.emissive || null);
  const accentMat = createToonMaterial(spec.accentColor || '#ff3b5c');
  const outlineMat = spec.outline === false ? null : createOutlineMaterial(spec.outlineColor || '#080c14', spec.outlineThickness ?? 0.024);

  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Pelvis pivot (height 0.92m above feet)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.92, 0);
  root.add(pelvis);

  // Torso (extends +Y from pelvis)
  const torsoPivot = new THREE.Group();
  pelvis.add(torsoPivot);
  const torsoMesh = makeOutlinedMesh(new THREE.CapsuleGeometry(0.075, 0.42, 6, 12), mat, outlineMat);
  torsoMesh.position.y = 0.28;
  torsoPivot.add(torsoMesh);

  // Chest socket at top of torso
  const chestSocket = new THREE.Group();
  chestSocket.position.set(0, 0.56, 0);
  torsoPivot.add(chestSocket);

  // Neck & Head
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.64, 0);
  torsoPivot.add(headPivot);
  const headMesh = makeOutlinedMesh(new THREE.SphereGeometry(0.16, 16, 14), mat, outlineMat);
  headMesh.position.y = 0.14;
  headPivot.add(headMesh);

  // Expressive eyes + animated mouth indicator on +Z front face so camera ALWAYS sees facing & speech!
  const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
  const eyeMat = new THREE.MeshBasicMaterial({ color: spec.eyeColor || '#0f172a' });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(0.055, 0.16, 0.145);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(-0.055, 0.16, 0.145);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.018, 0.02), new THREE.MeshBasicMaterial({ color: spec.mouthColor || '#0f172a' }));
  mouth.position.set(0, 0.09, 0.148);
  mouth.visible = false;
  headPivot.add(eyeL, eyeR, mouth);

  // Limb builder
  const makeArm = (sideSign) => {
    const sh = new THREE.Group();
    sh.position.set(sideSign * 0.14, 0.50, 0);
    torsoPivot.add(sh);
    const upper = makeOutlinedMesh(new THREE.CapsuleGeometry(0.048, 0.24, 5, 10), mat, outlineMat);
    upper.position.y = -0.16;
    sh.add(upper);

    const el = new THREE.Group();
    el.position.set(0, -0.32, 0);
    sh.add(el);
    const fore = makeOutlinedMesh(new THREE.CapsuleGeometry(0.042, 0.22, 5, 10), mat, outlineMat);
    fore.position.y = -0.15;
    el.add(fore);

    const handSocket = new THREE.Group();
    handSocket.position.set(0, -0.30, 0);
    el.add(handSocket);
    return { sh, el, handSocket };
  };

  const makeLeg = (sideSign) => {
    const hip = new THREE.Group();
    hip.position.set(sideSign * 0.09, -0.02, 0);
    pelvis.add(hip);
    const thigh = makeOutlinedMesh(new THREE.CapsuleGeometry(0.058, 0.34, 5, 10), mat, outlineMat);
    thigh.position.y = -0.22;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);
    const shin = makeOutlinedMesh(new THREE.CapsuleGeometry(0.048, 0.34, 5, 10), mat, outlineMat);
    shin.position.y = -0.22;
    knee.add(shin);

    const footSocket = new THREE.Group();
    footSocket.position.set(0, -0.44, 0);
    knee.add(footSocket);
    return { hip, knee, footSocket };
  };

  const armL = makeArm(1);
  const armR = makeArm(-1);
  const legL = makeLeg(1);
  const legR = makeLeg(-1);

  const sockets = {
    head: headPivot,
    face: headPivot,
    chest: chestSocket,
    back: chestSocket,
    hand_l: armL.handSocket,
    hand_r: armR.handSocket,
    foot_l: legL.footSocket,
    foot_r: legR.footSocket,
  };

  // Optional jersey/band accent strip across chest
  if (spec.accentBand) {
    const band = makeOutlinedMesh(new THREE.CylinderGeometry(0.088, 0.082, 0.12, 12), accentMat, null);
    band.position.y = 0.42;
    torsoPivot.add(band);
  }

  return {
    id: spec.id || 'actor',
    root, pelvis, torsoPivot, headPivot, armL, armR, legL, legR, sockets, mouth,
    mat, accentMat, outlineMat,
    getSocketWorldPosition(socketId, targetVec = new THREE.Vector3()) {
      root.updateMatrixWorld(true);
      const s = sockets[socketId] || torsoPivot;
      return s.getWorldPosition(targetVec);
    },
  };
}

/**
 * Evaluate expressive 3D motor poses (rotation values in radians, local +Z forward, +Y up).
 */
export function applyPose3D(rig, motion, t, dur = 1, params = {}) {
  const u = clamp(t / Math.max(0.001, dur), 0, 1);

  // Reset neutral stance
  rig.pelvis.position.set(0, 0.92, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  rig.torsoPivot.rotation.set(0, 0, 0);
  rig.headPivot.rotation.set(0, 0, 0);
  rig.armL.sh.rotation.set(0, 0, 0.18);
  rig.armL.el.rotation.set(-0.25, 0, 0);
  rig.armR.sh.rotation.set(0, 0, -0.18);
  rig.armR.el.rotation.set(-0.25, 0, 0);
  rig.legL.hip.rotation.set(0, 0, 0);
  rig.legL.knee.rotation.set(0.08, 0, 0);
  rig.legR.hip.rotation.set(0, 0, 0);
  rig.legR.knee.rotation.set(0.08, 0, 0);

  if (motion === 'idle') {
    const b = Math.sin(t * 2.5);
    rig.pelvis.position.y = 0.92 + b * 0.015;
    rig.torsoPivot.rotation.x = 0.05 + b * 0.025;
    rig.headPivot.rotation.y = Math.sin(t * 1.1) * 0.08;
  } else if (motion === 'run') {
    const cad = params.cadence ?? 2.8;
    const a = t * cad * Math.PI * 2;
    rig.pelvis.position.y = 0.88 + Math.abs(Math.sin(a)) * 0.10;
    rig.torsoPivot.rotation.x = 0.34;
    rig.legL.hip.rotation.x = -Math.sin(a) * 0.82;
    rig.legL.knee.rotation.x = Math.max(0.05, Math.cos(a) * 0.95);
    rig.legR.hip.rotation.x = -Math.sin(a + Math.PI) * 0.82;
    rig.legR.knee.rotation.x = Math.max(0.05, Math.cos(a + Math.PI) * 0.95);
    rig.armL.sh.rotation.x = Math.sin(a) * 0.78;
    rig.armL.el.rotation.x = -0.95;
    rig.armR.sh.rotation.x = Math.sin(a + Math.PI) * 0.78;
    rig.armR.el.rotation.x = -0.95;
  } else if (motion === 'bowl_deliver') {
    // Wind up & overhead bowling arm release synchronized around params.releaseFrac (default 0.65)
    const rel = params.releaseFrac ?? 0.65;
    const angle = u < rel ? lerp(0.5, -Math.PI * 1.95, ease('cubic_in', u / rel)) : lerp(-Math.PI * 1.95, -Math.PI * 2.45, ease('cubic_out', (u - rel) / (1 - rel)));
    rig.torsoPivot.rotation.x = lerp(0.1, 0.42, ease('sine_in_out', u));
    rig.armR.sh.rotation.x = angle;
    rig.armR.el.rotation.x = -0.08;
    rig.armL.sh.rotation.x = lerp(-1.2, 0.5, u);
    rig.legL.hip.rotation.x = -0.55;
    rig.legR.hip.rotation.x = 0.48;
  } else if (motion === 'bat_ready') {
    // Two-handed crouch holding bat down toward ground crease
    const b = Math.sin(t * 3.0) * 0.02;
    rig.pelvis.position.y = 0.82 + b;
    rig.torsoPivot.rotation.set(0.32, 0.25, 0);
    rig.headPivot.rotation.y = -0.25;
    rig.armR.sh.rotation.set(-0.55, 0.1, -0.15);
    rig.armR.el.rotation.set(-0.4, 0, 0);
    rig.armL.sh.rotation.set(-0.62, -0.15, 0.12);
    rig.armL.el.rotation.set(-0.35, 0, 0);
    rig.legL.hip.rotation.x = -0.35; rig.legL.knee.rotation.x = 0.45;
    rig.legR.hip.rotation.x = -0.15; rig.legR.knee.rotation.x = 0.35;
  } else if (motion === 'bat_swing') {
    // EXACT CONTACT-TIMED swing: coil -> swing hits dead-vertical/forward at params.contactFrac -> high follow-through!
    const cf = params.contactFrac ?? 0.42;
    let swingX;
    if (u < cf * 0.55) {
      // Anticipation backlift
      swingX = lerp(-0.55, -2.05, ease('sine_in_out', u / (cf * 0.55)));
    } else if (u < cf) {
      // Explosive drive right through contact point!
      swingX = lerp(-2.05, -0.18, ease('cubic_in', (u - cf * 0.55) / (cf * 0.45)));
    } else {
      // High textbook follow-through!
      swingX = lerp(-0.18, -2.65, ease('cubic_out', (u - cf) / (1 - cf)));
    }
    rig.pelvis.position.y = u < cf ? 0.80 : 0.88;
    rig.torsoPivot.rotation.set(u < cf ? 0.36 : 0.12, lerp(-0.35, 0.55, ease('cubic_in_out', u)), 0);
    rig.armR.sh.rotation.set(swingX, 0.08, -0.12);
    rig.armR.el.rotation.set(-0.22, 0, 0);
    rig.armL.sh.rotation.set(swingX + 0.06, -0.14, 0.14);
    rig.armL.el.rotation.set(-0.28, 0, 0);
    rig.legL.hip.rotation.x = -0.42; rig.legL.knee.rotation.x = 0.42;
    rig.legR.hip.rotation.x = 0.32; rig.legR.knee.rotation.x = 0.18;
  } else if (motion === 'umpire_six') {
    const raise = ease('back_out', clamp(u * 2.2, 0, 1));
    rig.armL.sh.rotation.set(-Math.PI * 0.96 * raise, 0, 0.12);
    rig.armR.sh.rotation.set(-Math.PI * 0.96 * raise, 0, -0.12);
    rig.armL.el.rotation.x = 0; rig.armR.el.rotation.x = 0;
  } else if (motion === 'celebrate') {
    const hop = Math.abs(Math.sin(t * 7.2)) * 0.18;
    rig.pelvis.position.y = 0.92 + hop;
    rig.armL.sh.rotation.set(-2.75, 0, 0.32);
    rig.armR.sh.rotation.set(-2.75, 0, -0.32);
    rig.armL.el.rotation.x = -0.25; rig.armR.el.rotation.x = -0.25;
  } else if (motion === 'dive_catch') {
    const tilt = ease('expo_out', clamp(u * 2.0, 0, 1));
    rig.pelvis.position.y = lerp(0.85, 0.28, tilt);
    rig.pelvis.rotation.x = lerp(0, Math.PI * 0.45, tilt);
    rig.armR.sh.rotation.set(-2.85, 0, -0.05);
    rig.armL.sh.rotation.set(-2.7, 0, 0.08);
    rig.armR.el.rotation.x = 0; rig.armL.el.rotation.x = 0;
  } else if (motion === 'kneel_sad') {
    const down = ease('cubic_in_out', clamp(u * 2.0, 0, 1));
    rig.pelvis.position.y = lerp(0.92, 0.44, down);
    rig.torsoPivot.rotation.x = lerp(0.05, 0.72, down);
    rig.headPivot.rotation.x = lerp(0, 0.45, down);
    rig.legL.hip.rotation.x = lerp(0, -1.1, down); rig.legL.knee.rotation.x = lerp(0.08, 1.85, down);
    rig.legR.hip.rotation.x = lerp(0, -1.1, down); rig.legR.knee.rotation.x = lerp(0.08, 1.85, down);
    rig.armL.sh.rotation.x = lerp(0, -0.85, down);
    rig.armR.sh.rotation.x = lerp(0, -0.85, down);
  } else if (motion === 'speak_pulse') {
    const w = Math.sin(t * 5.2);
    rig.torsoPivot.rotation.x = 0.08 + w * 0.05;
    rig.headPivot.rotation.x = w * 0.08;
    rig.armR.sh.rotation.set(-0.9 - Math.max(0, w) * 0.4, 0, -0.22);
    rig.armR.el.rotation.x = -0.85;
    rig.mouth.visible = true;
    rig.mouth.scale.set(1.0, 0.8 + Math.abs(Math.sin(t * 14)) * 2.2, 1.0);
  } else if (motion === 'bvh_3d' && params.clip && Array.isArray(params.clip.frames) && params.clip.frames.length) {
    // Native 3D BVH clip playback — preserves full X, Y, Z rotations from ANY camera angle!
    const clip = params.clip;
    const clipFps = clip.fps || 24;
    const loop = params.loop !== false;
    const rawIdx = t * clipFps * (params.speed ?? 1.0);
    const n = clip.frames.length;
    const idx = loop ? (Math.floor(rawIdx) % n + n) % n : Math.min(n - 1, Math.max(0, Math.floor(rawIdx)));
    const nextIdx = loop ? (idx + 1) % n : Math.min(n - 1, idx + 1);
    const frac = rawIdx - Math.floor(rawIdx);
    const fa = clip.frames[idx] || {};
    const fb = clip.frames[nextIdx] || fa;
    const setRot = (group, key) => {
      const a = fa[key], b = fb[key];
      if (!a && !b) return;
      const ra = a || [0, 0, 0], rb = b || ra;
      group.rotation.set(lerp(ra[0], rb[0], frac), lerp(ra[1], rb[1], frac), lerp(ra[2], rb[2], frac));
    };
    if (fa.pelvisPos || fb.pelvisPos) {
      const pa = fa.pelvisPos || [0, 0.92, 0], pb = fb.pelvisPos || pa;
      rig.pelvis.position.set(lerp(pa[0], pb[0], frac), lerp(pa[1], pb[1], frac), lerp(pa[2], pb[2], frac));
    }
    setRot(rig.pelvis, 'pelvis');
    setRot(rig.torsoPivot, 'spine');
    setRot(rig.headPivot, 'head');
    setRot(rig.armL.sh, 'shoulder_l');
    setRot(rig.armL.el, 'elbow_l');
    setRot(rig.armR.sh, 'shoulder_r');
    setRot(rig.armR.el, 'elbow_r');
    setRot(rig.legL.hip, 'hip_l');
    setRot(rig.legL.knee, 'knee_l');
    setRot(rig.legR.hip, 'hip_r');
    setRot(rig.legR.knee, 'knee_r');
  } else if (motion === 'keyframe_3d' && Array.isArray(params.keyframes) && params.keyframes.length) {
    const kfs = params.keyframes;
    let a = kfs[0], b = kfs[kfs.length - 1], f = 0;
    for (let i = 0; i < kfs.length - 1; i++) {
      if (u >= kfs[i].t && u <= kfs[i + 1].t) {
        a = kfs[i]; b = kfs[i + 1];
        f = ease(b.ease || 'sine_in_out', (u - a.t) / Math.max(0.001, b.t - a.t));
        break;
      }
    }
    const ap = a.rot || {}, bp = b.rot || {};
    if (ap.torsoX != null || bp.torsoX != null) rig.torsoPivot.rotation.x = lerp(ap.torsoX ?? 0, bp.torsoX ?? 0, f);
    if (ap.torsoY != null || bp.torsoY != null) rig.torsoPivot.rotation.y = lerp(ap.torsoY ?? 0, bp.torsoY ?? 0, f);
    if (ap.armRX != null || bp.armRX != null) rig.armR.sh.rotation.x = lerp(ap.armRX ?? 0, bp.armRX ?? 0, f);
    if (ap.armLX != null || bp.armLX != null) rig.armL.sh.rotation.x = lerp(ap.armLX ?? 0, bp.armLX ?? 0, f);
    if (ap.legLX != null || bp.legLX != null) rig.legL.hip.rotation.x = lerp(ap.legLX ?? 0, bp.legLX ?? 0, f);
    if (ap.legRX != null || bp.legRX != null) rig.legR.hip.rotation.x = lerp(ap.legRX ?? 0, bp.legRX ?? 0, f);
  }
  if (motion !== 'speak_pulse' && rig.mouth) {
    rig.mouth.visible = !!params.speaking;
    if (params.speaking) rig.mouth.scale.set(1.0, 0.8 + Math.abs(Math.sin(t * 14)) * 2.2, 1.0);
  }
}
