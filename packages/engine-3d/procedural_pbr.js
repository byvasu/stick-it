// stick-it v4.0 — Procedural Multi-Octave Noise, Tangent-Space Normal Maps, Roughness Maps,
// Cavity Ambient Occlusion Maps & PMREM HDR Image-Based Lighting (IBL) Generator.
// Eliminates flat "cardboard box" primitives and black unreflected metals across all 3D scenes.

import * as THREE from './vendor/three.module.js';

const _pbrMapCache = new Map();
let _maxAnisotropy = 4;

export function setProceduralMaxAnisotropy(val) {
  _maxAnisotropy = Math.max(1, Math.min(16, val || 4));
}

// -----------------------------------------------------------------------------
// 1. Deterministic Seamless Periodic 2D Gradient Noise, FBM, Ridged & Worley
// -----------------------------------------------------------------------------
function hash2i(ix, iy, seed = 1337) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function grad2i(ix, iy, dx, dy, seed) {
  const ang = hash2i(ix, iy, seed) * Math.PI * 2;
  return Math.cos(ang) * dx + Math.sin(ang) * dy;
}

function quintic(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Tileable 2D Perlin gradient noise over [0, 1) x [0, 1) with integer period (px, py).
 * Returns value in approximately [-1, 1].
 */
export function periodicPerlin2D(u, v, px = 8, py = 8, seed = 17) {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;

  const ix0 = ((x0 % px) + px) % px;
  const iy0 = ((y0 % py) + py) % py;
  const ix1 = (ix0 + 1) % px;
  const iy1 = (iy0 + 1) % py;

  const n00 = grad2i(ix0, iy0, fx, fy, seed);
  const n10 = grad2i(ix1, iy0, fx - 1, fy, seed);
  const n01 = grad2i(ix0, iy1, fx, fy - 1, seed);
  const n11 = grad2i(ix1, iy1, fx - 1, fy - 1, seed);

  const sx = quintic(fx);
  const sy = quintic(fy);
  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy) * 1.4142;
}

/**
 * Seamless Multi-Octave Fractal Brownian Motion (FBM) in [0, 1].
 */
export function fbmPeriodic2D(u, v, basePeriod = 6, octaves = 4, gain = 0.5, seed = 17) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = Math.max(1, Math.round(basePeriod));
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicPerlin2D(u, v, p, p, seed + o * 97);
    norm += amp;
    amp *= gain;
    p *= 2;
  }
  return clamp(0.5 + 0.5 * (sum / Math.max(1e-5, norm)), 0, 1);
}

/**
 * Seamless Ridged Multifractal Noise in [0, 1] (veins, rock cracks, dunes, stucco ridges).
 */
export function ridgedPeriodic2D(u, v, basePeriod = 5, octaves = 4, seed = 53) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = Math.max(1, Math.round(basePeriod));
  for (let o = 0; o < octaves; o++) {
    const n = 1.0 - Math.abs(periodicPerlin2D(u, v, p, p, seed + o * 131));
    sum += amp * n * n;
    norm += amp;
    amp *= 0.52;
    p *= 2;
  }
  return clamp(sum / Math.max(1e-5, norm), 0, 1);
}

/**
 * Seamless Periodic Cellular / Worley Noise for cobblestones, aggregate, pores & masonry.
 */
export function worleyPeriodic2D(u, v, cells = 8, jitter = 0.85, seed = 91) {
  const x = u * cells;
  const y = v * cells;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let f1 = 99.0;
  let f2 = 99.0;
  let cellHash = 0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      const wx = ((nx % cells) + cells) % cells;
      const wy = ((ny % cells) + cells) % cells;
      const px = nx + 0.5 + (hash2i(wx, wy, seed) - 0.5) * jitter;
      const py = ny + 0.5 + (hash2i(wx, wy, seed + 409) - 0.5) * jitter;
      const d = Math.hypot(x - px, y - py);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        cellHash = hash2i(wx, wy, seed + 911);
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return { f1, f2, edge: clamp(f2 - f1, 0, 1), cellHash };
}

function hexToRgb01(hex) {
  const c = new THREE.Color(hex || '#808080');
  return [c.r, c.g, c.b];
}

function mixRgb(a, b, t) {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// -----------------------------------------------------------------------------
// 2. Height -> Sobel Tangent-Space Normal Map + Roughness + Cavity AO Synthesizer
// -----------------------------------------------------------------------------
function createDataTex(data, size, channels, isSrgb, repeat) {
  const fmt = THREE.RGBAFormat;
  const tex = new THREE.DataTexture(data, size, size, fmt, THREE.UnsignedByteType);
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = _maxAnisotropy;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Ensure `geometry.attributes.uv2` exists so Three.js `aoMap` works out of the box on all meshes.
 */
export function ensureUv2(geo) {
  if (geo && geo.attributes && geo.attributes.uv && !geo.attributes.uv2) {
    geo.setAttribute('uv2', geo.attributes.uv);
  }
  return geo;
}

/**
 * Synthesize matched PBR texture set: { map, normalMap, roughnessMap, aoMap }
 * Supported kinds:
 *   asphalt | concrete | sandstone | makrana_marble | brick_wall | plaster_stucco |
 *   cobblestone | wood_planks | brushed_metal | leather | grass | desert_earth | water_ripples | micro_detail
 */
const _repeatCloneCache = new Map();

function withRepeat(base, repeat, key) {
  const rk = `${key}|${repeat[0]}x${repeat[1]}`;
  if (_repeatCloneCache.has(rk)) return _repeatCloneCache.get(rk);
  const out = {};
  for (const [name, tex] of Object.entries(base)) {
    const c = tex.clone(); // shares GPU Source -> uploaded once, only UV transform differs
    c.repeat.set(repeat[0], repeat[1]);
    c.needsUpdate = true;
    out[name] = c;
  }
  _repeatCloneCache.set(rk, out);
  return out;
}

export function buildProceduralPbrMaps(spec = {}) {
  const kind = spec.kind || 'micro_detail';
  const size = spec.texSize || 256;
  const repeat = spec.repeat || [4, 4];
  const seed = spec.seed ?? 37;
  const cacheKey = `${kind}|${size}|${seed}|${spec.colorA || ''}|${spec.colorB || ''}|${spec.grout || ''}|${spec.bumpStrength ?? ''}`;
  if (_pbrMapCache.has(cacheKey)) return withRepeat(_pbrMapCache.get(cacheKey), repeat, cacheKey);

  const N = size * size;
  const heightArr = new Float32Array(N);
  const roughArr = new Float32Array(N);
  const aoArr = new Float32Array(N);
  const albedoRGBA = new Uint8Array(N * 4);

  // Preset base palettes
  const defaults = {
    asphalt: ['#222732', '#353c4a', 1.45, 0.76, 0.96],
    concrete: ['#6b7280', '#4f5663', 1.15, 0.68, 0.94],
    sandstone: ['#c67948', '#964928', 1.55, 0.64, 0.92],
    makrana_marble: ['#fbf9f3', '#dcd5c7', 0.55, 0.16, 0.38],
    brick_wall: ['#9f3e2b', '#74291c', 2.10, 0.66, 0.96],
    plaster_stucco: ['#e7d5b8', '#c8af8a', 0.95, 0.62, 0.90],
    cobblestone: ['#4e5663', '#2d333d', 2.40, 0.55, 0.95],
    wood_planks: ['#784b31', '#4d2d1b', 1.35, 0.42, 0.78],
    brushed_metal: ['#94a3b8', '#64748b', 0.65, 0.16, 0.38],
    leather: ['#261c18', '#150f0c', 0.85, 0.30, 0.60],
    grass: ['#2b5e2e', '#487d36', 1.30, 0.72, 0.96],
    desert_earth: ['#7d6b53', '#564736', 1.50, 0.78, 0.98],
    water_ripples: ['#0d5c8c', '#1884b5', 1.20, 0.06, 0.22],
    micro_detail: ['#cbd5e1', '#94a3b8', 0.65, 0.42, 0.76],
  };
  const [defA, defB, defBump, rMinDef, rMaxDef] = defaults[kind] || defaults.micro_detail;
  const colA = hexToRgb01(spec.colorA || spec.color || defA);
  const colB = hexToRgb01(spec.colorB || defB);
  const groutCol = hexToRgb01(spec.grout || '#2a2723');
  const bumpStrength = spec.bumpStrength ?? defBump;
  const rMin = spec.roughnessMin ?? rMinDef;
  const rMax = spec.roughnessMax ?? rMaxDef;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      let h = 0.5;
      let r = 0.7;
      let cav = 1.0;
      let rgb = colA;

      if (kind === 'asphalt') {
        const macro = fbmPeriodic2D(u, v, 4, 4, 0.55, seed);
        const grit = fbmPeriodic2D(u, v, 24, 3, 0.6, seed + 19);
        const pebble = worleyPeriodic2D(u, v, 28, 0.9, seed + 41);
        const stoneBit = clamp(1.0 - pebble.f1 * 1.6, 0, 1);
        const crack = ridgedPeriodic2D(u, v, 5, 3, seed + 83);
        const crackMask = crack > 0.88 ? (crack - 0.88) * 6.5 : 0;
        h = clamp(0.45 * grit + 0.35 * stoneBit + 0.20 * macro - crackMask * 0.55, 0, 1);
        r = clamp(lerp(rMin, rMax, 0.65 * (1 - macro * 0.5) + 0.35 * grit), 0.2, 1.0);
        cav = clamp(1.0 - crackMask * 0.65 - (1 - stoneBit) * 0.14, 0.25, 1.0);
        rgb = mixRgb(colA, colB, clamp(macro * 0.6 + stoneBit * 0.45 - crackMask * 0.5, 0, 1));
      } else if (kind === 'brick_wall' || kind === 'sandstone') {
        const rows = kind === 'brick_wall' ? 8 : 5;
        const cols = kind === 'brick_wall' ? 4 : 3;
        const rowIdx = Math.floor(v * rows);
        const rowFrac = (v * rows) - rowIdx;
        const colShift = (rowIdx % 2) * 0.5;
        const uShift = (u * cols + colShift);
        const colIdx = Math.floor(uShift);
        const colFrac = uShift - colIdx;
        const mortarW = kind === 'brick_wall' ? 0.075 : 0.045;
        const mortarH = kind === 'brick_wall' ? 0.11 : 0.06;
        const edgeX = Math.min(colFrac, 1 - colFrac);
        const edgeY = Math.min(rowFrac, 1 - rowFrac);
        const inMortar = edgeX < mortarW || edgeY < mortarH;
        const bevel = clamp(Math.min(edgeX / (mortarW * 1.8), edgeY / (mortarH * 1.8)), 0, 1);
        const blockTone = hash2i(((colIdx % cols) + cols) % cols, rowIdx % rows, seed + 11);
        const grain = fbmPeriodic2D(u, v, 10, 4, 0.55, seed + 29);
        const strata = fbmPeriodic2D(u * 0.5, v * 2.0, 6, 3, 0.5, seed + 71);
        if (inMortar) {
          h = 0.08 + grain * 0.12;
          r = 0.95;
          cav = 0.38;
          rgb = mixRgb(groutCol, colB, 0.2);
        } else {
          h = clamp(0.32 + bevel * 0.42 + grain * 0.18 + strata * 0.12, 0, 1);
          r = lerp(rMin, rMax, grain * 0.7 + (1 - bevel) * 0.3);
          cav = clamp(0.55 + bevel * 0.45, 0.35, 1.0);
          rgb = mixRgb(colA, colB, clamp(blockTone * 0.45 + grain * 0.35 + (1 - strata) * 0.2, 0, 1));
        }
      } else if (kind === 'makrana_marble') {
        const warp = fbmPeriodic2D(u, v, 3, 4, 0.55, seed);
        const veinRaw = Math.sin((u * 3.0 + v * 2.0 + warp * 1.65) * Math.PI * 2);
        const vein = Math.pow(1.0 - Math.abs(veinRaw), 5.0);
        const fine = fbmPeriodic2D(u, v, 12, 3, 0.5, seed + 55);
        h = clamp(0.75 - vein * 0.18 + fine * 0.08, 0, 1);
        r = clamp(lerp(rMin, rMax, vein * 0.65 + fine * 0.35), 0.08, 1.0);
        cav = clamp(1.0 - vein * 0.16, 0.65, 1.0);
        rgb = mixRgb(colA, colB, clamp(vein * 0.82 + (1 - fine) * 0.14, 0, 1));
      } else if (kind === 'cobblestone') {
        const w = worleyPeriodic2D(u, v, 8, 0.82, seed);
        const stoneMask = clamp(w.edge * 3.4, 0, 1);
        const grain = fbmPeriodic2D(u, v, 16, 3, 0.5, seed + 61);
        h = clamp(stoneMask * (0.65 + grain * 0.35), 0, 1);
        r = lerp(rMax, rMin, stoneMask * (1 - grain * 0.4));
        cav = clamp(0.32 + stoneMask * 0.68, 0.28, 1.0);
        rgb = stoneMask < 0.24 ? groutCol : mixRgb(colA, colB, clamp(w.cellHash * 0.65 + grain * 0.35, 0, 1));
      } else if (kind === 'wood_planks') {
        const planks = 4;
        const pIdx = Math.floor(v * planks);
        const pFrac = v * planks - pIdx;
        const gap = Math.min(pFrac, 1 - pFrac) < 0.035;
        const warp = fbmPeriodic2D(u, v, 4, 3, 0.5, seed + pIdx * 13);
        const rings = 0.5 + 0.5 * Math.sin((v * 26 + warp * 5.2) * Math.PI * 2);
        const fiber = fbmPeriodic2D(u * 0.25, v, 16, 3, 0.55, seed + 99);
        h = gap ? 0.05 : clamp(0.55 + rings * 0.25 + fiber * 0.2, 0, 1);
        r = gap ? 0.96 : lerp(rMin, rMax, (1 - rings) * 0.6 + fiber * 0.4);
        cav = gap ? 0.30 : clamp(0.78 + rings * 0.22, 0.3, 1.0);
        rgb = gap ? [0.12, 0.07, 0.04] : mixRgb(colA, colB, clamp(rings * 0.55 + (pIdx % 2) * 0.2 + fiber * 0.25, 0, 1));
      } else if (kind === 'brushed_metal') {
        const streak = fbmPeriodic2D(u * 0.15, v * 2.5, 16, 3, 0.6, seed);
        const sheen = fbmPeriodic2D(u, v, 4, 2, 0.5, seed + 33);
        h = clamp(0.45 + streak * 0.45, 0, 1);
        r = clamp(lerp(rMin, rMax, (1 - streak) * 0.65 + sheen * 0.35), 0.06, 1.0);
        cav = clamp(0.86 + streak * 0.14, 0.6, 1.0);
        rgb = mixRgb(colA, colB, clamp((1 - streak) * 0.5 + sheen * 0.3, 0, 1));
      } else if (kind === 'leather') {
        const pores = worleyPeriodic2D(u, v, 22, 0.9, seed);
        const grain = fbmPeriodic2D(u, v, 8, 3, 0.5, seed + 23);
        const cellDome = clamp(1.0 - pores.f1 * 1.45, 0, 1);
        h = clamp(0.35 + cellDome * 0.48 + grain * 0.17, 0, 1);
        r = lerp(rMax, rMin, cellDome * 0.75);
        cav = clamp(0.55 + cellDome * 0.45, 0.4, 1.0);
        rgb = mixRgb(colB, colA, clamp(cellDome * 0.65 + grain * 0.35, 0, 1));
      } else if (kind === 'grass' || kind === 'desert_earth') {
        const macro = fbmPeriodic2D(u, v, 3, 4, 0.55, seed);
        const tuft = ridgedPeriodic2D(u, v, 14, 3, seed + 47);
        const detail = fbmPeriodic2D(u, v, 22, 3, 0.55, seed + 89);
        h = clamp(0.30 * macro + 0.42 * tuft + 0.28 * detail, 0, 1);
        r = lerp(rMin, rMax, 1.0 - tuft * 0.45);
        cav = clamp(0.58 + h * 0.42, 0.4, 1.0);
        rgb = mixRgb(colA, colB, clamp(macro * 0.55 + tuft * 0.30 + detail * 0.15, 0, 1));
      } else if (kind === 'water_ripples') {
        const w1 = fbmPeriodic2D(u, v, 8, 4, 0.55, seed);
        const w2 = ridgedPeriodic2D(u + 0.2, v * 1.5, 10, 3, seed + 77);
        h = clamp(0.5 * w1 + 0.5 * w2, 0, 1);
        r = lerp(rMin, rMax, 1 - w2 * 0.7);
        cav = 0.92 + h * 0.08;
        rgb = mixRgb(colA, colB, clamp(w2 * 0.65 + w1 * 0.35, 0, 1));
      } else {
        // concrete / plaster_stucco / micro_detail
        const macro = fbmPeriodic2D(u, v, 4, 4, 0.52, seed);
        const fine = fbmPeriodic2D(u, v, 16, 3, 0.55, seed + 31);
        const pits = worleyPeriodic2D(u, v, 16, 0.9, seed + 73);
        const pitDip = pits.f1 < 0.14 ? (0.14 - pits.f1) * 3.0 : 0;
        h = clamp(0.52 * macro + 0.48 * fine - pitDip, 0, 1);
        r = lerp(rMin, rMax, 0.55 * fine + 0.45 * (1 - macro));
        cav = clamp(0.72 + h * 0.28 - pitDip * 0.45, 0.35, 1.0);
        rgb = mixRgb(colA, colB, clamp(macro * 0.55 + fine * 0.30 + pitDip * 0.2, 0, 1));
      }

      heightArr[idx] = h;
      roughArr[idx] = r;
      aoArr[idx] = cav;

      // Subtle cavity self-shadowing in diffuse crevices for extra tactile richness
      const aoTint = 0.72 + 0.28 * cav;
      const o4 = idx * 4;
      albedoRGBA[o4] = Math.round(clamp(rgb[0] * aoTint, 0, 1) * 255);
      albedoRGBA[o4 + 1] = Math.round(clamp(rgb[1] * aoTint, 0, 1) * 255);
      albedoRGBA[o4 + 2] = Math.round(clamp(rgb[2] * aoTint, 0, 1) * 255);
      albedoRGBA[o4 + 3] = 255;
    }
  }

  // Compute Tangent-Space Normal Map + Neighbor-Horizon Ambient Occlusion via 3x3 periodic Sobel filter!
  const normalRGBA = new Uint8Array(N * 4);
  const roughRGBA = new Uint8Array(N * 4);
  const aoRGBA = new Uint8Array(N * 4);
  const atH = (x, y) => heightArr[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const tl = atH(x - 1, y - 1), tc = atH(x, y - 1), tr = atH(x + 1, y - 1);
      const ml = atH(x - 1, y), mc = atH(x, y), mr = atH(x + 1, y);
      const bl = atH(x - 1, y + 1), bc = atH(x, y + 1), br = atH(x + 1, y + 1);

      const dX = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) * bumpStrength;
      const dY = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) * bumpStrength;
      const invLen = 1.0 / Math.hypot(dX, dY, 1.0);
      const nx = -dX * invLen;
      const ny = -dY * invLen;
      const nz = 1.0 * invLen;

      const meanNbr = (tl + tc + tr + ml + mr + bl + bc + br) * 0.125;
      const horizonOcc = clamp(aoArr[idx] - Math.max(0, meanNbr - mc) * 1.85, 0.20, 1.0);

      const o4 = idx * 4;
      normalRGBA[o4] = Math.round((nx * 0.5 + 0.5) * 255);
      normalRGBA[o4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalRGBA[o4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalRGBA[o4 + 3] = 255;

      const rv = Math.round(clamp(roughArr[idx], 0.04, 1.0) * 255);
      roughRGBA[o4] = rv; roughRGBA[o4 + 1] = rv; roughRGBA[o4 + 2] = rv; roughRGBA[o4 + 3] = 255;

      const av = Math.round(horizonOcc * 255);
      aoRGBA[o4] = av; aoRGBA[o4 + 1] = av; aoRGBA[o4 + 2] = av; aoRGBA[o4 + 3] = 255;
    }
  }

  const out = {
    map: createDataTex(albedoRGBA, size, 4, true, [1, 1]),
    normalMap: createDataTex(normalRGBA, size, 4, false, [1, 1]),
    roughnessMap: createDataTex(roughRGBA, size, 4, false, [1, 1]),
    aoMap: createDataTex(aoRGBA, size, 4, false, [1, 1]),
  };
  _pbrMapCache.set(cacheKey, out);
  return withRepeat(out, repeat, cacheKey);
}

/**
 * Automatically infer rich procedural PBR material from a declarative node spec
 * so raw boxes/cylinders/extrusions never render as flat dead plastic.
 */
export function inferPbrSurfaceKind(spec = {}) {
  if (spec.surface) return typeof spec.surface === 'string' ? { kind: spec.surface } : spec.surface;
  const c = new THREE.Color(spec.color || '#cbd5e1');
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const [w = 1, h = 1, d = 1] = spec.size || [1, 1, 1];
  const maxDim = Math.max(w, h, d);
  const rep = [Math.max(1, Math.round(Math.max(w, d) / 2.8)), Math.max(1, Math.round(h / 2.8))];

  // Warm terracotta / red-brown -> sandstone or brick masonry!
  if (hsl.h >= 0.01 && hsl.h <= 0.11 && hsl.s > 0.28 && hsl.l < 0.68 && maxDim >= 2.2) {
    return { kind: maxDim >= 8 ? 'sandstone' : 'brick_wall', colorA: spec.color, colorB: '#' + c.clone().multiplyScalar(0.76).getHexString(), repeat: rep };
  }
  // Ivory / cream architectural marble or stucco
  if (hsl.l > 0.82 && hsl.s < 0.28 && maxDim >= 2.5) {
    return { kind: 'makrana_marble', colorA: spec.color, colorB: '#' + c.clone().multiplyScalar(0.88).getHexString(), repeat: rep };
  }
  // Warm cream/sand plaster buildings
  if (hsl.h >= 0.06 && hsl.h <= 0.14 && hsl.l >= 0.55 && maxDim >= 2.5) {
    return { kind: 'plaster_stucco', colorA: spec.color, colorB: '#' + c.clone().multiplyScalar(0.84).getHexString(), repeat: rep };
  }
  // Foliage greens
  if (hsl.h >= 0.22 && hsl.h <= 0.44 && hsl.s > 0.22) {
    return { kind: 'grass', colorA: spec.color, colorB: '#' + c.clone().multiplyScalar(0.78).getHexString(), repeat: [3, 3], bumpStrength: 0.9 };
  }
  // Dark asphalt / slate / structural concrete
  if (hsl.s < 0.20 && maxDim >= 2.0) {
    return { kind: hsl.l < 0.24 ? 'asphalt' : 'concrete', colorA: spec.color, colorB: '#' + c.clone().multiplyScalar(0.82).getHexString(), repeat: rep };
  }
  // Default subtle tactile micro-surface normal/roughness variation
  return {
    kind: 'micro_detail',
    colorA: spec.color || '#cbd5e1',
    colorB: '#' + c.clone().multiplyScalar(0.88).getHexString(),
    repeat: rep,
    bumpStrength: 0.45,
  };
}

/**
 * Create an industry-standard Three.js PBR material (`MeshStandardMaterial` or `MeshPhysicalMaterial`)
 * complete with `map`, `normalMap`, `roughnessMap`, `aoMap`, optional `clearcoat`, and HDR emissive support.
 */
export function createIndustryPbrMaterial(spec = {}, defaultColor = '#cbd5e1') {
  if (spec.glass) {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.color || '#bae6fd'),
      transparent: true,
      opacity: spec.opacity ?? 0.36,
      roughness: spec.roughness ?? 0.06,
      metalness: spec.metalness ?? 0.12,
      ior: 1.5,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
  }

  const explicitSurface = !!spec.surface && !(typeof spec.surface === 'object' && !spec.surface.colorA);
  let surfSpec = spec.noProceduralMaps ? null : inferPbrSurfaceKind({ ...spec, color: spec.color || defaultColor });
  // Inferred surfaces use ONE neutral grayscale map set per kind, tinted by material.color
  // (keeps texture generation to ~13 map sets per scene instead of one per color/size!).
  const tintMode = !!surfSpec && !(explicitSurface && typeof spec.surface === 'object' && spec.surface.colorA);
  if (surfSpec && tintMode) {
    surfSpec = { ...surfSpec, colorA: '#ffffff', colorB: '#cfcfcf', grout: '#5a5a5a', seed: 37 };
  }
  const maps = surfSpec ? buildProceduralPbrMaps(surfSpec) : null;
  const isClearcoat = !!(spec.clearcoat || (spec.metalness ?? 0) > 0.45 && (spec.roughness ?? 0.5) < 0.32);

  const baseOpts = {
    color: (maps && !tintMode) ? new THREE.Color(0xffffff) : new THREE.Color(spec.color || defaultColor),
    roughness: spec.roughness ?? (maps ? 0.88 : 0.52),
    metalness: spec.metalness ?? 0.08,
    envMapIntensity: spec.envMapIntensity ?? 1.0,
  };
  if (spec.emissive) {
    baseOpts.emissive = new THREE.Color(spec.emissive);
    baseOpts.emissiveIntensity = spec.emissiveIntensity ?? 1.45; // >1.0 triggers true HDR post-process bloom!
  }
  if (maps) {
    baseOpts.map = maps.map;
    baseOpts.normalMap = maps.normalMap;
    const ns = spec.normalScale ?? 0.85;
    baseOpts.normalScale = new THREE.Vector2(ns, ns);
    baseOpts.roughnessMap = maps.roughnessMap;
    baseOpts.aoMap = maps.aoMap;
    baseOpts.aoMapIntensity = spec.aoIntensity ?? 0.85;
  }
  if ((spec.opacity ?? 1) < 1) {
    baseOpts.transparent = true;
    baseOpts.opacity = spec.opacity;
  }
  if (spec.doubleSide) baseOpts.side = THREE.DoubleSide;

  if (isClearcoat) {
    return new THREE.MeshPhysicalMaterial({
      ...baseOpts,
      clearcoat: spec.clearcoat ?? 0.85,
      clearcoatRoughness: spec.clearcoatRoughness ?? 0.10,
    });
  }
  return new THREE.MeshStandardMaterial(baseOpts);
}

// -----------------------------------------------------------------------------
// 3. Procedural PMREM HDR Image-Based Lighting (IBL) Environment Map
// -----------------------------------------------------------------------------
export function buildProceduralIBL(renderer, stageSpec = {}) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const envScene = new THREE.Scene();
  const sd = stageSpec.skyDome || {};
  const topCol = new THREE.Color(sd.top || '#102044');
  const midCol = new THREE.Color(sd.mid || '#2e4a7d');
  const horCol = new THREE.Color(sd.horizon || '#d98258');
  const gndCol = new THREE.Color(sd.bottom || '#242736');

  // Smooth HDR spherical sky + ground bounce shader so metals & clearcoats reflect rich sky/horizon!
  const skyGeo = new THREE.SphereGeometry(40, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: topCol },
      uMid: { value: midCol },
      uHor: { value: horCol },
      uGnd: { value: gndCol },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHor;
      uniform vec3 uGnd;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col;
        if (y >= 0.0) {
          vec3 lo = mix(uHor * 1.45, uMid * 1.15, smoothstep(0.0, 0.35, y));
          col = mix(lo, uTop * 1.05, smoothstep(0.30, 0.95, y));
        } else {
          col = mix(uHor * 0.85, uGnd * 0.65, smoothstep(0.0, 0.55, -y));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Add bright HDR sun/key reflection disc aligned with primary directional light!
  const dirLight = (stageSpec.lights || []).find((l) => l.type === 'directional') || { pos: [18, 28, 16], color: '#fff3d6' };
  const sunDir = new THREE.Vector3(...(dirLight.pos || [18, 28, 16])).normalize().multiplyScalar(32);
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(dirLight.color || '#fff3d6').multiplyScalar(8.5) }),
  );
  sunDisc.position.copy(sunDir);
  envScene.add(sunDisc);

  // Subtle studio softbox fill cards for crisp chrome specular highlights from every camera angle
  for (const [px, py, pz, mult] of [[-24, 14, -18, 1.9], [20, 10, -22, 1.6], [0, 26, 18, 1.7]]) {
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 7),
      new THREE.MeshBasicMaterial({ color: midCol.clone().lerp(new THREE.Color('#ffffff'), 0.55).multiplyScalar(mult), side: THREE.DoubleSide }),
    );
    card.position.set(px, py, pz);
    card.lookAt(0, 0, 0);
    envScene.add(card);
  }

  const rt = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  skyGeo.dispose();
  skyMat.dispose();
  return rt;
}
