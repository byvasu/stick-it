// stick-it v4.0 — Ghibli/Shinkai/Unreal-grade 3D environment dressing & living horizon primitives.
// Powered by seamless multi-octave procedural PBR maps (albedo + Sobel normalMap + roughnessMap + cavity aoMap).

import * as THREE from './vendor/three.module.js';
import { createRng } from './physics3d.js';
import { buildProceduralPbrMaps, ensureUv2 } from './procedural_pbr.js';

let _softGlowTex = null;
export function createSoftGlowSpriteTexture() {
  if (_softGlowTex) return _softGlowTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.22)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _softGlowTex = new THREE.CanvasTexture(c);
  return _softGlowTex;
}

/**
 * Painted atmospheric sky dome with vertical gradient, horizon bloom, soft painted clouds & stars.
 */
export function buildPaintedSkyDome(sd = {}) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const ctx = c.getContext('2d');
  const rng = createRng(sd.seed ?? 77);

  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, sd.top || '#0b1530');
  g.addColorStop(0.45, sd.mid || '#1e2f56');
  g.addColorStop(0.76, sd.horizon || '#4b5678');
  g.addColorStop(1.0, sd.bottom || '#1c2333');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);

  if (sd.glowColor !== false) {
    const gg = ctx.createRadialGradient(512, 330, 10, 512, 330, 340);
    gg.addColorStop(0, sd.glowColor || 'rgba(251, 191, 116, 0.28)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, 0, 1024, 512);
  }

  const starCount = sd.stars ?? 0;
  for (let i = 0; i < starCount; i++) {
    const sx = rng() * 1024;
    const sy = rng() * 235;
    const r = 0.6 + rng() * 1.4;
    ctx.fillStyle = `rgba(240,248,255,${0.3 + rng() * 0.65})`;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
  }

  if (sd.clouds !== false) {
    const count = sd.cloudCount ?? 22;
    for (let i = 0; i < count; i++) {
      const cx = rng() * 1024;
      const cy = 130 + rng() * 180;
      const cw = 70 + rng() * 145;
      const ch = 12 + rng() * 26;
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw * 0.65);
      cg.addColorStop(0, sd.cloudColor || 'rgba(241, 245, 249, 0.20)');
      cg.addColorStop(1, 'rgba(226, 232, 240, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 20),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }),
  );
}

/**
 * Procedural PBR Terrain Ground with multi-octave FBM/Worley albedo, tangent-space normalMap, roughnessMap & cavity aoMap.
 * Surfaces: asphalt | grass | concrete | sand | stone | cobblestone
 */
export function buildTerrainGround(spec = {}) {
  const kindMap = {
    asphalt: 'asphalt',
    concrete: 'concrete',
    grass: 'grass',
    sand: 'desert_earth',
    stone: 'cobblestone',
    cobblestone: 'cobblestone',
  };
  const pbrKind = kindMap[spec.surface || 'asphalt'] || 'asphalt';
  const [w = 120, d = 120] = spec.size || [120, 120];
  const repeat = spec.repeat || [Math.max(4, Math.round(w / 6)), Math.max(4, Math.round(d / 6))];
  const maps = buildProceduralPbrMaps({
    kind: pbrKind,
    colorA: spec.color || undefined,
    colorB: spec.colorB || undefined,
    repeat,
    seed: spec.seed ?? 31,
  });

  const geo = ensureUv2(new THREE.PlaneGeometry(w, d));
  const mat = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: maps.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
    aoMap: maps.aoMap,
    aoMapIntensity: 0.9,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Realistic reflective water body (river, canal, pool, harbor) with ripple normalMap, low roughness & bank walls.
 */
export function buildWaterBody(spec = {}) {
  const grp = new THREE.Group();
  const [w = 60, d = 180] = spec.size || [60, 180];
  const maps = buildProceduralPbrMaps({
    kind: 'water_ripples',
    colorA: spec.color || '#0c4a6e',
    colorB: spec.colorB || '#0284c7',
    repeat: spec.repeat || [Math.max(2, Math.round(w / 8)), Math.max(2, Math.round(d / 8))],
    seed: spec.seed ?? 64,
    bumpStrength: 1.35,
  });
  const geo = ensureUv2(new THREE.PlaneGeometry(w, d));
  const mat = new THREE.MeshPhysicalMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: maps.roughnessMap,
    roughness: 0.12,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.45,
    transparent: (spec.opacity ?? 0.94) < 1,
    opacity: spec.opacity ?? 0.94,
  });
  const water = new THREE.Mesh(geo, mat);
  water.rotation.x = -Math.PI / 2;
  water.receiveShadow = true;
  grp.add(water);

  if (spec.banks !== false) {
    const bankMaps = buildProceduralPbrMaps({ kind: 'cobblestone', repeat: [2, Math.max(4, Math.round(d / 6))] });
    const bankMat = new THREE.MeshStandardMaterial({
      map: bankMaps.map, normalMap: bankMaps.normalMap, roughnessMap: bankMaps.roughnessMap, aoMap: bankMaps.aoMap, roughness: 0.88,
    });
    for (const sx of [-1, 1]) {
      const bGeo = ensureUv2(new THREE.BoxGeometry(1.8, 1.4, d));
      const bank = new THREE.Mesh(bGeo, bankMat);
      bank.position.set(sx * (w * 0.5 + 0.85), 0.15, 0);
      bank.castShadow = true; bank.receiveShadow = true;
      grp.add(bank);
    }
  }
  return grp;
}

/**
 * 360° atmospheric rolling hills ring with subtle FBM ridge shading.
 */
export function buildHorizonHills(spec = {}) {
  const grp = new THREE.Group();
  const radius = spec.radius ?? 56;
  const baseH = spec.height ?? 11;
  const segs = 96;
  const ringMat = new THREE.MeshStandardMaterial({
    color: spec.color || '#1e2c48',
    roughness: 0.96,
    metalness: 0.02,
    side: THREE.DoubleSide,
    fog: true,
  });
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    const h = Math.max(1.5, baseH * (0.45 + 0.30 * Math.sin(a * 3 + 0.6) + 0.20 * Math.sin(a * 7 - 0.8) + 0.10 * Math.cos(a * 11)));
    positions.push(x, -0.5, z, x, h, z);
    if (i < segs) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  grp.add(new THREE.Mesh(geo, ringMat));
  return grp;
}

/**
 * 360° distant architectural skyline ring with procedural concrete normal relief & glowing window grids!
 */
export function buildDistantSkyline(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 55);
  const count = spec.count ?? 32;
  const radius = spec.radius ?? 30;
  const minH = spec.minHeight ?? 7;
  const maxH = spec.maxHeight ?? 20;
  const bodyColor = spec.color || '#182338';

  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bodyColor; ctx.fillRect(0, 0, 128, 256);
  // Subtle floor slab bands
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let row = 0; row < 14; row++) ctx.fillRect(0, 9 + row * 17, 128, 2);

  const winLit = spec.windowColor || '#fde68a';
  const winCool = spec.windowAltColor || '#7dd3fc';
  for (let row = 0; row < 14; row++) {
    for (let col = 0; col < 6; col++) {
      if (rng() > 0.36) {
        ctx.fillStyle = rng() > 0.25 ? winLit : winCool;
        ctx.globalAlpha = 0.55 + rng() * 0.42;
        ctx.fillRect(10 + col * 19, 12 + row * 17, 11, 10);
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.globalAlpha = 0.7;
        ctx.fillRect(10 + col * 19, 12 + row * 17, 11, 10);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const concMaps = buildProceduralPbrMaps({ kind: 'concrete', colorA: bodyColor, repeat: [2, 4] });
  const bMat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap: concMaps.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: concMaps.roughnessMap,
    aoMap: concMaps.aoMap,
    roughness: 0.78,
    metalness: 0.16,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: tex,
    emissiveIntensity: spec.windowGlow ?? 0.65,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.88 });

  const skipFront = spec.skipArcDeg;
  const skipArcs = [...(spec.skipArcs || []), ...(skipFront ? [skipFront] : [])];
  const inArc = (d, a, b) => (a <= b ? d >= a && d <= b : d >= a || d <= b);
  for (let i = 0; i < count; i++) {
    const deg = (i / count) * 360 + (rng() - 0.5) * 6;
    const dn = ((deg % 360) + 360) % 360;
    if (skipArcs.some((arc) => inArc(dn, arc[0], arc[1]))) continue;
    const ang = (deg * Math.PI) / 180;
    const r = radius + (rng() - 0.5) * 7;
    const w = 4.2 + rng() * 5.8;
    const d = 3.8 + rng() * 4.5;
    const h = minH + rng() * (maxH - minH);
    const m = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w, h, d)), [bMat, bMat, roofMat, roofMat, bMat, bMat]);
    m.position.set(Math.cos(ang) * r, h * 0.5, Math.sin(ang) * r);
    m.rotation.y = -ang + Math.PI * 0.5;
    grp.add(m);
  }
  return grp;
}

/**
 * Asphalt roadway strip with PBR aggregate normalMap, roughnessMap, AO, concrete sidewalk pavers,
 * raised beveled curbs, yellow/white edge lines & dashed lane markings!
 */
export function buildRoadStrip(spec = {}) {
  const grp = new THREE.Group();
  const L = spec.length ?? 46;
  const W = spec.width ?? 6.8;

  const aspMaps = buildProceduralPbrMaps({
    kind: 'asphalt',
    colorA: spec.roadColor || '#1e232d',
    colorB: '#2d3442',
    repeat: [Math.max(4, Math.round(L / 4.5)), Math.max(1, Math.round(W / 3.5))],
    seed: spec.seed ?? 101,
  });
  const roadMat = new THREE.MeshStandardMaterial({
    map: aspMaps.map,
    normalMap: aspMaps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: aspMaps.roughnessMap,
    roughness: 0.84,
    metalness: 0.06,
    aoMap: aspMaps.aoMap,
    aoMapIntensity: 0.85,
  });

  const swMaps = buildProceduralPbrMaps({
    kind: 'cobblestone',
    colorA: spec.curbColor || '#747e8c',
    colorB: '#596270',
    repeat: [Math.max(4, Math.round(L / 3.0)), 2],
    seed: (spec.seed ?? 101) + 7,
    bumpStrength: 1.25,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    map: swMaps.map,
    normalMap: swMaps.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: swMaps.roughnessMap,
    roughness: 0.88,
    aoMap: swMaps.aoMap,
  });
  const lineMat = new THREE.MeshStandardMaterial({ color: spec.stripeColor || '#f1f5f9', roughness: 0.55 });
  const edgeLineMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.55 });

  const asphalt = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(L, 0.03, W)), roadMat);
  asphalt.position.y = 0.015;
  asphalt.receiveShadow = true;
  grp.add(asphalt);

  const swW = spec.sidewalkWidth ?? 3.2;
  for (const sz of [-1, 1]) {
    const sw = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(L, 0.16, swW)), curbMat);
    sw.position.set(0, 0.08, sz * (W * 0.5 + swW * 0.5));
    sw.castShadow = true;
    sw.receiveShadow = true;
    grp.add(sw);

    // Crisp yellow shoulder edge line near curb
    const edgeLine = new THREE.Mesh(new THREE.BoxGeometry(L, 0.034, 0.10), edgeLineMat);
    edgeLine.position.set(0, 0.02, sz * (W * 0.5 - 0.32));
    grp.add(edgeLine);
  }

  // Dashed lane centerline (and multi-lane dividers if W >= 11m!)
  const laneOffsets = W >= 11.5 ? [-W * 0.22, 0, W * 0.22] : [0];
  for (const lz of laneOffsets) {
    const step = lz === 0 ? 3.4 : 4.6;
    for (let x = -L * 0.48; x <= L * 0.48; x += step) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.035, 0.13), lineMat);
      dash.position.set(x, 0.022, lz);
      grp.add(dash);
    }
  }
  return grp;
}

/**
 * Organic low foliage shrub/bush cluster with PBR leaf micro-relief.
 */
export function buildShrubCluster(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 19);
  const count = spec.count ?? 5;
  const colors = spec.palette || ['#166534', '#15803d', '#22c55e'];
  const leafMaps = buildProceduralPbrMaps({ kind: 'grass', repeat: [2, 2], bumpStrength: 1.0 });
  for (let i = 0; i < count; i++) {
    const r = (spec.radius ?? 0.48) * (0.68 + rng() * 0.62);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colors[i % colors.length]),
      normalMap: leafMaps.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: leafMaps.roughnessMap,
      aoMap: leafMaps.aoMap,
      roughness: 0.78,
      metalness: 0.02,
    });
    const m = new THREE.Mesh(ensureUv2(new THREE.IcosahedronGeometry(r, 2)), mat);
    m.position.set((i - (count - 1) * 0.5) * r * 0.82, r * 0.56, (rng() - 0.5) * r * 0.55);
    m.scale.set(1.15, 0.74 + rng() * 0.24, 1.0);
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
  }
  return grp;
}

/**
 * Soft drifting ambient motes/fireflies/dust specks in 3D volume (sized cleanly so they never bloat into white balls!).
 */
export function buildAmbientMotes(spec = {}) {
  const rng = createRng(spec.seed ?? 88);
  const count = spec.count ?? 70;
  const spread = spec.spread || [22, 7, 18];
  const base = new Float32Array(count * 3);
  const pos = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    base[i * 3] = (rng() - 0.5) * spread[0];
    base[i * 3 + 1] = 0.5 + rng() * spread[1];
    base[i * 3 + 2] = (rng() - 0.5) * spread[2];
    pos[i * 3] = base[i * 3]; pos[i * 3 + 1] = base[i * 3 + 1]; pos[i * 3 + 2] = base[i * 3 + 2];
    phases[i] = rng() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: createSoftGlowSpriteTexture(),
    color: new THREE.Color(spec.color || '#fef08a'),
    size: Math.min(0.22, spec.size ?? 0.16),
    transparent: true,
    opacity: spec.opacity ?? 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.userData.motesData = { base, phases, driftAmp: spec.driftAmp ?? 0.45, driftSpeed: spec.driftSpeed ?? 0.8 };
  return pts;
}

export function buildEnvNode(spec = {}) {
  let obj = null;
  switch (spec.type) {
    case 'terrain_ground': obj = buildTerrainGround(spec); break;
    case 'water_body': obj = buildWaterBody(spec); break;
    case 'horizon_hills': obj = buildHorizonHills(spec); break;
    case 'distant_skyline': obj = buildDistantSkyline(spec); break;
    case 'road_strip': obj = buildRoadStrip(spec); break;
    case 'shrub_cluster': obj = buildShrubCluster(spec); break;
    case 'ambient_motes': obj = buildAmbientMotes(spec); break;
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
