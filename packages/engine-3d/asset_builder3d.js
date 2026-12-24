// stick-it v3.3 — General-purpose compound procedural 3D asset builder.
// Replaces flat boxes/cones with beveled, multi-part, articulated, auto-grounded assemblies!
// Includes parametric archetypes: wheeled_chassis, motorcycle_cruiser, utility_suv,
// freight_semi_truck, tactical_charge, framed_opening, tiered_canopy, shelving_rack, bottle_lathe, street_lamp.

import * as THREE from './vendor/three.module.js';
import { createOutlineMaterial, createToonMaterial } from './rig3d.js';
import { createRng } from './physics3d.js';
import { buildProceduralPbrMaps, createIndustryPbrMaterial, ensureUv2 } from './procedural_pbr.js';

function makeSurfaceMaps(spec = {}) {
  const kind = spec.kind || 'tile_grid';
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const rng = createRng(spec.seed ?? 17);

  if (kind === 'asphalt') {
    ctx.fillStyle = spec.colorA || '#1e2430'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) {
      const v = 22 + Math.floor(rng() * 34);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
      ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
    }
  } else if (kind === 'wood_planks') {
    ctx.fillStyle = spec.colorA || '#6d4c3d'; ctx.fillRect(0, 0, 256, 256);
    for (let p = 0; p < 4; p++) {
      const y = p * 64;
      ctx.fillStyle = p % 2 === 0 ? (spec.colorA || '#6d4c3d') : (spec.colorB || '#5c3f32');
      ctx.fillRect(0, y, 256, 62);
      ctx.strokeStyle = 'rgba(20,10,5,0.35)'; ctx.lineWidth = 2;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath(); ctx.moveTo(0, y + 6 + g * 9); ctx.bezierCurveTo(85, y + g * 9 + rng() * 6, 170, y + g * 9 - rng() * 6, 256, y + 6 + g * 9); ctx.stroke();
      }
      ctx.fillStyle = '#2a1810'; ctx.fillRect(0, y + 62, 256, 2);
    }
  } else if (kind === 'brushed_metal') {
    ctx.fillStyle = spec.colorA || '#64748b'; ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const alpha = 0.03 + rng() * 0.08;
      ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(0, y, 256, 1);
    }
  } else if (kind === 'tile_grid') {
    ctx.fillStyle = spec.colorA || '#1e293b'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = spec.colorB || '#263449'; ctx.fillRect(4, 4, 120, 120); ctx.fillRect(132, 132, 120, 120);
    ctx.fillStyle = spec.colorA || '#1f2d40'; ctx.fillRect(132, 4, 120, 120); ctx.fillRect(4, 132, 120, 124);
    ctx.strokeStyle = spec.grout || '#0f172a'; ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 124, 124); ctx.strokeRect(130, 2, 124, 124);
    ctx.strokeRect(2, 130, 124, 124); ctx.strokeRect(130, 130, 124, 124);
  } else {
    ctx.fillStyle = spec.colorA || '#334155'; ctx.fillRect(0, 0, 256, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  const [rx = 4, ry = 4] = spec.repeat || [4, 4];
  tex.repeat.set(rx, ry);
  return tex;
}

function makeTextPlateTexture(text = 'POLICE', bg = '#f4efe1', fg = '#1e3a8a', stripeColor = '#dc2626') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 128);
  if (stripeColor) {
    ctx.fillStyle = fg; ctx.fillRect(0, 88, 512, 18);
    ctx.fillStyle = stripeColor; ctx.fillRect(0, 108, 512, 14);
  }
  ctx.fillStyle = fg;
  ctx.font = '900 56px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 46);
  return new THREE.CanvasTexture(c);
}

export function makeMaterial3D(spec = {}, defaultColor = '#cbd5e1') {
  if (spec.toon) {
    return createToonMaterial(spec.color || defaultColor, spec.emissive || null);
  }
  return createIndustryPbrMaterial(
    {
      ...spec,
      color: spec.color || defaultColor,
      noProceduralMaps: spec.noProceduralMaps ?? ((spec.metalness ?? 0) > 0.75 && !spec.surface),
    },
    defaultColor,
  );
}

function addOutlined(parent, geo, mat, outlineMat, cast = true) {
  ensureUv2(geo);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  if (outlineMat) m.add(new THREE.Mesh(geo, outlineMat));
  parent.add(m);
  return m;
}

function makeRoundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const hw = w * 0.5, hh = h * 0.5;
  const cr = Math.min(r, hw * 0.45, hh * 0.45);
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh); s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr); s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh); s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr); s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

export function buildBeveledBox(spec = {}, outlineMat = null) {
  const [w = 1, h = 1, d = 1] = spec.size || [1, 1, 1];
  const bev = Math.min(spec.bevel ?? 0.06, Math.min(w, h, d) * 0.22);
  const shape = makeRoundedRectShape(Math.max(0.05, w - bev * 2), Math.max(0.05, h - bev * 2), bev * 1.4);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.02, d - bev * 2), bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3 });
  geo.center();
  const mat = makeMaterial3D(spec, '#64748b');
  return addOutlined(new THREE.Group(), geo, mat, outlineMat).parent;
}

/**
 * Multi-part contoured sedan / coupe silhouette. Wheels sit strictly at local y = 0, facing +X.
 */
export function buildWheeledChassis(spec = {}) {
  const grp = new THREE.Group();
  const L = spec.length ?? 4.2;
  const W = spec.width ?? 1.85;
  const wheelR = spec.wheelRadius ?? 0.34;
  const bodyColor = spec.color || '#2563eb';
  const outlineMat = spec.outline === false ? null : createOutlineMaterial('#070a12', 0.02);

  const bodyMat = makeMaterial3D({ color: bodyColor, pbr: true, roughness: 0.28, metalness: 0.55 });
  const trimMat = makeMaterial3D({ color: spec.trimColor || '#0f172a', pbr: true, roughness: 0.65, metalness: 0.25 });
  const glassMat = makeMaterial3D({ glass: true, color: '#7dd3fc', opacity: 0.55 });
  const rimMat = makeMaterial3D({ color: '#cbd5e1', pbr: true, roughness: 0.22, metalness: 0.85 });
  const headMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });

  const hl = L * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hl + 0.12, wheelR * 0.72);
  shape.lineTo(hl - 0.12, wheelR * 0.72);
  shape.quadraticCurveTo(hl, wheelR * 0.8, hl, wheelR * 1.15);
  shape.lineTo(hl - 0.08, wheelR * 1.65);
  shape.lineTo(hl * 0.48, wheelR * 1.92);
  shape.lineTo(hl * 0.22, wheelR * 3.10);
  shape.lineTo(-hl * 0.46, wheelR * 3.15);
  shape.lineTo(-hl * 0.72, wheelR * 2.05);
  shape.lineTo(-hl + 0.04, wheelR * 1.95);
  shape.lineTo(-hl, wheelR * 1.0);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: W - 0.18, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.06, bevelSegments: 3 });
  bodyGeo.translate(0, 0, -(W - 0.18) * 0.5);
  addOutlined(grp, bodyGeo, bodyMat, outlineMat);

  const glassW = W - 0.06;
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-hl * 0.44, wheelR * 2.08);
  cabinShape.lineTo(hl * 0.40, wheelR * 2.02);
  cabinShape.lineTo(hl * 0.19, wheelR * 2.95);
  cabinShape.lineTo(-hl * 0.40, wheelR * 2.98);
  cabinShape.closePath();
  const glassGeo = new THREE.ExtrudeGeometry(cabinShape, { depth: glassW, bevelEnabled: false });
  glassGeo.translate(0, 0, -glassW * 0.5);
  grp.add(new THREE.Mesh(glassGeo, glassMat));

  for (const sx of [-1, 1]) {
    const bmp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.20, W * 0.96), trimMat);
    bmp.position.set(sx * (hl + 0.02), wheelR * 0.88, 0);
    bmp.castShadow = true;
    grp.add(bmp);
  }
  for (const sz of [-0.58, 0.58]) {
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 0.34), headMat);
    hd.position.set(hl + 0.04, wheelR * 1.48, sz);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.38), tailMat);
    tl.position.set(-hl - 0.02, wheelR * 1.56, sz);
    grp.add(hd, tl);
  }

  const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.24, 22);
  tireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wheelR * 0.58, wheelR * 0.58, 0.26, 12);
  rimGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(wheelR * 0.22, wheelR * 0.22, 0.28, 8);
  hubGeo.rotateX(Math.PI / 2);

  const wheels = [];
  for (const wx of [-hl * 0.62, hl * 0.60]) {
    for (const wz of [-(W * 0.5 - 0.06), W * 0.5 - 0.06]) {
      const wg = new THREE.Group();
      wg.position.set(wx, wheelR, wz);
      addOutlined(wg, tireGeo, trimMat, outlineMat);
      wg.add(new THREE.Mesh(rimGeo, rimMat));
      wg.add(new THREE.Mesh(hubGeo, trimMat));
      grp.add(wg);
      wheels.push(wg);
    }
  }
  grp.userData.wheels = wheels;
  grp.userData.wheelRadius = wheelR;
  return grp;
}

/**
 * Vintage Classic Cruiser Motorcycle (Royal Enfield Classic 350 / Bullet heritage archetype!).
 * Local +Z = forward direction (matches actor rig +Z forward seamlessly!). Grounded at y = 0.
 */
export function buildMotorcycleCruiser(spec = {}) {
  const grp = new THREE.Group();
  const tankColor = spec.color || '#7f1d1d'; // Royal Maroon / Chrome Classic 350!
  const chromeMat = makeMaterial3D({ color: '#eef2f7', pbr: true, roughness: 0.09, metalness: 0.96, clearcoat: 0.6, noProceduralMaps: true });
  const darkMetal = makeMaterial3D({ color: '#18181b', pbr: true, roughness: 0.38, metalness: 0.72, surface: 'brushed_metal' });
  const tireMat = makeMaterial3D({ color: '#111827', pbr: true, roughness: 0.86, metalness: 0.06, surface: 'asphalt' });
  const tankMat = makeMaterial3D({ color: tankColor, pbr: true, roughness: 0.14, metalness: 0.62, clearcoat: 0.96, clearcoatRoughness: 0.05, noProceduralMaps: true });
  const goldMat = makeMaterial3D({ color: '#f59e0b', pbr: true, roughness: 0.20, metalness: 0.90, noProceduralMaps: true });
  const leatherMat = makeMaterial3D({ color: spec.seatColor || '#4a2812', pbr: true, roughness: 0.46, metalness: 0.08, surface: 'leather' });
  const outlineMat = spec.outline === false ? null : createOutlineMaterial('#050810', 0.014);

  const rWheel = 0.34;
  const makeWireWheel = (zPos) => {
    const wg = new THREE.Group();
    wg.position.set(0, rWheel, zPos);
    // Tire torus
    const tire = new THREE.Mesh(new THREE.TorusGeometry(rWheel - 0.055, 0.058, 12, 28), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    // Chrome rim
    const rim = new THREE.Mesh(new THREE.TorusGeometry(rWheel - 0.082, 0.020, 8, 24), chromeMat);
    rim.rotation.y = Math.PI / 2;
    // Brake drum & hub
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.11, 14), chromeMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(tire, rim, hub);
    // 16 gleaming wire spokes!
    const spokeGeo = new THREE.CylinderGeometry(0.004, 0.004, (rWheel - 0.08) * 1.92, 5);
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.Mesh(spokeGeo, chromeMat);
      sp.rotation.x = (i / 8) * Math.PI;
      wg.add(sp);
    }
    grp.add(wg);
    return wg;
  };

  const frontWheel = makeWireWheel(0.76);
  const rearWheel = makeWireWheel(-0.74);

  // Perforated Front Disc Brake Rotor + Gold ByBre Caliper & Rear Drive Sprocket!
  const frontDisc = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.165, 22), chromeMat);
  frontDisc.rotation.y = Math.PI / 2;
  frontDisc.position.set(0.062, rWheel, 0.76);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.075, 0.065), goldMat);
  caliper.position.set(0.065, rWheel + 0.11, 0.65);
  const rearSprocket = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.135, 20), darkMetal);
  rearSprocket.rotation.y = Math.PI / 2;
  rearSprocket.position.set(0.068, rWheel, -0.74);
  const driveChain = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.065, 0.74), darkMetal);
  driveChain.position.set(0.070, 0.37, -0.36);
  grp.add(frontDisc, caliper, rearSprocket, driveChain);

  // Deeply valanced Classic 350 front & rear curved mudguards
  const fFender = new THREE.Mesh(new THREE.TorusGeometry(rWheel + 0.022, 0.058, 8, 18, Math.PI * 0.85), tankMat);
  fFender.rotation.y = Math.PI / 2;
  fFender.rotation.z = Math.PI * 0.12;
  fFender.position.set(0, rWheel, 0.76);
  const rFender = new THREE.Mesh(new THREE.TorusGeometry(rWheel + 0.025, 0.066, 8, 18, Math.PI * 0.92), tankMat);
  rFender.rotation.y = Math.PI / 2;
  rFender.rotation.z = Math.PI * 0.05;
  rFender.position.set(0, rWheel, -0.74);
  grp.add(fFender, rFender);

  // Telescopic front forks (angled at classic 26° rake up to casquette nacelle)
  for (const sx of [-0.095, 0.095]) {
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.84, 10), chromeMat);
    fork.position.set(sx, 0.65, 0.59);
    fork.rotation.x = 0.42;
    const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.20, 10), tireMat);
    gaiter.position.set(sx, 0.56, 0.63);
    gaiter.rotation.x = 0.42;
    grp.add(fork, gaiter);
  }

  // Twin-downtube cradle frame & swingarm
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.96, 0.42),
    new THREE.Vector3(0, 0.68, 0.02),
    new THREE.Vector3(0, 0.58, -0.45),
    new THREE.Vector3(0, 0.36, -0.74),
  ]);
  grp.add(new THREE.Mesh(new THREE.TubeGeometry(spineCurve, 16, 0.028, 8, false), darkMetal));

  // Heavy chrome front crash-guard / leg guard (iconic Indian Bullet feature!)
  const guardLoop = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 8, 18), chromeMat);
  guardLoop.scale.set(1.32, 1.0, 0.6);
  guardLoop.position.set(0, 0.48, 0.34);
  grp.add(guardLoop);

  // 349cc J-Series Finned Single-Cylinder Engine + Polished Chrome Oval Crankcase!
  const crankcase = addOutlined(grp, new THREE.CylinderGeometry(0.145, 0.145, 0.24, 16), chromeMat, outlineMat);
  crankcase.rotation.z = Math.PI / 2;
  crankcase.position.set(0, 0.40, 0.02);
  const cylBlock = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.090, 0.24, 14), darkMetal);
  cylBlock.position.set(0, 0.57, 0.06);
  grp.add(cylBlock);
  for (let f = 0; f < 6; f++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.010, 0.21), chromeMat);
    fin.position.set(0, 0.48 + f * 0.034, 0.06);
    grp.add(fin);
  }
  // Rider footpegs
  for (const sx of [-0.23, 0.23]) {
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 8), tireMat);
    peg.rotation.z = Math.PI / 2;
    peg.position.set(sx, 0.33, 0.02);
    grp.add(peg);
  }

  // Long gleaming Chrome Peashooter Exhaust Pipe & Silencer ("dug-dug" right side!)
  const headerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 0.58, 0.16),
    new THREE.Vector3(-0.16, 0.42, 0.28),
    new THREE.Vector3(-0.17, 0.25, 0.08),
    new THREE.Vector3(-0.17, 0.25, -0.35),
  ]);
  grp.add(new THREE.Mesh(new THREE.TubeGeometry(headerCurve, 18, 0.024, 8, false), chromeMat));
  const silencer = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.72, 14), chromeMat);
  silencer.rotation.x = Math.PI / 2 - 0.05;
  silencer.position.set(-0.175, 0.27, -0.68);
  grp.add(silencer);

  // Twin rear chrome shock springs
  for (const sx of [-0.125, 0.125]) {
    const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.36, 10), chromeMat);
    shock.position.set(sx, 0.52, -0.62);
    shock.rotation.x = -0.26;
    grp.add(shock);
  }

  // Curvaceous Teardrop Fuel Tank with Chrome Side Panels, Gold Pinstripes & Knee Pads!
  const tankGrp = new THREE.Group();
  tankGrp.position.set(0, 0.82, 0.16);
  const tankHull = addOutlined(tankGrp, new THREE.SphereGeometry(0.185, 18, 14), tankMat, outlineMat);
  tankHull.scale.set(0.92, 0.74, 1.55);
  // Chrome tank side cheeks & gold badge stripe
  const tankChrome = new THREE.Mesh(new THREE.SphereGeometry(0.187, 16, 12), chromeMat);
  tankChrome.scale.set(0.94, 0.48, 1.15);
  tankChrome.position.set(0, -0.01, -0.03);
  const goldStripe = new THREE.Mesh(new THREE.BoxGeometry(0.352, 0.022, 0.28), goldMat);
  goldStripe.position.set(0, 0.02, 0.04);
  const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 12), chromeMat);
  fuelCap.position.set(0, 0.138, 0.08);
  tankGrp.add(tankChrome, goldStripe, fuelCap);
  for (const sx of [-0.168, 0.168]) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.085, 0.16), tireMat);
    pad.position.set(sx, -0.015, -0.06);
    tankGrp.add(pad);
  }
  grp.add(tankGrp);

  // Contoured Beveled Leather Split Saddle Seat with Stitched Pleats & Pillion Grab-Rail!
  const makeContouredSaddle = (w, h, d, y, z) => {
    const sh = makeRoundedRectShape(w, h, 0.032);
    const sGeo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: 0.024, bevelSize: 0.022, bevelSegments: 3 });
    sGeo.center();
    const sMesh = addOutlined(grp, sGeo, leatherMat, outlineMat);
    sMesh.position.set(0, y, z);
    return sMesh;
  };
  makeContouredSaddle(0.26, 0.075, 0.34, 0.74, -0.22);
  makeContouredSaddle(0.23, 0.068, 0.26, 0.76, -0.55);
  const grabLoop = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 8, 16, Math.PI), chromeMat);
  grabLoop.rotation.x = Math.PI * 0.5;
  grabLoop.rotation.z = Math.PI;
  grabLoop.position.set(0, 0.79, -0.68);
  grp.add(grabLoop);

  // Signature Royal Enfield Casquette Headlamp Nacelle + Speedometer Dial + Chrome Visor + Parabolic HDR Headlamp!
  const nacelle = addOutlined(grp, new THREE.CylinderGeometry(0.105, 0.115, 0.22, 16), tankMat, outlineMat);
  nacelle.position.set(0, 0.98, 0.46);
  nacelle.rotation.x = 0.32;
  const speedoDial = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.025, 14), chromeMat);
  speedoDial.position.set(0, 1.09, 0.45);
  speedoDial.rotation.x = -0.35;
  const lampBezel = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.016, 10, 22), chromeMat);
  lampBezel.position.set(0, 1.00, 0.56);
  // True HDR Tungsten Reflector & Glass Lens (blooms cleanly via HDR post-process — ZERO ugly sphere beach-ball!)
  const headReflector = new THREE.Mesh(
    new THREE.SphereGeometry(0.092, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6cc').multiplyScalar(3.6) }),
  );
  headReflector.scale.set(1, 1, 0.32);
  headReflector.position.set(0, 1.00, 0.558);
  const headGlass = new THREE.Mesh(new THREE.SphereGeometry(0.098, 16, 12), makeMaterial3D({ glass: true, color: '#ffffff', opacity: 0.32 }));
  headGlass.scale.set(1, 1, 0.44);
  headGlass.position.set(0, 1.00, 0.566);
  grp.add(speedoDial, lampBezel, headReflector, headGlass);
  // Twin "Tiger-Eye" Amber Pilot Lamps flanking top of nacelle
  for (const sx of [-0.072, 0.072]) {
    const pilot = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 8, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#fbbf24').multiplyScalar(2.6) }),
    );
    pilot.position.set(sx, 1.085, 0.52);
    grp.add(pilot);
  }

  // Wide Swept Chrome Handlebars + Grips + Levers + Round Chrome Mirrors!
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.38, 1.07, 0.30),
    new THREE.Vector3(0.22, 1.08, 0.40),
    new THREE.Vector3(0.0, 1.04, 0.42),
    new THREE.Vector3(-0.22, 1.08, 0.40),
    new THREE.Vector3(-0.38, 1.07, 0.30),
  ]);
  grp.add(new THREE.Mesh(new THREE.TubeGeometry(barCurve, 16, 0.015, 8, false), chromeMat));
  for (const sx of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.13, 10), leatherMat);
    grip.rotation.z = Math.PI / 2;
    grip.rotation.y = -sx * 0.35;
    grip.position.set(sx * 0.34, 1.07, 0.32);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6), chromeMat);
    stalk.position.set(sx * 0.33, 1.16, 0.34);
    stalk.rotation.z = -sx * 0.25;
    const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.014, 14), chromeMat);
    mirror.rotation.x = Math.PI / 2;
    mirror.position.set(sx * 0.37, 1.24, 0.34);
    grp.add(grip, stalk, mirror);
  }

  // Rear red tail-lamp & white number plate
  const tailLamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.055, 0.04), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
  tailLamp.position.set(0, 0.62, -1.08);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.015), makeMaterial3D({ color: '#f8fafc' }));
  plate.position.set(0, 0.52, -1.10);
  grp.add(tailLamp, plate);

  grp.userData.wheels = [frontWheel, rearWheel];
  grp.userData.wheelRadius = rWheel;
  grp.userData.wheelSpinAxis = 'x';
  return grp;
}

/**
 * Rugged Boxy Utility Police/Patrol SUV (Indian Police Cream Mahindra Bolero archetype!).
 * Local +Z = forward direction! Wheels flush at y = 0.
 */
export function buildUtilitySuv(spec = {}) {
  const grp = new THREE.Group();
  const L = spec.length ?? 4.35;
  const W = spec.width ?? 1.82;
  const wheelR = spec.wheelRadius ?? 0.37;
  const bodyColor = spec.color || '#f4efe1'; // Authentic Cream / Diamond Off-White Indian Police Bolero!
  const isPolice = spec.police !== false;
  const outlineMat = spec.outline === false ? null : createOutlineMaterial('#070a12', 0.02);

  const bodyMat = makeMaterial3D({ color: bodyColor, pbr: true, roughness: 0.34, metalness: 0.18 });
  const darkTrim = makeMaterial3D({ color: '#111827', pbr: true, roughness: 0.62, metalness: 0.35 });
  const steelMat = makeMaterial3D({ color: '#090d16', pbr: true, roughness: 0.38, metalness: 0.72 });
  const glassMat = makeMaterial3D({ glass: true, color: '#1e293b', opacity: 0.68 });
  const rimMat = makeMaterial3D({ color: '#d1d5db', pbr: true, roughness: 0.30, metalness: 0.75 });

  const hl = L * 0.5;
  // Boxy upright ladder-frame Mahindra Bolero side silhouette (drawn in Z-Y plane, extruded along X!)
  // Wait: ExtrudeGeometry extrudes along +Z, so let's draw in X-Y plane (+X front) and rotate grp -90° Y so local +Z is forward!
  const inner = new THREE.Group();
  inner.rotation.y = -Math.PI / 2; // Now inner +X points along grp +Z (forward)!
  grp.add(inner);

  const shape = new THREE.Shape();
  shape.moveTo(-hl + 0.08, wheelR * 0.80);
  shape.lineTo(hl - 0.08, wheelR * 0.80);
  shape.lineTo(hl, wheelR * 1.15);
  shape.lineTo(hl - 0.04, wheelR * 2.55); // Flat vertical Bolero grille!
  shape.lineTo(hl * 0.38, wheelR * 2.74); // Flat stepped Mahindra bonnet
  shape.lineTo(hl * 0.22, wheelR * 4.78); // Upright flat Bolero windshield!
  shape.lineTo(-hl + 0.12, wheelR * 4.82); // Long flat boxy 5-door utility roof!
  shape.lineTo(-hl + 0.02, wheelR * 2.65); // Vertical rear tailgate!
  shape.lineTo(-hl, wheelR * 1.0);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: W - 0.14, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 });
  bodyGeo.translate(0, 0, -(W - 0.14) * 0.5);
  addOutlined(inner, bodyGeo, bodyMat, outlineMat);

  // Dark boxy side/front/rear tinted cabin windows with distinct Bolero B/C/D pillars
  const glassW = W - 0.03;
  for (const [x0, x1] of [[-hl + 0.20, -0.45], [-0.30, 0.35], [0.50, hl * 0.30]]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, wheelR * 1.72, glassW), glassMat);
    win.position.set((x0 + x1) * 0.5, wheelR * 3.74, 0);
    inner.add(win);
  }
  // Upright front windshield & rear tailgate window
  const fWin = new THREE.Mesh(new THREE.BoxGeometry(0.08, wheelR * 1.85, W - 0.24), glassMat);
  fWin.position.set(hl * 0.30, wheelR * 3.76, 0);
  fWin.rotation.z = 0.22;
  inner.add(fWin);

  // Signature Mahindra 7-Slot Vertical Front Grille + Rectangular Headlamps + Amber Turn Signals!
  const grillePlate = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.40, W * 0.56), darkTrim);
  grillePlate.position.set(hl + 0.01, wheelR * 1.98, 0);
  inner.add(grillePlate);
  for (let s = -3; s <= 3; s++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.32, 0.045), bodyMat);
    slot.position.set(hl + 0.015, wheelR * 1.98, s * 0.13);
    inner.add(slot);
  }
  for (const sz of [-1, 1]) {
    const hLamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.28), new THREE.MeshBasicMaterial({ color: '#fef9c3' }));
    hLamp.position.set(hl + 0.02, wheelR * 2.02, sz * (W * 0.37));
    const amb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.09), new THREE.MeshBasicMaterial({ color: '#f59e0b' }));
    amb.position.set(hl + 0.02, wheelR * 2.02, sz * (W * 0.47));
    const tLamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.16), new THREE.MeshBasicMaterial({ color: '#dc2626' }));
    tLamp.position.set(-hl - 0.01, wheelR * 2.25, sz * (W * 0.43));
    inner.add(hLamp, amb, tLamp);
  }

  // Heavy-Duty Black Tubular Steel Front Bull-Bar / Police Nudge Guard!
  const bullBar = new THREE.Group();
  bullBar.position.set(hl + 0.14, wheelR * 1.45, 0);
  for (const by of [-0.14, 0.18, 0.46]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, W * 0.86, 10), steelMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.y = by;
    bullBar.add(bar);
  }
  for (const bz of [-0.42, 0.42]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.07), steelMat);
    post.position.set(-0.03, 0.16, bz);
    bullBar.add(post);
  }
  inner.add(bullBar);

  // Rear tailgate-mounted Bolero Spare Tire Cover & Black Side Step-Boards
  const spare = addOutlined(inner, new THREE.CylinderGeometry(wheelR * 0.92, wheelR * 0.92, 0.24, 18), darkTrim, outlineMat);
  spare.rotation.z = Math.PI / 2;
  spare.position.set(-hl - 0.10, wheelR * 2.25, 0.18);
  for (const sz of [-1, 1]) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(L * 0.56, 0.07, 0.16), darkTrim);
    step.position.set(-0.08, wheelR * 0.76, sz * (W * 0.5 + 0.02));
    inner.add(step);
  }

  // Indian Police Livery Stripes, Stenciled "POLICE" Plates, VHF Antenna & Strobe Roof Beacon Bar!
  let strobeLights = null;
  if (isPolice) {
    const pTex = makeTextPlateTexture(spec.label || 'POLICE', bodyColor, '#1e3a8a', '#dc2626');
    const decalMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.4 });
    // Side door POLICE + Navy/Red beltline panels
    for (const sz of [-1, 1]) {
      const sideSign = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.68, 0.54), decalMat);
      sideSign.position.set(-0.12, wheelR * 2.12, sz * (W * 0.5 - 0.01));
      if (sz < 0) sideSign.rotation.y = Math.PI;
      inner.add(sideSign);
    }
    // Bonnet POLICE stencil
    const hoodSign = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.74, 0.42), decalMat);
    hoodSign.rotation.x = -Math.PI / 2;
    hoodSign.rotation.z = -Math.PI / 2;
    hoodSign.position.set(hl * 0.68, wheelR * 2.71, 0);
    inner.add(hoodSign);

    // Roof-mounted Red & Blue HDR LED Police Beacon Lightbar (blooms via HDR post-process — ZERO fake sphere balls!)
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, W * 0.72), darkTrim);
    barBase.position.set(0.15, wheelR * 4.92, 0);
    const redOnMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1e38').multiplyScalar(4.2) });
    const blueOnMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#2589ff').multiplyScalar(4.2) });
    const dimLensMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.2, metalness: 0.3 });
    const redLens = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, W * 0.30), redOnMat);
    redLens.position.set(0.15, wheelR * 5.01, -W * 0.18);
    const blueLens = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, W * 0.30), blueOnMat);
    blueLens.position.set(0.15, wheelR * 5.01, W * 0.18);
    const hooter = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.14), steelMat);
    hooter.position.set(0.18, wheelR * 5.00, 0);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014, 0.85, 6), steelMat);
    antenna.position.set(-hl * 0.65, wheelR * 5.20, -W * 0.38);
    antenna.rotation.z = 0.18;
    inner.add(barBase, redLens, blueLens, hooter, antenna);

    // Compact inner LED emitter cores toggled by strobe cadence
    const coreGeo = new THREE.BoxGeometry(0.18, 0.07, W * 0.22);
    const redHalo = new THREE.Mesh(coreGeo, redOnMat);
    redHalo.position.copy(redLens.position);
    const blueHalo = new THREE.Mesh(coreGeo, blueOnMat);
    blueHalo.position.copy(blueLens.position);
    redLens.material = dimLensMat;
    blueLens.material = dimLensMat;
    inner.add(redHalo, blueHalo);
    strobeLights = { redLens, blueLens, redHalo, blueHalo };
  }

  // 4 rugged utility wheels touching y = 0 (mounted on outer grp so rotation around local X spins forward along +Z!)
  const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.26, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wheelR * 0.58, wheelR * 0.58, 0.28, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const wz of [-hl * 0.62, hl * 0.62]) {
    for (const wx of [-(W * 0.5 - 0.06), W * 0.5 - 0.06]) {
      const wg = new THREE.Group();
      wg.position.set(wx, wheelR, wz);
      addOutlined(wg, tireGeo, darkTrim, outlineMat);
      wg.add(new THREE.Mesh(rimGeo, rimMat));
      grp.add(wg);
      wheels.push(wg);
    }
  }
  grp.userData.wheels = wheels;
  grp.userData.wheelRadius = wheelR;
  grp.userData.wheelSpinAxis = 'x';
  if (strobeLights) grp.userData.strobeLights = strobeLights;
  return grp;
}

/**
 * Heavy Highway Freight Semi-Truck + High-Clearance Container Trailer (local +Z = forward!).
 * Engineered with a REAL unobstructed 1.52m high x 7.4m long under-trailer tunnel between
 * tractor rear wheels and trailer rear bogie wheels for authentic low-side motorcycle under-drifts!
 */
export function buildFreightSemiTruck(spec = {}) {
  const grp = new THREE.Group();
  const cabColor = spec.cabColor || '#ea580c'; // Vibrant Indian Highway Goods Truck Saffron!
  const accentGreen = makeMaterial3D({ color: '#15803d', pbr: true, roughness: 0.4 });
  const cabMat = makeMaterial3D({ color: cabColor, pbr: true, roughness: 0.35, metalness: 0.25 });
  const contMat = makeMaterial3D({ color: spec.trailerColor || '#1e3a8a', pbr: true, roughness: 0.48, metalness: 0.35 });
  const steelMat = makeMaterial3D({ color: '#1e293b', pbr: true, roughness: 0.55, metalness: 0.65 });
  const tireMat = makeMaterial3D({ color: '#0f172a', pbr: true, roughness: 0.88 });
  const rimMat = makeMaterial3D({ color: '#fbbf24', pbr: true, roughness: 0.3, metalness: 0.6 }); // Decorated yellow truck rims!
  const glassMat = makeMaterial3D({ glass: true, color: '#38bdf8', opacity: 0.58 });
  const outlineMat = spec.outline === false ? null : createOutlineMaterial('#070a12', 0.024);

  const W = spec.width ?? 2.55;
  const wheelR = 0.52;

  // 1. Ornate Indian Tractor Cab (Z = +3.2 to +6.6)
  const cabChassis = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.36, 4.4), steelMat);
  cabChassis.position.set(0, wheelR * 1.35, 4.4);
  const cabBox = addOutlined(grp, new THREE.BoxGeometry(W, 2.35, 2.65), cabMat, outlineMat);
  cabBox.position.set(0, 2.05, 5.25);
  // Green & Gold Indian Goods Carrier Crown / Brow above windshield!
  const crown = addOutlined(grp, new THREE.BoxGeometry(W + 0.12, 0.58, 1.4), accentGreen, outlineMat);
  crown.position.set(0, 3.45, 5.65);
  const goldBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.16, 0.14, 2.72), rimMat);
  goldBand.position.set(0, 1.32, 5.25);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(W - 0.22, 0.92, 0.08), glassMat);
  windshield.position.set(0, 2.42, 6.59);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.68, 0.08), steelMat);
  grille.position.set(0, 1.38, 6.60);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(W + 0.08, 0.34, 0.26), steelMat);
  bumper.position.set(0, 0.72, 6.68);
  grp.add(cabChassis, goldBand, windshield, grille, bumper);
  for (const sx of [-0.95, 0.95]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.08), new THREE.MeshBasicMaterial({ color: '#fef08a' }));
    hl.position.set(sx, 1.02, 6.62);
    grp.add(hl);
  }

  // 2. High-Clearance 12.6m Flatbed Container Trailer (Z = -7.6 to +4.2)
  // Bottom of trailer beam sits strictly at Y = 1.54m! (Clear tunnel from Z = -4.2 to Z = +2.6 -> 6.8m wide x 1.54m tall!)
  const deckBeam = addOutlined(grp, new THREE.BoxGeometry(W, 0.24, 11.8), steelMat, outlineMat);
  deckBeam.position.set(0, 1.66, -1.7);
  const container = addOutlined(grp, new THREE.BoxGeometry(W - 0.06, 2.38, 11.5), contMat, outlineMat);
  container.position.set(0, 2.97, -1.75);
  // Ribbed container corrugations & reflective yellow hazard tape along deck bottom!
  const hazardStrip = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.09, 11.82), rimMat);
  hazardStrip.position.set(0, 1.58, -1.7);
  grp.add(hazardStrip);
  for (let rz = -7.0; rz <= 3.5; rz += 1.05) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, 2.30, 0.10), steelMat);
    rib.position.set(0, 2.97, rz);
    grp.add(rib);
  }

  // Rear bogie subframe & mudflap at back of trailer (Z = -5.2 to -7.1, leaving Z = -4.3 to +2.5 100% OPEN!)
  const bogieFrame = new THREE.Mesh(new THREE.BoxGeometry(W * 0.82, 0.72, 2.5), steelMat);
  bogieFrame.position.set(0, 1.18, -5.9);
  grp.add(bogieFrame);

  // Heavy dual truck wheels at Z = +5.7 (steer), Z = +3.1 (tractor drive), Z = -5.1 & -6.5 (trailer tandem)
  const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.34, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wheelR * 0.56, wheelR * 0.56, 0.36, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const wz of [5.7, 3.1, -5.1, -6.5]) {
    for (const wx of [-(W * 0.5 - 0.12), W * 0.5 - 0.12]) {
      const wg = new THREE.Group();
      wg.position.set(wx, wheelR, wz);
      addOutlined(wg, tireGeo, tireMat, outlineMat);
      wg.add(new THREE.Mesh(rimGeo, rimMat));
      grp.add(wg);
      wheels.push(wg);
    }
  }
  grp.userData.wheels = wheels;
  grp.userData.wheelRadius = wheelR;
  grp.userData.wheelSpinAxis = 'x';
  return grp;
}

/**
 * Granular Multi-Block Tactical C4 Demolition Charge with Brushed-Metal Timer,
 * Glowing 7-Segment LED Countdown Readout, Nylon Straps, Detonator Caps & Twisted Copper Wiring!
 */
export function buildTacticalCharge(spec = {}) {
  const grp = new THREE.Group();
  const s = spec.scale ?? 1.0;
  const c4Mat = makeMaterial3D({ color: '#4b5548', pbr: true, roughness: 0.72, metalness: 0.08, surface: 'concrete' });
  const plateMat = makeMaterial3D({ color: '#475569', pbr: true, roughness: 0.28, metalness: 0.82, surface: 'brushed_metal' });
  const strapMat = makeMaterial3D({ color: '#111827', pbr: true, roughness: 0.65, metalness: 0.15, surface: 'leather' });
  const brassMat = makeMaterial3D({ color: '#f59e0b', pbr: true, roughness: 0.22, metalness: 0.88, noProceduralMaps: true });

  // Base chassis plate
  const tray = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.34 * s, 0.022 * s, 0.22 * s)), plateMat);
  tray.position.y = -0.065 * s;
  grp.add(tray);

  // Twin beveled molded C4 blocks
  for (const sz of [-0.052, 0.052]) {
    const blk = buildBeveledBox({ size: [0.31 * s, 0.105 * s, 0.095 * s], bevel: 0.015 * s, color: '#4b5548', surface: 'concrete' });
    blk.position.set(0, 0, sz * s);
    grp.add(blk);
  }

  // Twin heavy black tactical straps + brass tension buckles
  for (const sx of [-0.095, 0.095]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.032 * s, 0.125 * s, 0.215 * s), strapMat);
    strap.position.x = sx * s;
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.038 * s, 0.016 * s, 0.045 * s), brassMat);
    buckle.position.set(sx * s, 0.066 * s, 0.05 * s);
    grp.add(strap, buckle);
  }

  // Digital Timer Module + Glowing Red 7-Segment Countdown Screen ("00:02")
  const timerBox = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.145 * s, 0.046 * s, 0.105 * s)), plateMat);
  timerBox.position.set(0, 0.072 * s, 0);
  grp.add(timerBox);

  const lcdCanvas = document.createElement('canvas');
  lcdCanvas.width = 128; lcdCanvas.height = 64;
  const lctx = lcdCanvas.getContext('2d');
  lctx.fillStyle = '#120407'; lctx.fillRect(0, 0, 128, 64);
  lctx.strokeStyle = '#334155'; lctx.lineWidth = 4; lctx.strokeRect(2, 2, 124, 60);
  lctx.fillStyle = '#ff2438';
  lctx.font = '900 38px Consolas, monospace';
  lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
  lctx.fillText(spec.timerText || '00:02', 64, 34);
  const lcdTex = new THREE.CanvasTexture(lcdCanvas);
  lcdTex.colorSpace = THREE.SRGBColorSpace;
  const lcdScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.115 * s, 0.062 * s),
    new THREE.MeshBasicMaterial({ map: lcdTex, color: new THREE.Color('#ffffff').multiplyScalar(2.4) }),
  );
  lcdScreen.rotation.x = -Math.PI / 2;
  lcdScreen.position.set(-0.008 * s, 0.096 * s, 0);
  grp.add(lcdScreen);

  // Coiled Red, Yellow & Blue Detonator Wires + Blasting Caps
  const wireSpecs = [
    ['#ef4444', [[0.06, 0.075, -0.02], [0.11, 0.095, -0.06], [0.14, 0.04, -0.052]]],
    ['#eab308', [[0.06, 0.075, 0.02], [0.12, 0.095, 0.06], [0.14, 0.04, 0.052]]],
    ['#38bdf8', [[-0.06, 0.075, 0.0], [-0.11, 0.088, 0.04], [-0.13, 0.03, 0.048]]],
  ];
  for (const [wCol, pts] of wireSpecs) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x * s, y * s, z * s)));
    const wMat = makeMaterial3D({ color: wCol, pbr: true, roughness: 0.35, noProceduralMaps: true });
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.006 * s, 6, false), wMat));
  }

  // Compact HDR-blooming armed strobe LED (zero ugly translucent ball!)
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1e38').multiplyScalar(5.2) });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.018 * s, 10, 8), ledMat);
  led.position.set(0.052 * s, 0.098 * s, -0.032 * s);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.024 * s, 10, 8), ledMat);
  halo.position.copy(led.position);
  grp.add(led, halo);
  grp.userData.bombBeacon = { led, halo };
  return grp;
}

/**
 * Framed architectural doorway / portal with articulated hinged or sliding door panel.
 */
export function buildFramedOpening(spec = {}) {
  const grp = new THREE.Group();
  const w = spec.width ?? 1.5;
  const h = spec.height ?? 2.4;
  const depth = spec.depth ?? 0.28;
  const frameT = spec.frameThickness ?? 0.14;
  const frameMat = makeMaterial3D({ color: spec.frameColor || '#334155', pbr: true, roughness: 0.45, metalness: 0.5 });
  const doorMat = spec.glass !== false
    ? makeMaterial3D({ glass: true, color: spec.doorColor || '#93c5fd', opacity: spec.opacity ?? 0.32 })
    : makeMaterial3D({ color: spec.doorColor || '#475569', pbr: true, roughness: 0.5 });
  const handleMat = makeMaterial3D({ color: '#e2e8f0', pbr: true, roughness: 0.2, metalness: 0.9 });

  const left = new THREE.Mesh(new THREE.BoxGeometry(frameT, h, depth), frameMat);
  left.position.set(-w * 0.5 - frameT * 0.5, h * 0.5, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(frameT, h, depth), frameMat);
  right.position.set(w * 0.5 + frameT * 0.5, h * 0.5, 0);
  const header = new THREE.Mesh(new THREE.BoxGeometry(w + frameT * 2, frameT, depth), frameMat);
  header.position.set(0, h + frameT * 0.5, 0);
  const threshold = new THREE.Mesh(new THREE.BoxGeometry(w + frameT * 2, 0.04, depth + 0.08), frameMat);
  threshold.position.set(0, 0.02, 0);
  [left, right, header, threshold].forEach((m) => { m.castShadow = true; m.receiveShadow = true; grp.add(m); });

  const hinge = new THREE.Group();
  hinge.position.set(-w * 0.5, 0, 0);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h - 0.04, 0.06), doorMat);
  panel.position.set(w * 0.5, h * 0.5, 0);
  const borderBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, h - 0.04, 0.08), frameMat);
  borderBar.position.set(w - 0.06, h * 0.5, 0);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.42, 10), handleMat);
  handle.position.set(w - 0.14, 1.08, 0.09);
  hinge.add(panel, borderBar, handle);
  grp.add(hinge);

  grp.userData.doorControl = {
    mode: spec.doorMode || 'hinge',
    hinge,
    width: w,
    handle,
    baseX: -w * 0.5,
    maxAngleRad: ((spec.openAngleDeg ?? 88) * Math.PI) / 180,
    openEvents: spec.openEvents || [],
  };
  return grp;
}

export function buildTieredCanopy(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 41);
  const h = spec.height ?? 3.6;
  const trunkMat = makeMaterial3D({ color: spec.trunkColor || '#6b4a37', pbr: true, roughness: 0.92, metalness: 0.02 });
  const leafColors = spec.leafPalette || ['#15803d', '#16a34a', '#22c55e'];
  const outlineMat = spec.outline === false ? null : createOutlineMaterial('#07120c', 0.018);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.22, h * 0.58, 9), trunkMat);
  trunk.position.y = h * 0.29;
  trunk.castShadow = true;
  grp.add(trunk);

  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * Math.PI * 2 + rng() * 0.6;
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, h * 0.28, 7), trunkMat);
    br.position.set(Math.cos(ang) * 0.22, h * 0.55, Math.sin(ang) * 0.22);
    br.rotation.set(Math.sin(ang) * 0.55, 0, -Math.cos(ang) * 0.55);
    grp.add(br);
  }
  const count = spec.clusters ?? 7;
  for (let i = 0; i < count; i++) {
    const r = (0.42 + rng() * 0.34) * (h / 3.4);
    const mat = makeMaterial3D({ color: leafColors[i % leafColors.length] });
    const geo = new THREE.IcosahedronGeometry(r, 1);
    const ang = (i / count) * Math.PI * 2;
    const rad = i === 0 ? 0 : 0.42 * (h / 3.4);
    const y = h * (i === 0 ? 0.84 : 0.64 + rng() * 0.16);
    const m = addOutlined(grp, geo, mat, outlineMat);
    m.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    m.scale.set(1.0 + rng() * 0.2, 0.8 + rng() * 0.25, 1.0 + rng() * 0.2);
  }
  return grp;
}

export function buildShelvingRack(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 99);
  const w = spec.width ?? 2.6;
  const h = spec.height ?? 2.2;
  const d = spec.depth ?? 0.65;
  const shelves = spec.shelves ?? 4;
  const frameMat = makeMaterial3D({ color: spec.frameColor || '#334155', pbr: true, roughness: 0.45, metalness: 0.6 });
  const deckMat = makeMaterial3D({ color: spec.deckColor || '#1e293b', pbr: true, roughness: 0.55 });
  const palette = spec.itemPalette || ['#38bdf8', '#f59e0b', '#f43f5e', '#22c55e', '#a855f7', '#e2e8f0'];

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.06), frameMat);
      post.position.set(sx * (w * 0.5 - 0.03), h * 0.5, sz * (d * 0.5 - 0.03));
      post.castShadow = true;
      grp.add(post);
    }
  }
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), deckMat);
  backPanel.position.set(0, h * 0.5, -d * 0.5 + 0.02);
  grp.add(backPanel);

  for (let s = 0; s < shelves; s++) {
    const sy = 0.22 + (s / Math.max(1, shelves - 1)) * (h - 0.48);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), deckMat);
    deck.position.set(0, sy, 0);
    deck.receiveShadow = true;
    grp.add(deck);

    let cx = -w * 0.44;
    while (cx < w * 0.42) {
      const itemW = 0.14 + rng() * 0.10;
      const itemH = 0.20 + rng() * 0.18;
      const col = palette[Math.floor(rng() * palette.length)];
      const im = makeMaterial3D({ color: col, pbr: true, roughness: 0.35, metalness: 0.15 });
      const geo = rng() > 0.45
        ? new THREE.CylinderGeometry(itemW * 0.38, itemW * 0.42, itemH, 12)
        : new THREE.BoxGeometry(itemW, itemH, itemW * 0.85);
      const item = new THREE.Mesh(geo, im);
      item.position.set(cx + itemW * 0.5, sy + 0.025 + itemH * 0.5, (rng() - 0.5) * 0.18);
      item.castShadow = true;
      grp.add(item);
      cx += itemW + 0.05 + rng() * 0.04;
    }
  }
  return grp;
}

export function buildBottleLathe(spec = {}) {
  const grp = new THREE.Group();
  const s = spec.scale ?? 1.0;
  const profile = [
    [0, 0], [0.11, 0], [0.125, 0.04], [0.125, 0.34],
    [0.10, 0.42], [0.05, 0.52], [0.05, 0.60], [0.06, 0.62], [0.055, 0.66], [0, 0.66],
  ].map(([x, y]) => new THREE.Vector2(x * s, y * s));
  const bodyMat = makeMaterial3D({ glass: true, color: spec.color || '#38bdf8', opacity: 0.72 });
  grp.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 22), bodyMat));

  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.129 * s, 0.129 * s, 0.16 * s, 22), makeMaterial3D({ color: spec.labelColor || '#0ea5e9', emissive: spec.emissive || '#0284c7' }));
  label.position.y = 0.22 * s;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.058 * s, 0.058 * s, 0.05 * s, 16), makeMaterial3D({ color: spec.capColor || '#f8fafc', pbr: true, roughness: 0.3 }));
  cap.position.y = 0.665 * s;
  grp.add(label, cap);
  return grp;
}

export function buildStreetLamp(spec = {}) {
  const grp = new THREE.Group();
  const h = spec.height ?? 4.6;
  const metal = makeMaterial3D({ color: spec.color || '#1e293b', pbr: true, roughness: 0.32, metalness: 0.82, surface: 'brushed_metal' });
  const plinth = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.18, 0.24, 0.32, 12)), metal);
  plinth.position.y = 0.16;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.3, 0),
    new THREE.Vector3(0, h * 0.85, 0),
    new THREE.Vector3(0.45, h, 0),
    new THREE.Vector3(0.95, h - 0.15, 0),
  ]);
  const pole = new THREE.Mesh(ensureUv2(new THREE.TubeGeometry(curve, 20, 0.055, 8, false)), metal);
  pole.castShadow = true;
  const hood = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.24, 0.14, 14)), metal);
  hood.position.set(0.95, h - 0.20, 0);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.10, 12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(spec.glowColor || '#fef08a').multiplyScalar(2.8) }),
  );
  bulb.position.set(0.95, h - 0.28, 0);
  grp.add(plinth, pole, hood, bulb);
  return grp;
}

/**
 * Real-World Multi-Story Architectural Building Facade (zero naked untextured boxes!).
 * Includes procedural brick/sandstone/plaster/concrete PBR relief, recessed ground-floor glass storefront,
 * fabric shop awning, illuminated signboard, upper-story window frames & sills, cantilevered balconies
 * with iron railings, exterior AC condensers, stepped cornice parapet, and rooftop water tank / HVAC!
 * Front face points along +Z by default.
 */
export function buildBuildingFacade(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 211);
  const W = spec.width ?? 10.5;
  const floors = Math.max(2, spec.floors ?? 3);
  const floorH = spec.floorHeight ?? 3.4;
  const groundH = spec.groundHeight ?? 4.0;
  const H = groundH + (floors - 1) * floorH;
  const D = spec.depth ?? 8.5;

  const surfaceChoices = ['brick_wall', 'plaster_stucco', 'sandstone', 'concrete'];
  const surfKind = spec.surface || surfaceChoices[Math.floor(rng() * surfaceChoices.length)];
  const wallPalettes = {
    brick_wall: ['#9a3b2b', '#863528', '#a84832'],
    plaster_stucco: ['#e7d3b5', '#dfd3c3', '#d6c29f', '#cbd5e1'],
    sandstone: ['#c67d4e', '#b86c3e'],
    concrete: ['#64748b', '#525b69'],
  };
  const pal = wallPalettes[surfKind] || wallPalettes.plaster_stucco;
  const wallColor = spec.color || pal[Math.floor(rng() * pal.length)];

  const wallMat = makeMaterial3D({
    color: wallColor,
    surface: { kind: surfKind, colorA: wallColor, repeat: [Math.max(2, Math.round(W / 3)), Math.max(2, Math.round(H / 3))], seed: spec.seed ?? 211 },
    roughness: 0.84,
    metalness: 0.06,
  });
  const trimMat = makeMaterial3D({ color: spec.trimColor || '#334155', surface: 'concrete', roughness: 0.72 });
  const darkIron = makeMaterial3D({ color: '#18181b', surface: 'brushed_metal', roughness: 0.36, metalness: 0.78 });
  const glassLitMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    emissive: new THREE.Color(rng() > 0.3 ? '#fde68a' : '#bae6fd'),
    emissiveIntensity: 0.85,
    roughness: 0.14,
    metalness: 0.3,
  });
  const shopGlassMat = makeMaterial3D({ glass: true, color: '#93c5fd', opacity: 0.48 });

  // Main masonry shell
  const body = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(W, H, D)), wallMat);
  body.position.set(0, H * 0.5, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  grp.add(body);

  // Plinth base & inter-floor cornice ledges + stepped roof parapet
  const plinth = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(W + 0.18, 0.45, D + 0.18)), trimMat);
  plinth.position.set(0, 0.225, 0);
  grp.add(plinth);
  for (let f = 1; f <= floors; f++) {
    const ly = f === 1 ? groundH : groundH + (f - 1) * floorH;
    const ledge = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(W + 0.28, 0.24, D + 0.28)), trimMat);
    ledge.position.set(0, ly, 0);
    ledge.castShadow = true;
    grp.add(ledge);
  }
  const parapet = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(W + 0.22, 0.65, D + 0.22)), wallMat);
  parapet.position.set(0, H + 0.32, 0);
  grp.add(parapet);

  // Ground-floor recessed commercial storefront + pilasters + striped fabric awning + lit shop signboard!
  const fz = D * 0.5;
  const shopBayW = W - 1.4;
  const shopBack = new THREE.Mesh(new THREE.PlaneGeometry(shopBayW, groundH - 0.9), glassLitMat);
  shopBack.position.set(0, groundH * 0.48, fz + 0.02);
  const shopPane = new THREE.Mesh(new THREE.BoxGeometry(shopBayW, groundH - 0.95, 0.06), shopGlassMat);
  shopPane.position.set(0, groundH * 0.48, fz + 0.08);
  grp.add(shopBack, shopPane);

  // Sloped fabric storefront awning
  const awnColors = [['#991b1b', '#fef3c7'], ['#1e3a8a', '#f8fafc'], ['#14532d', '#fde68a'], ['#b45309', '#fffbeb']];
  const [acA, acB] = awnColors[Math.floor(rng() * awnColors.length)];
  const awnCanvas = document.createElement('canvas');
  awnCanvas.width = 128; awnCanvas.height = 64;
  const actx = awnCanvas.getContext('2d');
  for (let k = 0; k < 8; k++) {
    actx.fillStyle = k % 2 === 0 ? acA : acB;
    actx.fillRect(k * 16, 0, 16, 64);
  }
  const awnTex = new THREE.CanvasTexture(awnCanvas);
  awnTex.colorSpace = THREE.SRGBColorSpace;
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(shopBayW + 0.3, 0.10, 1.35),
    new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.78 }),
  );
  awning.position.set(0, groundH - 0.65, fz + 0.62);
  awning.rotation.x = 0.28;
  awning.castShadow = true;
  grp.add(awning);

  // Illuminated shop fascia sign
  const signMat = new THREE.MeshStandardMaterial({
    color: acA,
    emissive: new THREE.Color(acB),
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(shopBayW * 0.76, 0.52, 0.14), signMat);
  signBoard.position.set(0, groundH - 0.22, fz + 0.12);
  grp.add(signBoard);

  // Upper-floor windows, sills, cantilevered balconies & AC condenser units!
  const cols = Math.max(2, Math.floor(W / 2.8));
  const spacingX = (W - 1.6) / Math.max(1, cols - 1);
  for (let f = 1; f < floors; f++) {
    const wy = groundH + (f - 0.5) * floorH;
    const hasBalcony = (f === 1 && rng() > 0.35) || (f === 2 && rng() > 0.55);
    for (let c = 0; c < cols; c++) {
      const wx = cols === 1 ? 0 : -((W - 1.6) * 0.5) + c * spacingX;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.78, 0.14), trimMat);
      frame.position.set(wx, wy, fz + 0.05);
      const paneMat = rng() > 0.32 ? glassLitMat : shopGlassMat;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.56, 0.16), paneMat);
      pane.position.set(wx, wy, fz + 0.06);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 0.28), trimMat);
      sill.position.set(wx, wy - 0.92, fz + 0.11);
      grp.add(frame, pane, sill);

      // Occasional exterior split-AC condenser box beside window
      if (rng() > 0.62 && c < cols - 1) {
        const ac = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.48, 0.34), makeMaterial3D({ color: '#e2e8f0', roughness: 0.5 }));
        ac.position.set(wx + 0.98, wy - 0.45, fz + 0.17);
        ac.castShadow = true;
        grp.add(ac);
      }
    }
    if (hasBalcony) {
      const bw = Math.min(W - 1.2, cols * 2.2);
      const slab = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(bw, 0.16, 1.15)), trimMat);
      slab.position.set(0, wy - 0.98, fz + 0.56);
      slab.castShadow = true;
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.05, 0.05), darkIron);
      railTop.position.set(0, wy - 0.08, fz + 1.10);
      grp.add(slab, railTop);
      for (let rx = -bw * 0.48; rx <= bw * 0.48 + 0.01; rx += 0.42) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.88, 6), darkIron);
        post.position.set(rx, wy - 0.52, fz + 1.10);
        grp.add(post);
      }
    }
  }

  // Rooftop water tank / HVAC mechanical box
  const hvac = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(2.1, 1.3, 1.8)), trimMat);
  hvac.position.set(-W * 0.22, H + 0.65, -D * 0.15);
  const tank = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.75, 0.75, 1.55, 14)), makeMaterial3D({ color: '#1e293b', roughness: 0.6 }));
  tank.position.set(W * 0.24, H + 0.95, -D * 0.18);
  grp.add(hvac, tank);
  return grp;
}

/**
 * Continuous Inhabited Urban Street Corridor (`urban_street_corridor`):
 * Populates zero-gap multi-story `building_facade` rows + sidewalk planters/trees + street lamps
 * along `length` meters on `left` (-Z), `right` (+Z), or `both` sides of a roadway!
 */
export function buildUrbanStreetCorridor(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 505);
  const L = spec.length ?? 120;
  const roadHalfZ = spec.offsetZ ?? 11.5; // Front building line distance from road centerline
  const sideMode = spec.side || 'both';
  const sides = sideMode === 'left' ? [-1] : (sideMode === 'right' ? [1] : [-1, 1]);

  for (const sz of sides) {
    let cursorX = -L * 0.5;
    let bIdx = 0;
    while (cursorX < L * 0.5 - 4.0) {
      const bw = 8.5 + rng() * 5.5;
      if (cursorX + bw > L * 0.5 + 2.0) break;
      const bd = 7.5 + rng() * 3.5;
      const floors = 2 + Math.floor(rng() * 3);
      const bldg = buildBuildingFacade({
        width: bw,
        depth: bd,
        floors,
        seed: (spec.seed ?? 505) + bIdx * 37 + (sz > 0 ? 1000 : 0),
      });
      bldg.position.set(cursorX + bw * 0.5, 0, sz * (roadHalfZ + bd * 0.5));
      bldg.rotation.y = sz < 0 ? 0 : Math.PI; // Always face the street!
      grp.add(bldg);

      // Sidewalk tree in stone planter or street lamp every alternate frontage
      if (bIdx % 2 === 0) {
        const tree = buildTieredCanopy({ height: 3.8 + rng() * 1.1, clusters: 7, seed: bIdx * 19 + 3 });
        tree.position.set(cursorX + bw * 0.5, 0, sz * (roadHalfZ - 2.1));
        const planter = buildBeveledBox({ size: [1.35, 0.38, 1.35], bevel: 0.05, color: '#64748b', surface: 'concrete' });
        planter.position.set(cursorX + bw * 0.5, 0.19, sz * (roadHalfZ - 2.1));
        grp.add(planter, tree);
      } else {
        const lamp = buildStreetLamp({ height: 5.2 });
        lamp.position.set(cursorX + bw * 0.5, 0, sz * (roadHalfZ - 2.4));
        lamp.rotation.y = sz < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        grp.add(lamp);
      }

      // Narrow 0.6m alley or flush party-wall
      cursorX += bw + (rng() > 0.7 ? 1.4 : 0.15);
      bIdx++;
    }
  }
  return grp;
}

/**
 * Beveled New-Jersey Profile Concrete Highway Median / Blockade Barrier with Hazard Chevron Strip.
 */
export function buildHighwayJerseyBarrier(spec = {}) {
  const grp = new THREE.Group();
  const len = spec.length ?? 4.0;
  const h = spec.height ?? 0.95;
  const prof = new THREE.Shape();
  prof.moveTo(-0.32, 0);
  prof.lineTo(0.32, 0);
  prof.lineTo(0.32, 0.16);
  prof.lineTo(0.16, 0.42);
  prof.lineTo(0.12, h);
  prof.lineTo(-0.12, h);
  prof.lineTo(-0.16, 0.42);
  prof.lineTo(-0.32, 0.16);
  prof.closePath();

  const geo = ensureUv2(new THREE.ExtrudeGeometry(prof, { depth: len, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }));
  geo.translate(0, 0, -len * 0.5);
  const mat = makeMaterial3D({ color: spec.color || '#788290', surface: { kind: 'concrete', repeat: [Math.max(1, Math.round(len / 1.5)), 1] }, roughness: 0.88 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  grp.add(mesh);

  // Yellow/black reflective hazard stripe along top ridge
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.12, len - 0.12),
    makeMaterial3D({ color: '#facc15', emissive: '#ca8a04', emissiveIntensity: 0.4, roughness: 0.35, noProceduralMaps: true }),
  );
  stripe.position.y = h - 0.14;
  grp.add(stripe);
  return grp;
}

export function buildCompoundAsset(spec = {}) {
  const outlineMat = spec.outline ? createOutlineMaterial(spec.outlineColor || '#070a12', spec.outlineThickness ?? 0.022) : null;
  let obj = null;
  switch (spec.type) {
    case 'beveled_box': obj = buildBeveledBox(spec, outlineMat); break;
    case 'wheeled_chassis': obj = buildWheeledChassis(spec); break;
    case 'motorcycle_cruiser': obj = buildMotorcycleCruiser(spec); break;
    case 'utility_suv': obj = buildUtilitySuv(spec); break;
    case 'freight_semi_truck': obj = buildFreightSemiTruck(spec); break;
    case 'tactical_charge': obj = buildTacticalCharge(spec); break;
    case 'building_facade': obj = buildBuildingFacade(spec); break;
    case 'urban_street_corridor': obj = buildUrbanStreetCorridor(spec); break;
    case 'highway_jersey_barrier': obj = buildHighwayJerseyBarrier(spec); break;
    case 'framed_opening': obj = buildFramedOpening(spec); break;
    case 'tiered_canopy': obj = buildTieredCanopy(spec); break;
    case 'shelving_rack': obj = buildShelvingRack(spec); break;
    case 'bottle_lathe': obj = buildBottleLathe(spec); break;
    case 'street_lamp': obj = buildStreetLamp(spec); break;
    default: return null;
  }
  if (spec.pos) obj.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
  if (spec.rotDeg) obj.rotation.set((spec.rotDeg[0] * Math.PI) / 180, (spec.rotDeg[1] * Math.PI) / 180, (spec.rotDeg[2] * Math.PI) / 180);
  if (spec.scale) {
    if (Array.isArray(spec.scale)) obj.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
    else obj.scale.setScalar(spec.scale);
  }
  return obj;
}
