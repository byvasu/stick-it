// stick-it v3.2 — Ghibli/Shinkai/Pixar-inspired 3D environment dressing & living horizon primitives.
// Eliminates bare wireframe-grid voids by providing reusable natural ground, painted skies,
// atmospheric rolling hills, distant lit skylines, sidewalks/roads, shrubs & soft glowing motes.

import * as THREE from './vendor/three.module.js';
import { createRng } from './physics3d.js';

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
 * Painted atmospheric sky dome with vertical gradient, optional horizon glow, soft painted clouds & stars.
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

  // Subtle horizon warm/cool bloom band
  if (sd.glowColor !== false) {
    const gg = ctx.createRadialGradient(512, 330, 10, 512, 330, 340);
    gg.addColorStop(0, sd.glowColor || 'rgba(251, 191, 116, 0.24)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, 0, 1024, 512);
  }

  // Stars (night/twilight skies)
  const starCount = sd.stars ?? 0;
  for (let i = 0; i < starCount; i++) {
    const sx = rng() * 1024;
    const sy = rng() * 235;
    const r = 0.6 + rng() * 1.4;
    ctx.fillStyle = `rgba(240,248,255,${0.3 + rng() * 0.65})`;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
  }

  // Soft painterly cloud wisps (Ghibli/Shinkai horizon layering)
  if (sd.clouds !== false) {
    const count = sd.cloudCount ?? 18;
    for (let i = 0; i < count; i++) {
      const cx = rng() * 1024;
      const cy = 140 + rng() * 175;
      const cw = 65 + rng() * 130;
      const ch = 12 + rng() * 24;
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw * 0.6);
      cg.addColorStop(0, sd.cloudColor || 'rgba(226, 232, 240, 0.16)');
      cg.addColorStop(1, 'rgba(226, 232, 240, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(180, 28, 18),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }),
  );
  return dome;
}

/**
 * Natural textured terrain plane (NO bare CAD wireframe grids!).
 * Kinds: asphalt | grass | concrete | sand | stone
 */
export function buildTerrainGround(spec = {}) {
  const kind = spec.surface || 'asphalt';
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const rng = createRng(spec.seed ?? 31);

  const palettes = {
    asphalt: { base: '#252c38', lo: 28, hi: 54 },
    concrete: { base: '#596370', lo: 75, hi: 112 },
    grass: { base: '#2f5d34', lo: 34, hi: 76 },
    sand: { base: '#b89f72', lo: 155, hi: 205 },
    stone: { base: '#434a54', lo: 55, hi: 95 },
  };
  const pal = palettes[kind] || palettes.asphalt;
  ctx.fillStyle = spec.color || pal.base;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle organic mottling patches (breaks tiling uniformity!)
  for (let i = 0; i < 48; i++) {
    const x = rng() * 256, y = rng() * 256, r = 18 + rng() * 44;
    const alpha = 0.04 + rng() * 0.08;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // Fine micro-grain
  for (let i = 0; i < 1600; i++) {
    const v = pal.lo + Math.floor(rng() * (pal.hi - pal.lo));
    ctx.fillStyle = kind === 'grass' ? `rgba(${v * 0.6},${v + 18},${v * 0.55},0.35)` : (kind === 'sand' ? `rgba(${v},${v * 0.88},${v * 0.65},0.35)` : `rgba(${v},${v + 2},${v + 5},0.38)`);
    ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  if (kind === 'concrete' || kind === 'stone') {
    ctx.strokeStyle = 'rgba(15,23,42,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 126, 126); ctx.strokeRect(128, 1, 127, 126);
    ctx.strokeRect(1, 128, 126, 127); ctx.strokeRect(128, 128, 127, 127);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  const [rx = 18, ry = 18] = spec.repeat || [18, 18];
  tex.repeat.set(rx, ry);
  const [w = 120, d = 120] = spec.size || [120, 120];
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: tex, roughness: kind === 'asphalt' ? 0.88 : 0.94, metalness: 0.04 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 360° atmospheric rolling hills ring eliminating flat horizon drop-offs.
 */
export function buildHorizonHills(spec = {}) {
  const grp = new THREE.Group();
  const radius = spec.radius ?? 56;
  const baseH = spec.height ?? 11;
  const segs = 96;
  const ringMat = new THREE.MeshBasicMaterial({ color: spec.color || '#1c2b46', side: THREE.DoubleSide, fog: true });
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
 * 360° distant architectural skyline ring with warm glowing window grids!
 * Fills background depth in every camera angle for cities/streets/towns.
 */
export function buildDistantSkyline(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 55);
  const count = spec.count ?? 28;
  const radius = spec.radius ?? 28;
  const minH = spec.minHeight ?? 6;
  const maxH = spec.maxHeight ?? 18;
  const bodyColor = spec.color || '#141e30';

  // Reusable lit-window facade texture
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bodyColor; ctx.fillRect(0, 0, 128, 256);
  const winLit = spec.windowColor || '#fde68a';
  const winCool = spec.windowAltColor || '#7dd3fc';
  for (let row = 0; row < 14; row++) {
    for (let col = 0; col < 6; col++) {
      if (rng() > 0.42) {
        ctx.fillStyle = rng() > 0.25 ? winLit : winCool;
        ctx.globalAlpha = 0.55 + rng() * 0.4;
        ctx.fillRect(10 + col * 19, 12 + row * 17, 10, 9);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  const bMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, emissive: new THREE.Color('#1f2937'), emissiveMap: tex, emissiveIntensity: spec.windowGlow ?? 0.65 });
  const roofMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.92 });

  const skipFront = spec.skipArcDeg; // Optional [minDeg, maxDeg] cutout if needed
  for (let i = 0; i < count; i++) {
    const deg = (i / count) * 360 + (rng() - 0.5) * 6;
    if (skipFront && deg >= skipFront[0] && deg <= skipFront[1]) continue;
    const ang = (deg * Math.PI) / 180;
    const r = radius + (rng() - 0.5) * 6;
    const w = 3.2 + rng() * 4.4;
    const d = 3.0 + rng() * 3.5;
    const h = minH + rng() * (maxH - minH);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [bMat, bMat, roofMat, roofMat, bMat, bMat]);
    m.position.set(Math.cos(ang) * r, h * 0.5, Math.sin(ang) * r);
    m.rotation.y = -ang + Math.PI * 0.5;
    grp.add(m);
  }
  return grp;
}

/**
 * Asphalt roadway strip with concrete sidewalk curbs, dashed centerline & optional crosswalk.
 */
export function buildRoadStrip(spec = {}) {
  const grp = new THREE.Group();
  const L = spec.length ?? 46;
  const W = spec.width ?? 6.2;
  const roadMat = new THREE.MeshStandardMaterial({ color: spec.roadColor || '#1f242e', roughness: 0.88, metalness: 0.05 });
  const curbMat = new THREE.MeshStandardMaterial({ color: spec.curbColor || '#64748b', roughness: 0.9 });
  const lineMat = new THREE.MeshBasicMaterial({ color: spec.stripeColor || '#e2e8f0' });

  const asphalt = new THREE.Mesh(new THREE.BoxGeometry(L, 0.02, W), roadMat);
  asphalt.position.y = 0.01;
  asphalt.receiveShadow = true;
  grp.add(asphalt);

  // Raised concrete curbs & sidewalks on both sides
  for (const sz of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(L, 0.12, 2.2), curbMat);
    sw.position.set(0, 0.06, sz * (W * 0.5 + 1.1));
    sw.receiveShadow = true;
    grp.add(sw);
  }

  // Dashed lane centerline
  for (let x = -L * 0.46; x <= L * 0.46; x += 3.2) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.025, 0.14), lineMat);
    dash.position.set(x, 0.02, 0);
    grp.add(dash);
  }
  return grp;
}

/**
 * Organic low foliage shrub/bush cluster to ground walls, curbs & prop edges naturally.
 */
export function buildShrubCluster(spec = {}) {
  const grp = new THREE.Group();
  const rng = createRng(spec.seed ?? 19);
  const count = spec.count ?? 5;
  const colors = spec.palette || ['#14532d', '#15803d', '#16a34a'];
  for (let i = 0; i < count; i++) {
    const r = (spec.radius ?? 0.46) * (0.65 + rng() * 0.65);
    const mat = new THREE.MeshToonMaterial({ color: colors[i % colors.length] });
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat);
    m.position.set((i - (count - 1) * 0.5) * r * 0.85, r * 0.58, (rng() - 0.5) * r * 0.55);
    m.scale.set(1.15, 0.72 + rng() * 0.25, 1.0);
    m.castShadow = true;
    grp.add(m);
  }
  return grp;
}

/**
 * Soft drifting ambient motes/fireflies/dust specks in 3D volume (living Ghibli/Shinkai atmosphere!).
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
    size: spec.size ?? 0.24,
    transparent: true,
    opacity: spec.opacity ?? 0.62,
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
