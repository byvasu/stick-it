// stick-it v3.3 — Stylized 3D Toon & Detailed Character Rig with Grease Pencil inverted-hull ink outlines,
// articulated 5-finger hands, layered clothing (kurta/tunic, open biker leather jacket, police uniform),
// expressive 3D face (eyebrows, iris/catchlight gaze, smirk/smile/gasp/grit mouths), footwear & stunt poses.
// 100% backward-compatible with all v2.0–v3.2 scenes.

import * as THREE from './vendor/three.module.js';
import { clamp, ease, lerp } from './physics3d.js';
import { buildProceduralPbrMaps, ensureUv2 } from './procedural_pbr.js';

let _toonGradTex = null;
function getToonGradient() {
  if (_toonGradTex) return _toonGradTex;
  const canvas = document.createElement('canvas');
  canvas.width = 4; canvas.height = 1;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#474d5e'; ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = '#8b93a7'; ctx.fillRect(1, 0, 1, 1);
  ctx.fillStyle = '#cfd6e6'; ctx.fillRect(2, 0, 1, 1);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(3, 0, 1, 1);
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

export function createPbrClothMaterial(color = '#1c1917', roughness = 0.36, metalness = 0.22, kind = 'leather') {
  const maps = buildProceduralPbrMaps({ kind, colorA: color, repeat: [2, 2], bumpStrength: kind === 'leather' ? 0.75 : 0.45 });
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    map: maps.map,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: maps.roughnessMap,
    roughness,
    metalness,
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

function buildArticulatedHand(sideSign, skinMat, gloveMat, outlineMat) {
  const grp = new THREE.Group();
  const palmMat = gloveMat || skinMat;
  // Sculpted palm block
  const palm = makeOutlinedMesh(new THREE.BoxGeometry(0.064, 0.072, 0.032), palmMat, outlineMat);
  palm.position.set(0, -0.032, 0.004);
  grp.add(palm);

  // Opposable 2-segment thumb
  const thumbPivot = new THREE.Group();
  thumbPivot.position.set(sideSign * 0.034, -0.022, 0.014);
  thumbPivot.rotation.set(0.25, sideSign * 0.35, sideSign * 0.55);
  const thumbProx = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.024, 4, 6), palmMat);
  thumbProx.position.y = -0.016;
  const thumbTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.020, 4, 6), skinMat);
  thumbTip.position.set(-sideSign * 0.008, -0.036, 0.010);
  thumbTip.rotation.z = -sideSign * 0.45;
  thumbPivot.add(thumbProx, thumbTip);
  grp.add(thumbPivot);

  // 4 articulated fingers (index, middle, ring, pinky) with proximal + distal curl joints
  const fingers = [];
  const xOffsets = [0.023, 0.008, -0.007, -0.021].map((v) => v * sideSign);
  const lengths = [0.032, 0.036, 0.033, 0.026];
  for (let i = 0; i < 4; i++) {
    const knuckle = new THREE.Group();
    knuckle.position.set(xOffsets[i], -0.066, 0.006);
    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, lengths[i] * 0.55, 4, 6), skinMat);
    prox.position.y = -lengths[i] * 0.32;
    knuckle.add(prox);

    const midJoint = new THREE.Group();
    midJoint.position.set(0, -lengths[i] * 0.62, 0);
    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, lengths[i] * 0.48, 4, 6), skinMat);
    dist.position.y = -lengths[i] * 0.28;
    midJoint.add(dist);
    knuckle.add(midJoint);

    grp.add(knuckle);
    fingers.push({ knuckle, midJoint });
  }
  return { grp, thumbPivot, fingers };
}

function setHandCurl(handCtrl, curlFrac = 0.35, spread = 0.0) {
  if (!handCtrl) return;
  const c = clamp(curlFrac, 0, 1.25);
  for (let i = 0; i < handCtrl.fingers.length; i++) {
    const f = handCtrl.fingers[i];
    f.knuckle.rotation.x = c * 1.32;
    f.knuckle.rotation.z = (i - 1.5) * spread * 0.18;
    f.midJoint.rotation.x = c * 1.45;
  }
  handCtrl.thumbPivot.rotation.x = 0.25 + c * 0.72;
}

function buildFootwear(kind, mat, soleMat, outlineMat) {
  const grp = new THREE.Group();
  if (kind === 'boots') {
    const shaft = makeOutlinedMesh(new THREE.CylinderGeometry(0.054, 0.058, 0.13, 10), mat, outlineMat);
    shaft.position.set(0, 0.075, 0);
    const vamp = makeOutlinedMesh(new THREE.BoxGeometry(0.098, 0.068, 0.19), mat, outlineMat);
    vamp.position.set(0, 0.038, 0.038);
    const toe = makeOutlinedMesh(new THREE.SphereGeometry(0.049, 10, 8), mat, null);
    toe.scale.set(1.0, 0.72, 1.15);
    toe.position.set(0, 0.035, 0.125);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.018, 0.22), soleMat);
    sole.position.set(0, 0.009, 0.042);
    grp.add(shaft, vamp, toe, sole);
  } else {
    const shoe = makeOutlinedMesh(new THREE.BoxGeometry(0.092, 0.056, 0.18), mat, outlineMat);
    shoe.position.set(0, 0.032, 0.036);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.014, 0.19), soleMat);
    sole.position.set(0, 0.007, 0.036);
    grp.add(shoe, sole);
  }
  return grp;
}

/**
 * Build a 3D hierarchical character rig (height ~1.8m, standing feet at local y = 0).
 * Local +Z = forward facing direction, +Y = up.
 */
export function buildStickRig3D(spec = {}, shade = false) {
  const scale = spec.scale ?? 1.0;
  const outfit = spec.outfit || null;
  const detailed = !!(spec.detailed || outfit || spec.hands === 'articulated' || spec.face === 'detailed');

  const baseColor = outfit?.kurtaColor || outfit?.shirtColor || spec.color || '#f4f6fa';
  const skinColor = spec.skinColor || (detailed ? '#e0a984' : baseColor);
  const pantsColor = outfit?.pantsColor || (detailed ? '#f1f5f9' : baseColor);
  const sleeveColor = outfit?.jacket ? (outfit.jacket.color || '#18181b') : (outfit?.sleeveColor || baseColor);

  const bodyMaterial = (color, emissive = null) => shade && !spec.toon
    ? new THREE.MeshStandardMaterial({
      color, roughness: spec.roughness ?? 0.66, metalness: spec.metalness ?? 0,
      emissive: emissive || 0, emissiveIntensity: 0.35,
    })
    : createToonMaterial(color, emissive);
  const mat = bodyMaterial(baseColor, spec.emissive);
  const skinMat = bodyMaterial(skinColor);
  const pantsMat = bodyMaterial(pantsColor);
  const sleeveMat = outfit?.jacket
    ? createPbrClothMaterial(sleeveColor, outfit.jacket.roughness ?? 0.34, outfit.jacket.metalness ?? 0.24)
    : bodyMaterial(sleeveColor);
  const accentMat = bodyMaterial(spec.accentColor || '#ff3b5c');
  const outlineMat = spec.outline === false ? null : createOutlineMaterial(spec.outlineColor || '#080c14', spec.outlineThickness ?? 0.022);

  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Pelvis pivot (height 0.92m above feet)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.92, 0);
  root.add(pelvis);

  // Torso (extends +Y from pelvis)
  const torsoPivot = new THREE.Group();
  pelvis.add(torsoPivot);

  if (detailed) {
    // Sculpted athletic chest & waist taper instead of skinny wire capsule
    const waist = makeOutlinedMesh(new THREE.CylinderGeometry(0.118, 0.104, 0.24, 14), mat, outlineMat);
    waist.scale.set(1.12, 1, 0.78);
    waist.position.y = 0.13;
    const chest = makeOutlinedMesh(new THREE.CylinderGeometry(0.148, 0.118, 0.30, 14), mat, outlineMat);
    chest.scale.set(1.16, 1, 0.80);
    chest.position.y = 0.39;
    torsoPivot.add(waist, chest);

    // Sculpted neck cylinder
    const neck = makeOutlinedMesh(new THREE.CylinderGeometry(0.048, 0.056, 0.11, 10), skinMat, outlineMat);
    neck.position.y = 0.59;
    torsoPivot.add(neck);
  } else {
    const torsoMesh = makeOutlinedMesh(new THREE.CapsuleGeometry(0.075, 0.42, 6, 12), mat, outlineMat);
    torsoMesh.position.y = 0.28;
    torsoPivot.add(torsoMesh);
  }

  // Optional Kurta / Tunic skirt (knee-length flared white kurta with side slits + mandarin collar!)
  let kurtaSkirt = null;
  if (outfit?.kurtaColor || outfit?.tunic) {
    const kMat = bodyMaterial(outfit.kurtaColor || baseColor);
    // Mandarin bandhgala collar & button placket
    const collar = makeOutlinedMesh(new THREE.CylinderGeometry(0.068, 0.074, 0.055, 12), kMat, null);
    collar.position.y = 0.56;
    const placket = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.26, 0.015), createToonMaterial('#e2e8f0'));
    placket.position.set(0, 0.41, 0.118);
    torsoPivot.add(collar, placket);

    // Draped front & back split-hem kurta flaps hanging from pelvis so legs articulate cleanly on bike!
    kurtaSkirt = new THREE.Group();
    const frontFlap = makeOutlinedMesh(new THREE.BoxGeometry(0.24, 0.36, 0.032), kMat, outlineMat);
    frontFlap.position.set(0, -0.17, 0.095);
    frontFlap.rotation.x = -0.06;
    const backFlap = makeOutlinedMesh(new THREE.BoxGeometry(0.25, 0.38, 0.032), kMat, outlineMat);
    backFlap.position.set(0, -0.18, -0.095);
    backFlap.rotation.x = 0.08;
    pelvis.add(kurtaSkirt);
    kurtaSkirt.add(frontFlap, backFlap);
  }

  // Optional Open Biker Leather Jacket over the Kurta!
  if (outfit?.jacket) {
    const jColor = outfit.jacket.color || '#18181b';
    const jMat = createPbrClothMaterial(jColor, outfit.jacket.roughness ?? 0.32, outfit.jacket.metalness ?? 0.28);
    const lapelMat = createPbrClothMaterial(outfit.jacket.lapelColor || '#27272a', 0.28, 0.45);
    const zipMat = createPbrClothMaterial('#d4d4d8', 0.18, 0.88);

    // Back leather panel
    const backPanel = makeOutlinedMesh(new THREE.BoxGeometry(0.32, 0.46, 0.055), jMat, outlineMat);
    backPanel.position.set(0, 0.31, -0.088);
    torsoPivot.add(backPanel);

    // Left & right open front leather panels (revealing crisp white kurta down the middle!)
    for (const s of [-1, 1]) {
      const frontSide = makeOutlinedMesh(new THREE.BoxGeometry(0.105, 0.45, 0.055), jMat, outlineMat);
      frontSide.position.set(s * 0.112, 0.31, 0.088);
      frontSide.rotation.y = -s * 0.18;

      // Angled biker lapel + metallic snap/zipper strip
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.21, 0.018), lapelMat);
      lapel.position.set(s * 0.072, 0.41, 0.122);
      lapel.rotation.z = -s * 0.24;

      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.42, 0.014), zipMat);
      zip.position.set(s * 0.058, 0.31, 0.120);

      // Shoulder biker pad
      const ep = makeOutlinedMesh(new THREE.BoxGeometry(0.095, 0.036, 0.125), lapelMat, null);
      ep.position.set(s * 0.155, 0.535, 0);
      ep.rotation.z = -s * 0.15;

      torsoPivot.add(frontSide, lapel, zip, ep);
    }
    // Popped biker jacket collar around back/sides of neck
    const jCollar = makeOutlinedMesh(new THREE.CylinderGeometry(0.092, 0.105, 0.075, 12, 1, true, Math.PI * 0.32, Math.PI * 1.36), jMat, null);
    jCollar.position.y = 0.565;
    torsoPivot.add(jCollar);
  }

  // Optional Indian Police Khaki Uniform Details (cross-belt, waist belt, brass buckle, badge pockets)
  if (outfit?.uniform === 'indian_police') {
    const beltMat = createPbrClothMaterial('#3f2314', 0.45, 0.2);
    const brassMat = createPbrClothMaterial('#fbbf24', 0.22, 0.85);
    const waistBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.126, 0.05, 14), beltMat);
    waistBelt.scale.set(1.14, 1, 0.82);
    waistBelt.position.y = 0.11;
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.044, 0.02), brassMat);
    buckle.position.set(0, 0.11, 0.108);
    const crossBelt = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.48, 0.21), beltMat);
    crossBelt.position.set(0.01, 0.33, 0);
    crossBelt.rotation.z = 0.52;
    torsoPivot.add(waistBelt, buckle, crossBelt);
  }

  // Optional NPC colorful waistcoat / ethnic Nehru vest
  if (outfit?.vestColor) {
    const vMat = createToonMaterial(outfit.vestColor);
    const vest = makeOutlinedMesh(new THREE.CylinderGeometry(0.154, 0.126, 0.38, 12), vMat, outlineMat);
    vest.scale.set(1.15, 1, 0.82);
    vest.position.y = 0.32;
    torsoPivot.add(vest);
  }

  // Chest socket at top of torso + dedicated back socket offset cleanly behind jacket/spine (zero back-panel cloth clipping!)
  const chestSocket = new THREE.Group();
  chestSocket.position.set(0, 0.56, 0);
  torsoPivot.add(chestSocket);
  const backSocket = new THREE.Group();
  backSocket.position.set(0, 0.52, outfit?.jacket ? -0.145 : (detailed ? -0.105 : -0.06));
  torsoPivot.add(backSocket);

  // Neck & Head
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.64, 0);
  torsoPivot.add(headPivot);
  const headMesh = makeOutlinedMesh(new THREE.SphereGeometry(0.16, 18, 16), skinMat, outlineMat);
  headMesh.position.y = 0.14;
  headPivot.add(headMesh);

  // Facial Features: Expressive Eyes, Catchlights, Eyebrows, Nose & Multi-State Mouth!
  let faceCtrl = null;
  let mouth = null;
  if (detailed || spec.face === 'detailed') {
    const scleraMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const pupilMat = new THREE.MeshBasicMaterial({ color: spec.eyeColor || '#0f172a' });
    const browMat = createToonMaterial(spec.hairColor || '#18181b');

    const makeDetailedEye = (sx) => {
      const eGrp = new THREE.Group();
      eGrp.position.set(sx * 0.056, 0.158, 0.142);
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), scleraMat);
      sclera.scale.set(1.12, 0.92, 0.55);
      const pupilGrp = new THREE.Group();
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), pupilMat);
      iris.position.z = 0.010;
      const catchlight = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 6, 6), scleraMat);
      catchlight.position.set(0.005, 0.006, 0.022);
      pupilGrp.add(iris, catchlight);
      eGrp.add(sclera, pupilGrp);
      headPivot.add(eGrp);
      return { eGrp, pupilGrp };
    };
    const dEyeL = makeDetailedEye(1);
    const dEyeR = makeDetailedEye(-1);

    // Sculpted 3D nose bridge
    const nose = makeOutlinedMesh(new THREE.ConeGeometry(0.020, 0.052, 6), skinMat, null);
    nose.rotation.x = Math.PI * 0.42;
    nose.position.set(0, 0.132, 0.166);
    headPivot.add(nose);

    // Articulated eyebrows for fierce determination, cocky smirk, or startled NPC shock!
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.014, 0.018), browMat);
    browL.position.set(0.058, 0.195, 0.148);
    const browR = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.014, 0.018), browMat);
    browR.position.set(-0.058, 0.195, 0.148);
    headPivot.add(browL, browR);

    // Optional moustache / beard stubble
    if (spec.mustache) {
      const stache = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.018, 0.022), browMat);
      stache.position.set(0, 0.104, 0.156);
      headPivot.add(stache);
    }
    if (spec.beard) {
      const jawBeard = new THREE.Mesh(new THREE.SphereGeometry(0.154, 14, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.42), browMat);
      jawBeard.position.set(0, 0.132, 0.014);
      headPivot.add(jawBeard);
    }

    // Multi-expression 3D mouth sub-meshes (neutral, smirk, broad smile with white teeth, startled gasp)
    const lipDark = new THREE.MeshBasicMaterial({ color: '#1e1b18' });
    const teethMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });

    const mouthNeutral = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.012, 0.016), lipDark);
    mouthNeutral.position.set(0, 0.084, 0.152);

    // Cocky Dhoom-hero asymmetric smirk!
    const mouthSmirk = new THREE.Group();
    mouthSmirk.position.set(0.008, 0.086, 0.152);
    const smirkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.036, -0.004, 0),
      new THREE.Vector3(0.004, -0.003, 0.004),
      new THREE.Vector3(0.040, 0.018, -0.004),
    ]);
    const smirkLip = new THREE.Mesh(new THREE.TubeGeometry(smirkCurve, 10, 0.007, 6, false), lipDark);
    const smirkTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.011, 0.012), teethMat);
    smirkTeeth.position.set(0.014, 0.004, -0.001);
    smirkTeeth.rotation.z = 0.24;
    mouthSmirk.add(smirkLip, smirkTeeth);
    mouthSmirk.visible = false;

    // Broad victorious smile (bright white grin arc!)
    const mouthSmile = new THREE.Group();
    mouthSmile.position.set(0, 0.086, 0.151);
    const smileCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.046, 0.016, -0.005),
      new THREE.Vector3(-0.020, -0.006, 0.004),
      new THREE.Vector3(0.020, -0.006, 0.004),
      new THREE.Vector3(0.046, 0.016, -0.005),
    ]);
    const smileOutline = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 12, 0.008, 6, false), lipDark);
    const smileTeeth = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.020, 12, 1, false, -0.65, 1.30), teethMat);
    smileTeeth.position.set(0, 0.004, -0.032);
    mouthSmile.add(smileOutline, smileTeeth);
    mouthSmile.visible = false;

    // Open-mouth gasp / shout (for startled NPCs and cops!)
    const mouthGasp = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), lipDark);
    mouthGasp.scale.set(0.95, 1.25, 0.45);
    mouthGasp.position.set(0, 0.082, 0.152);
    mouthGasp.visible = false;

    headPivot.add(mouthNeutral, mouthSmirk, mouthSmile, mouthGasp);
    mouth = mouthNeutral;
    faceCtrl = { dEyeL, dEyeR, browL, browR, mouthNeutral, mouthSmirk, mouthSmile, mouthGasp };
  } else {
    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({ color: spec.eyeColor || '#0f172a' });
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(0.055, 0.16, 0.145);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(-0.055, 0.16, 0.145);
    mouth = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.018, 0.02), new THREE.MeshBasicMaterial({ color: spec.mouthColor || '#0f172a' }));
    mouth.position.set(0, 0.09, 0.148);
    mouth.visible = false;
    headPivot.add(eyeL, eyeR, mouth);
  }

  // Headwear & Hair Styles!
  if (spec.headwear === 'windswept_hair') {
    const hMat = createToonMaterial(spec.hairColor || '#141418');
    const crown = makeOutlinedMesh(new THREE.SphereGeometry(0.168, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hMat, outlineMat);
    crown.position.set(0, 0.152, -0.012);
    crown.rotation.x = -0.22;
    headPivot.add(crown);
    // Layered swept-back hair spikes/locks streaming in the wind!
    const spikes = [
      [0.0, 0.29, 0.06, -0.75, 0, 0.048, 0.16],
      [0.07, 0.27, 0.04, -0.72, 0.22, 0.042, 0.15],
      [-0.07, 0.27, 0.04, -0.72, -0.22, 0.042, 0.15],
      [0.12, 0.21, -0.02, -0.65, 0.35, 0.036, 0.14],
      [-0.12, 0.21, -0.02, -0.65, -0.35, 0.036, 0.14],
      [0.0, 0.22, -0.13, -0.95, 0, 0.050, 0.17],
    ];
    for (const [hx, hy, hz, rx, rz, rad, len] of spikes) {
      const lock = makeOutlinedMesh(new THREE.ConeGeometry(rad, len, 7), hMat, outlineMat);
      lock.position.set(hx, hy, hz);
      lock.rotation.set(rx, 0, rz);
      headPivot.add(lock);
    }
  } else if (spec.headwear === 'police_cap') {
    const capKhaki = createToonMaterial('#a68b5b');
    const bandNavy = createToonMaterial('#1e3a8a');
    const visorBlack = createPbrClothMaterial('#0f172a', 0.25, 0.4);
    const badgeGold = createPbrClothMaterial('#fbbf24', 0.2, 0.9);
    const band = makeOutlinedMesh(new THREE.CylinderGeometry(0.162, 0.158, 0.055, 16), bandNavy, outlineMat);
    band.position.set(0, 0.245, 0);
    const topCrown = makeOutlinedMesh(new THREE.CylinderGeometry(0.195, 0.162, 0.065, 16), capKhaki, outlineMat);
    topCrown.position.set(0, 0.295, 0.01);
    topCrown.rotation.x = -0.08;
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.016, 14, 1, false, -0.85, 1.7), visorBlack);
    visor.position.set(0, 0.224, 0.052);
    visor.rotation.x = 0.24;
    const crest = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), badgeGold);
    crest.position.set(0, 0.265, 0.162);
    headPivot.add(band, topCrown, visor, crest);
  } else if (spec.headwear === 'turban') {
    const tMat = createToonMaterial(spec.turbanColor || '#ea580c');
    const t1 = makeOutlinedMesh(new THREE.TorusGeometry(0.135, 0.058, 10, 18), tMat, outlineMat);
    t1.rotation.x = Math.PI * 0.46;
    t1.position.set(0, 0.235, -0.005);
    const t2 = makeOutlinedMesh(new THREE.SphereGeometry(0.155, 14, 12), tMat, outlineMat);
    t2.scale.set(1.08, 0.78, 1.12);
    t2.position.set(0, 0.265, -0.01);
    headPivot.add(t1, t2);
  } else if (spec.headwear === 'short_hair') {
    const hMat = createToonMaterial(spec.hairColor || '#1e1b18');
    const cap = makeOutlinedMesh(new THREE.SphereGeometry(0.165, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hMat, outlineMat);
    cap.position.set(0, 0.148, -0.008);
    cap.rotation.x = -0.15;
    headPivot.add(cap);
  }

  // Optional Aviator Forehead Sunglasses (pushed stylishly onto brow or worn over eyes!)
  if (spec.sunglasses) {
    const frameMat = createPbrClothMaterial('#eab308', 0.2, 0.9);
    const lensMat = createPbrClothMaterial('#090d16', 0.12, 0.85);
    const sg = new THREE.Group();
    sg.position.set(0, spec.sunglassesOnBrow ? 0.235 : 0.160, spec.sunglassesOnBrow ? 0.128 : 0.154);
    if (spec.sunglassesOnBrow) sg.rotation.x = -0.38;
    for (const sx of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), lensMat);
      lens.scale.set(1.18, 0.86, 0.28);
      lens.position.x = sx * 0.056;
      sg.add(lens);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.008, 0.010), frameMat);
    bridge.position.y = 0.012;
    sg.add(bridge);
    headPivot.add(sg);
  }

  const gloveMat = spec.gloves ? createPbrClothMaterial(spec.gloveColor || '#18181b', 0.4, 0.2) : null;
  const handCtrls = { L: null, R: null };

  // Limb builder
  const makeArm = (sideSign, key) => {
    const sh = new THREE.Group();
    sh.position.set(sideSign * (detailed ? 0.18 : 0.14), 0.50, 0);
    torsoPivot.add(sh);
    const upper = makeOutlinedMesh(new THREE.CapsuleGeometry(detailed ? 0.054 : 0.048, 0.24, 5, 10), sleeveMat, outlineMat);
    upper.position.y = -0.16;
    sh.add(upper);

    const el = new THREE.Group();
    el.position.set(0, -0.32, 0);
    sh.add(el);
    const fore = makeOutlinedMesh(new THREE.CapsuleGeometry(detailed ? 0.046 : 0.042, 0.22, 5, 10), sleeveMat, outlineMat);
    fore.position.y = -0.15;
    el.add(fore);

    const handSocket = new THREE.Group();
    handSocket.position.set(0, -0.28, 0);
    el.add(handSocket);

    if (detailed || spec.hands === 'articulated') {
      const hc = buildArticulatedHand(sideSign, skinMat, gloveMat, outlineMat);
      handSocket.add(hc.grp);
      handCtrls[key] = hc;
      setHandCurl(hc, 0.35);
    }
    return { sh, el, handSocket };
  };

  const shoeMat = createPbrClothMaterial(spec.shoeColor || '#1c1917', 0.42, 0.22);
  const soleMat = createPbrClothMaterial('#09090b', 0.85, 0.05);

  const makeLeg = (sideSign) => {
    const hip = new THREE.Group();
    hip.position.set(sideSign * (detailed ? 0.10 : 0.09), -0.02, 0);
    pelvis.add(hip);
    const thigh = makeOutlinedMesh(new THREE.CapsuleGeometry(detailed ? 0.066 : 0.058, 0.34, 5, 10), pantsMat, outlineMat);
    thigh.position.y = -0.22;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);
    const shin = makeOutlinedMesh(new THREE.CapsuleGeometry(detailed ? 0.054 : 0.048, 0.34, 5, 10), pantsMat, outlineMat);
    shin.position.y = -0.22;
    knee.add(shin);

    const footSocket = new THREE.Group();
    footSocket.position.set(0, -0.44, 0);
    knee.add(footSocket);

    if (detailed || spec.footwear) {
      footSocket.add(buildFootwear(spec.footwear || 'boots', shoeMat, soleMat, outlineMat));
    }
    return { hip, knee, footSocket };
  };

  const armL = makeArm(1, 'L');
  const armR = makeArm(-1, 'R');
  const legL = makeLeg(1);
  const legR = makeLeg(-1);

  const sockets = {
    head: headPivot,
    face: headPivot,
    chest: chestSocket,
    back: backSocket,
    hand_l: armL.handSocket,
    hand_r: armR.handSocket,
    foot_l: legL.footSocket,
    foot_r: legR.footSocket,
  };

  if (spec.accentBand && !outfit) {
    const band = makeOutlinedMesh(new THREE.CylinderGeometry(0.088, 0.082, 0.12, 12), accentMat, null);
    band.position.y = 0.42;
    torsoPivot.add(band);
  }

  return {
    id: spec.id || 'actor',
    root, pelvis, torsoPivot, headPivot, armL, armR, legL, legR, sockets, mouth,
    faceCtrl, handCtrls, kurtaSkirt,
    mat, accentMat, outlineMat,
    getSocketWorldPosition(socketId, targetVec = new THREE.Vector3()) {
      root.updateMatrixWorld(true);
      const s = sockets[socketId] || torsoPivot;
      return s.getWorldPosition(targetVec);
    },
  };
}

function applyFacialExpression(rig, expr = 'neutral', eyeGazeX = 0, t = 0) {
  const fc = rig.faceCtrl;
  if (!fc) return;
  fc.mouthNeutral.visible = expr === 'neutral' || expr === 'grit';
  fc.mouthSmirk.visible = expr === 'smirk';
  fc.mouthSmile.visible = expr === 'smile';
  fc.mouthGasp.visible = expr === 'gasp';

  // Subtle eye pupil gaze shift (for looking back over shoulder or scanning road!)
  const gx = clamp(eyeGazeX, -1, 1) * 0.011;
  fc.dEyeL.pupilGrp.position.x = gx;
  fc.dEyeR.pupilGrp.position.x = gx;

  // Expressive eyebrow angles!
  if (expr === 'smirk') {
    fc.browL.position.y = 0.203; fc.browL.rotation.z = -0.18; // Cocked confident brow!
    fc.browR.position.y = 0.191; fc.browR.rotation.z = -0.14;
  } else if (expr === 'smile') {
    fc.browL.position.y = 0.202; fc.browL.rotation.z = -0.10;
    fc.browR.position.y = 0.202; fc.browR.rotation.z = 0.10;
  } else if (expr === 'grit') {
    fc.browL.position.y = 0.187; fc.browL.rotation.z = 0.24;
    fc.browR.position.y = 0.187; fc.browR.rotation.z = -0.24;
  } else if (expr === 'gasp') {
    fc.browL.position.y = 0.212; fc.browL.rotation.z = -0.22;
    fc.browR.position.y = 0.212; fc.browR.rotation.z = 0.22;
    fc.mouthGasp.scale.y = 1.15 + Math.sin(t * 12) * 0.15;
  } else {
    fc.browL.position.y = 0.195; fc.browL.rotation.z = 0.04;
    fc.browR.position.y = 0.195; fc.browR.rotation.z = -0.04;
  }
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
  if (rig.handCtrls.L) setHandCurl(rig.handCtrls.L, 0.32, 0.05);
  if (rig.handCtrls.R) setHandCurl(rig.handCtrls.R, 0.32, 0.05);
  const ks = rig.kurtaSkirt?.children;
  if (ks && ks.length >= 2) {
    ks[0].position.set(0, -0.17, 0.095); ks[0].rotation.set(-0.06, 0, 0);
    ks[1].position.set(0, -0.18, -0.095); ks[1].rotation.set(0.08, 0, 0);
  }
  const seatKurta = () => {
    // Kurta front hem drapes over the thighs and back hem over the saddle while riding (no leg clipping!)
    if (!ks || ks.length < 2) return;
    ks[0].position.set(0, 0.01, 0.21); ks[0].rotation.set(-1.30, 0, 0);
    ks[1].position.set(0, 0.045, -0.20); ks[1].rotation.set(1.20, 0, 0);
  };

  let expr = params.expression || 'neutral';
  let eyeGazeX = params.eyeGazeX ?? 0;

  if (motion === 'idle') {
    const b = Math.sin(t * 2.5);
    rig.pelvis.position.y = 0.92 + b * 0.015;
    rig.torsoPivot.rotation.x = 0.05 + b * 0.025;
    rig.headPivot.rotation.y = (params.headTurnY ?? 0) + Math.sin(t * 1.1) * 0.08;
  } else if (motion === 'bike_ride') {
    // Classic Royal Enfield Bullet riding posture (hands gripping chrome wide handlebars, knees straddling teardrop tank!)
    const tuck = params.tuck ?? 0.0;
    const vibe = Math.sin(t * 44.0) * 0.005; // Subtle 350cc single-cylinder "dug-dug" engine thump!
    rig.pelvis.position.set(0, 0.02 + vibe, 0);
    rig.torsoPivot.rotation.x = lerp(0.28, 0.68, tuck);
    rig.torsoPivot.rotation.z = ((params.bodyLeanDeg ?? 0) * Math.PI) / 180;

    // Smoothly turn torso + head to look back at pursuing Mahindra Boleros when params.lookBack != 0!
    let lb = params.lookBack ?? 0;
    if (params.lookBackWindow) {
      const [w0, w1] = params.lookBackWindow;
      if (u >= w0 && u <= w1) {
        const wu = (u - w0) / Math.max(0.01, w1 - w0);
        lb = (params.lookBackPeak ?? 1.0) * Math.sin(wu * Math.PI);
      }
    }
    rig.torsoPivot.rotation.y = lb * 0.38;
    rig.headPivot.rotation.y = lb * 0.98 + (params.headTurnY ?? 0);
    rig.headPivot.rotation.x = -lerp(0.18, 0.48, tuck) + (params.headPitchX ?? 0);
    if (Math.abs(lb) > 0.25 && !params.expression) expr = 'smirk';
    eyeGazeX = clamp(lb * 1.1, -1, 1);

    // Legs straddling fuel tank, boots planted on the low cruiser footpegs (y = 0.33m)
    rig.legL.hip.rotation.set(-1.30, 0.10, 0.22);
    rig.legL.knee.rotation.set(2.05, 0, 0);
    rig.legR.hip.rotation.set(-1.30, -0.10, -0.22);
    rig.legR.knee.rotation.set(2.05, 0, 0);
    seatKurta();

    // Arms reaching forward to wide chrome handlebars (y=1.07m, z=0.32m), zero finger-into-thigh clipping!
    rig.armL.sh.rotation.set(lerp(-0.82, -0.95, tuck), 0, 0.28);
    rig.armL.el.rotation.set(lerp(-0.62, -0.50, tuck), 0, 0);
    rig.armR.sh.rotation.set(lerp(-0.82, -0.95, tuck), 0, -0.28);
    rig.armR.el.rotation.set(lerp(-0.62, -0.50, tuck), 0, 0);
    if (rig.handCtrls.L) setHandCurl(rig.handCtrls.L, 0.92, 0.0);
    if (rig.handCtrls.R) setHandCurl(rig.handCtrls.R, 0.92, 0.0);

    // Optional mid-air bomb toss from right hand while left hand steers!
    if (params.throwBomb) {
      const dropU = params.dropFrac ?? 0.52;
      if (u < dropU * 0.6) {
        // Reach into open leather jacket pocket
        const k = ease('cubic_in_out', u / Math.max(0.01, dropU * 0.6));
        rig.armR.sh.rotation.set(lerp(-1.02, -0.35, k), lerp(0.16, 0.55, k), lerp(-0.16, 0.28, k));
        rig.armR.el.rotation.set(lerp(-0.42, -1.45, k), 0, 0);
      } else if (u < dropU + 0.18) {
        // Toss bomb straight down over the police blockade!
        const k = ease('cubic_out', (u - dropU * 0.6) / Math.max(0.01, dropU + 0.18 - dropU * 0.6));
        rig.armR.sh.rotation.set(lerp(-0.35, 0.42, k), lerp(0.55, -0.15, k), lerp(0.28, -0.58, k));
        rig.armR.el.rotation.set(lerp(-1.45, -0.12, k), 0, 0);
        if (rig.handCtrls.R && u >= dropU) setHandCurl(rig.handCtrls.R, 0.08, 0.45); // Open fingers releasing bomb!
      } else {
        // Snap hand back onto throttle!
        const k = ease('cubic_in_out', (u - (dropU + 0.18)) / Math.max(0.01, 1 - (dropU + 0.18)));
        rig.armR.sh.rotation.set(lerp(0.42, -0.45, k), -0.15 * (1 - k), lerp(-0.58, -0.30, k));
        rig.armR.el.rotation.set(lerp(-0.12, -1.25, k), 0, 0);
      }
    }
  } else if (motion === 'bike_low_slide') {
    // Extreme low-profile sideways drift under the moving freight semi-truck!
    rig.pelvis.position.set(0.0, 0.0, -0.05);
    seatKurta();
    rig.torsoPivot.rotation.set(0.82, -0.22, -0.28);
    rig.headPivot.rotation.set(-0.55, 0.28, 0.35);
    rig.legL.hip.rotation.set(-1.18, 0.35, 0.42);
    rig.legL.knee.rotation.set(1.48, 0, 0);
    rig.legR.hip.rotation.set(-0.62, -0.35, -0.48); // Trailing boot skimming asphalt!
    rig.legR.knee.rotation.set(0.82, 0, 0);
    rig.armL.sh.rotation.set(-1.35, -0.22, 0.25);
    rig.armL.el.rotation.set(-0.65, 0, 0);
    rig.armR.sh.rotation.set(-1.25, 0.25, -0.25);
    rig.armR.el.rotation.set(-0.72, 0, 0);
    if (rig.handCtrls.L) setHandCurl(rig.handCtrls.L, 0.95);
    if (rig.handCtrls.R) setHandCurl(rig.handCtrls.R, 0.95);
    expr = params.expression || 'grit';
  } else if (motion === 'npc_dodge') {
    // Startled pedestrian leaping/leaning back with hands raised in shock as Bullet streaks past!
    const react = Math.sin(clamp(u * 1.35, 0, 1) * Math.PI);
    rig.pelvis.position.y = 0.90 + react * 0.14;
    rig.torsoPivot.rotation.x = -0.32 * react;
    rig.torsoPivot.rotation.y = (params.twistDir ?? 1) * 0.42 * react;
    rig.headPivot.rotation.y = -(params.twistDir ?? 1) * 0.35 * react;
    rig.armL.sh.rotation.set(-2.15 * react, 0, 0.48);
    rig.armR.sh.rotation.set(-2.15 * react, 0, -0.48);
    rig.armL.el.rotation.x = -0.35;
    rig.armR.el.rotation.x = -0.35;
    rig.legL.hip.rotation.x = -0.38 * react; rig.legL.knee.rotation.x = 0.55 * react;
    rig.legR.hip.rotation.x = 0.28 * react; rig.legR.knee.rotation.x = 0.35 * react;
    if (rig.handCtrls.L) setHandCurl(rig.handCtrls.L, 0.05, 0.65);
    if (rig.handCtrls.R) setHandCurl(rig.handCtrls.R, 0.05, 0.65);
    expr = 'gasp';
  } else if (motion === 'police_alert') {
    // Armed blockade officer signaling / looking up in panic as bike flies over!
    const lookUp = clamp((u - (params.jumpFrac ?? 0.35)) * 3.2, 0, 1);
    rig.pelvis.position.y = 0.88 - lookUp * 0.16;
    rig.torsoPivot.rotation.x = lerp(0.12, -0.38, lookUp);
    rig.headPivot.rotation.x = lerp(0, -0.68, lookUp);
    rig.armR.sh.rotation.set(lerp(-1.35, -2.35, lookUp), 0, -0.25);
    rig.armR.el.rotation.x = -0.35;
    rig.armL.sh.rotation.set(lerp(-0.55, -2.15, lookUp), 0, 0.32);
    rig.legL.hip.rotation.x = -0.25 - lookUp * 0.3; rig.legL.knee.rotation.x = 0.35 + lookUp * 0.45;
    rig.legR.hip.rotation.x = 0.22; rig.legR.knee.rotation.x = 0.32;
    expr = lookUp > 0.2 ? 'gasp' : 'grit';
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
    const rel = params.releaseFrac ?? 0.65;
    const angle = u < rel ? lerp(0.5, -Math.PI * 1.95, ease('cubic_in', u / rel)) : lerp(-Math.PI * 1.95, -Math.PI * 2.45, ease('cubic_out', (u - rel) / (1 - rel)));
    rig.torsoPivot.rotation.x = lerp(0.1, 0.42, ease('sine_in_out', u));
    rig.armR.sh.rotation.x = angle;
    rig.armR.el.rotation.x = -0.08;
    rig.armL.sh.rotation.x = lerp(-1.2, 0.5, u);
    rig.legL.hip.rotation.x = -0.55;
    rig.legR.hip.rotation.x = 0.48;
  } else if (motion === 'bat_ready') {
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
    const cf = params.contactFrac ?? 0.42;
    let swingX;
    if (u < cf * 0.55) {
      swingX = lerp(-0.55, -2.05, ease('sine_in_out', u / (cf * 0.55)));
    } else if (u < cf) {
      swingX = lerp(-2.05, -0.18, ease('cubic_in', (u - cf * 0.55) / (cf * 0.45)));
    } else {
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
    expr = params.expression || 'smile';
  } else if (motion === 'dive_catch') {
    const tilt = ease('expo_out', clamp(u * 2.0, 0, 1));
    rig.pelvis.position.y = lerp(0.85, 0.28, tilt);
    rig.pelvis.rotation.x = lerp(0, Math.PI * 0.45, tilt);
    rig.armR.sh.rotation.set(-2.85, 0, -0.05);
    rig.armL.sh.rotation.set(-2.7, 0, 0.08);
    rig.armR.el.rotation.x = 0; rig.armL.el.rotation.x = 0;
    expr = params.expression || 'gasp';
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
    if (!rig.faceCtrl && rig.mouth) {
      rig.mouth.visible = true;
      rig.mouth.scale.set(1.0, 0.8 + Math.abs(Math.sin(t * 14)) * 2.2, 1.0);
    }
  } else if (motion === 'bvh_3d' && params.clip && Array.isArray(params.clip.frames) && params.clip.frames.length) {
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
    if (ap.headY != null || bp.headY != null) rig.headPivot.rotation.y = lerp(ap.headY ?? 0, bp.headY ?? 0, f);
    if (ap.headX != null || bp.headX != null) rig.headPivot.rotation.x = lerp(ap.headX ?? 0, bp.headX ?? 0, f);
    if (ap.armRX != null || bp.armRX != null) rig.armR.sh.rotation.x = lerp(ap.armRX ?? 0, bp.armRX ?? 0, f);
    if (ap.armLX != null || bp.armLX != null) rig.armL.sh.rotation.x = lerp(ap.armLX ?? 0, bp.armLX ?? 0, f);
    if (ap.legLX != null || bp.legLX != null) rig.legL.hip.rotation.x = lerp(ap.legLX ?? 0, bp.legLX ?? 0, f);
    if (ap.legRX != null || bp.legRX != null) rig.legR.hip.rotation.x = lerp(ap.legRX ?? 0, bp.legRX ?? 0, f);
  }

  if (rig.faceCtrl) {
    applyFacialExpression(rig, expr, eyeGazeX, t);
  } else if (motion !== 'speak_pulse' && rig.mouth) {
    rig.mouth.visible = !!params.speaking;
    if (params.speaking) rig.mouth.scale.set(1.0, 0.8 + Math.abs(Math.sin(t * 14)) * 2.2, 1.0);
  }
}
