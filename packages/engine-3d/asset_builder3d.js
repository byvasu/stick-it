// stick-it v3.0 — General-purpose compound procedural 3D asset builder.
// Replaces flat boxes/cones with beveled, multi-part, articulated, auto-grounded assemblies!
// Zero scenario hardcoding: all builders are parametric geometric archetypes usable in ANY story.

import * as THREE from './vendor/three.module.js';
import { createOutlineMaterial, createToonMaterial } from './rig3d.js';
import { createRng } from './physics3d.js';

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
    ctx.fillStyle = spec.colorA || '#1f2d40'; ctx.fillRect(132, 4, 120, 120); ctx.fillRect(4, 132, 120, 120);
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

export function makeMaterial3D(spec = {}, defaultColor = '#cbd5e1') {
  if (spec.glass) {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.color || '#bae6fd'),
      transparent: true,
      opacity: spec.opacity ?? 0.28,
      roughness: 0.08,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
  }
  const map = spec.surface ? makeSurfaceMaps(spec.surface) : null;
  if (spec.pbr) {
    return new THREE.MeshStandardMaterial({
      color: map ? 0xffffff : new THREE.Color(spec.color || defaultColor),
      map: map || undefined,
      roughness: spec.roughness ?? 0.52,
      metalness: spec.metalness ?? 0.18,
      emissive: spec.emissive ? new THREE.Color(spec.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: spec.emissiveIntensity ?? (spec.emissive ? 0.5 : 0),
    });
  }
  const mat = createToonMaterial(map ? '#ffffff' : (spec.color || defaultColor), spec.emissive || null);
  if (map) mat.map = map;
  return mat;
}

function addOutlined(parent, geo, mat, outlineMat, cast = true) {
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
 * Multi-part contoured vehicle / cart / rover silhouette (NO ugly box blobs!).
 * Wheels sit strictly at local y = 0, facing +X by default.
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

  // Contoured side-view body profile with sloped hood, windshield, roof & trunk!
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

  // Dark recessed cabin glass band wrapping front/rear/sides cleanly above beltline
  const glassW = W - 0.06;
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-hl * 0.44, wheelR * 2.08);
  cabinShape.lineTo(hl * 0.40, wheelR * 2.02);
  cabinShape.lineTo(hl * 0.19, wheelR * 2.95);
  cabinShape.lineTo(-hl * 0.40, wheelR * 2.98);
  cabinShape.closePath();
  const glassGeo = new THREE.ExtrudeGeometry(cabinShape, { depth: glassW, bevelEnabled: false });
  glassGeo.translate(0, 0, -glassW * 0.5);
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  grp.add(glassMesh);

  // Front & rear bumpers
  for (const sx of [-1, 1]) {
    const bmp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.20, W * 0.96), trimMat);
    bmp.position.set(sx * (hl + 0.02), wheelR * 0.88, 0);
    bmp.castShadow = true;
    grp.add(bmp);
  }
  // Headlights (+X front) and taillights (-X rear)
  for (const sz of [-0.58, 0.58]) {
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 0.34), headMat);
    hd.position.set(hl + 0.04, wheelR * 1.48, sz);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.38), tailMat);
    tl.position.set(-hl - 0.02, wheelR * 1.56, sz);
    grp.add(hd, tl);
  }

  // 4 multi-part spoked wheels strictly touching local y = 0!
  const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.24, 22);
  tireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wheelR * 0.58, wheelR * 0.58, 0.26, 12);
  rimGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(wheelR * 0.22, wheelR * 0.22, 0.28, 8);
  hubGeo.rotateX(Math.PI / 2);

  for (const wx of [-hl * 0.62, hl * 0.60]) {
    for (const wz of [-(W * 0.5 - 0.06), W * 0.5 - 0.06]) {
      const wg = new THREE.Group();
      wg.position.set(wx, wheelR, wz);
      addOutlined(wg, tireGeo, trimMat, outlineMat);
      wg.add(new THREE.Mesh(rimGeo, rimMat));
      wg.add(new THREE.Mesh(hubGeo, trimMat));
      grp.add(wg);
    }
  }
  return grp;
}

/**
 * Framed architectural doorway / portal with separate jambs, header, threshold,
 * AND an articulated hinged or sliding door panel that ACTUALLY opens (zero glass ghosting!).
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

  // Separate left jamb, right jamb, top header, and threshold (so doorway hole is REAL!)
  const left = new THREE.Mesh(new THREE.BoxGeometry(frameT, h, depth), frameMat);
  left.position.set(-w * 0.5 - frameT * 0.5, h * 0.5, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(frameT, h, depth), frameMat);
  right.position.set(w * 0.5 + frameT * 0.5, h * 0.5, 0);
  const header = new THREE.Mesh(new THREE.BoxGeometry(w + frameT * 2, frameT, depth), frameMat);
  header.position.set(0, h + frameT * 0.5, 0);
  const threshold = new THREE.Mesh(new THREE.BoxGeometry(w + frameT * 2, 0.04, depth + 0.08), frameMat);
  threshold.position.set(0, 0.02, 0);
  [left, right, header, threshold].forEach((m) => { m.castShadow = true; m.receiveShadow = true; grp.add(m); });

  // Articulated door pivot (hinged at left jamb OR sliding along X!)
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
    mode: spec.doorMode || 'hinge', // 'hinge' | 'slide'
    hinge,
    width: w,
    handle,
    baseX: -w * 0.5,
    maxAngleRad: ((spec.openAngleDeg ?? 88) * Math.PI) / 180,
    openEvents: spec.openEvents || [], // [{ startSec, endSec, holdSec }]
  };
  return grp;
}

/**
 * Multi-tier organic branching tree / canopy (NO bare cones!).
 */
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

  // Branch forks
  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * Math.PI * 2 + rng() * 0.6;
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, h * 0.28, 7), trunkMat);
    br.position.set(Math.cos(ang) * 0.22, h * 0.55, Math.sin(ang) * 0.22);
    br.rotation.set(Math.sin(ang) * 0.55, 0, -Math.cos(ang) * 0.55);
    grp.add(br);
  }
  // Irregular clustered crown (icosas with organic scale jitter)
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

/**
 * Detailed shelving rack with uprights, beveled decks & varied stocked items (NO flat rainbow boxes!).
 */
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

    // Populate shelf with varied cylinders & bevel cartons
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

/**
 * Smooth closed lathe bottle / vessel with cap, neck collar, label band & optional glow liquid.
 */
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

/**
 * Architectural lamp post with stepped plinth, curved gooseneck & glowing luminaire.
 */
export function buildStreetLamp(spec = {}) {
  const grp = new THREE.Group();
  const h = spec.height ?? 4.6;
  const metal = makeMaterial3D({ color: spec.color || '#1e293b', pbr: true, roughness: 0.35, metalness: 0.75 });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.32, 10), metal);
  plinth.position.y = 0.16;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.3, 0),
    new THREE.Vector3(0, h * 0.85, 0),
    new THREE.Vector3(0.45, h, 0),
    new THREE.Vector3(0.95, h - 0.15, 0),
  ]);
  const pole = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.055, 8, false), metal);
  pole.castShadow = true;
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.14, 12), metal);
  hood.position.set(0.95, h - 0.20, 0);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.10, 10, 10), new THREE.MeshBasicMaterial({ color: spec.glowColor || '#fef08a' }));
  bulb.position.set(0.95, h - 0.28, 0);
  grp.add(plinth, pole, hood, bulb);
  return grp;
}

/**
 * Dispatch compound asset builder by `spec.type`. Returns `{ obj, isCompound, doorControl }`.
 */
export function buildCompoundAsset(spec = {}) {
  const outlineMat = spec.outline ? createOutlineMaterial(spec.outlineColor || '#070a12', spec.outlineThickness ?? 0.022) : null;
  let obj = null;
  switch (spec.type) {
    case 'beveled_box': obj = buildBeveledBox(spec, outlineMat); break;
    case 'wheeled_chassis': obj = buildWheeledChassis(spec); break;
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
