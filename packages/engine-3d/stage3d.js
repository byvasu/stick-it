// stick-it v3.3 — Unified Single-Source-of-Truth Three.js 3D Stage, Rapier3D physics pre-bake,
// 6-DOF vehicle trajectories, mounted riders, articulated bridges, volumetric explosion/spark VFX,
// dynamic shadow-camera tracking, NLE multi-cam rig & automated continuity/contact/180° QA.

import * as THREE from './vendor/three.module.js';
import {
  VerletChain3D,
  buildArcLengthTable3D,
  clamp,
  compileTrajectoryChain,
  createRng,
  dist3,
  ease,
  findActiveTrajectorySegment,
  focalLengthToFovDeg,
  lerp,
  lerp3,
  sampleSplineConstSpeed3D,
  sampleTrajectoryChain,
} from './physics3d.js';
import { applyPose3D, buildStickRig3D, createOutlineMaterial, createToonMaterial } from './rig3d.js';
import { auditContacts, check180Rule, extractAudioCuts, resolveEditShot } from './continuity.js';
import { auditFrustum, evalShotTransition, flattenActsToEdit, projectWorldToScreen, solveDollyZoomFovDeg } from './sequencer.js';
import { buildCompoundAsset } from './asset_builder3d.js';
import { buildEnvNode, buildPaintedSkyDome, createSoftGlowSpriteTexture } from './env_dresser3d.js';
import { prebakeFootLockedGait3D, resolvePropOwnerAt, sampleGait3D } from './locomotion3d.js';
import { auditCameraOcclusion, auditFootSlide, auditGroundContact, auditInterpenetration, makeAABB } from './collision3d.js';
import { buildProceduralIBL, buildProceduralPbrMaps, createIndustryPbrMaterial, ensureUv2, setProceduralMaxAnisotropy } from './procedural_pbr.js';
import { StickItPostComposer } from './postfx3d.js';
import { resolveVisuals } from '../engine/visuals.js';
import { PlanarReflections } from './reflections.js';

const VOLUMETRIC_FIREBALL_VERT = `
  uniform float uTime;
  uniform float uDisplace;
  varying float vNoise;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  float triNoise3(vec3 p) {
    return sin(p.x * 2.1 + uTime * 3.4) * cos(p.y * 2.3 - uTime * 4.1) * sin(p.z * 2.2 + uTime * 2.9);
  }

  float fbmFire(vec3 p) {
    float s = 0.0;
    s += 0.52 * triNoise3(p * 1.4);
    s += 0.28 * triNoise3(p * 2.9 + vec3(1.7, -2.3, 0.9));
    s += 0.14 * triNoise3(p * 5.8 + vec3(-3.1, 1.4, 2.7));
    s += 0.06 * triNoise3(p * 11.2);
    return clamp(0.5 + 0.62 * s, 0.0, 1.0);
  }

  void main() {
    float n = fbmFire(normal * 1.65 + vec3(0.0, -uTime * 0.9, 0.0));
    vNoise = n;
    vec3 displaced = position + normal * ((n - 0.32) * uDisplace);
    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const VOLUMETRIC_FIREBALL_FRAG = `
  precision highp float;
  uniform float uHeat;
  uniform float uOpacity;
  varying float vNoise;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    float fres = clamp(dot(normalize(vNormalView), normalize(vViewDir)), 0.0, 1.0);
    // Crevices (low vNoise) & core center stay white-hot HDR; outer billowing ridges cool into dark soot crust!
    float temp = clamp((1.0 - vNoise * 0.85) * (0.55 + 0.65 * fres) * uHeat, 0.0, 1.6);

    vec3 soot    = vec3(0.05, 0.045, 0.045);
    vec3 crimson = vec3(0.85, 0.12, 0.03);
    vec3 orange  = vec3(3.20, 0.85, 0.12);
    vec3 whiteHot = vec3(7.50, 5.80, 2.40); // Triggers gorgeous natural HDR bloom!

    vec3 col = mix(soot, crimson, smoothstep(0.08, 0.36, temp));
    col = mix(col, orange, smoothstep(0.34, 0.74, temp));
    col = mix(col, whiteHot, smoothstep(0.76, 1.28, temp));

    float alpha = clamp(smoothstep(0.04, 0.35, fres + (1.0 - vNoise) * 0.35) * uOpacity, 0.0, 1.0);
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

function evalCurveScalar(val, u) {
  if (val == null) return 0;
  if (typeof val === 'number') return val;
  if (Array.isArray(val)) {
    if (val.length === 1) return val[0];
    if (val.length === 2) return lerp(val[0], val[1], ease('sine_in_out', u));
    if (val.length === 3) {
      return u < 0.5
        ? lerp(val[0], val[1], ease('sine_in_out', u * 2))
        : lerp(val[1], val[2], ease('sine_in_out', (u - 0.5) * 2));
    }
    const s = clamp(u, 0, 1) * (val.length - 1);
    const idx = Math.min(val.length - 2, Math.floor(s));
    return lerp(val[idx], val[idx + 1], s - idx);
  }
  return 0;
}

function evalKeyframesDeg(keyframes = [], t = 0) {
  if (!keyframes.length) return 0;
  if (t <= keyframes[0].t) return keyframes[0].deg ?? 0;
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i], b = keyframes[i + 1];
    if (t >= a.t && t <= b.t) {
      const u = (t - a.t) / Math.max(1e-4, b.t - a.t);
      return lerp(a.deg ?? 0, b.deg ?? 0, ease(b.ease || 'cubic_in_out', u));
    }
  }
  return keyframes[keyframes.length - 1].deg ?? 0;
}

function wrapAngleRad(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function makeProceduralTexture(spec) {
  if (!spec) return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const k = spec.kind || 'checker';
  if (k === 'checker') {
    const a = spec.colorA || '#e2e8f0', b = spec.colorB || '#334155';
    ctx.fillStyle = a; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = b; ctx.fillRect(0, 0, 128, 128); ctx.fillRect(128, 128, 128, 128);
  } else if (k === 'stripes' || k === 'stripes_horizontal') {
    ctx.fillStyle = spec.colorA || '#14532d'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = spec.colorB || '#166534';
    if (k === 'stripes') ctx.fillRect(0, 0, 128, 256); else ctx.fillRect(0, 0, 256, 128);
  } else if (k === 'grid') {
    ctx.fillStyle = spec.bg || '#0b1222'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = spec.line || '#38bdf8'; ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 252);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  const [rx = 8, ry = 8] = spec.repeat || [8, 8];
  tex.repeat.set(rx, ry);
  return tex;
}

function build3DNode(spec, matsCache, articulatedList = null, usePbrDefault = true) {
  const compound = buildCompoundAsset(spec);
  if (compound) {
    if (spec.hingeAnim && articulatedList) articulatedList.push({ obj: compound, anim: spec.hingeAnim });
    return compound;
  }

  const isToonMode = !usePbrDefault || !!spec.toon;
  const matKey = JSON.stringify([
    isToonMode, spec.color, spec.emissive, spec.emissiveIntensity, spec.flat, spec.opacity,
    spec.surface, spec.size, spec.texture, spec.roughness, spec.metalness, spec.normalScale,
    spec.aoIntensity, spec.envMapIntensity, spec.noProceduralMaps, spec.glass, spec.doubleSide,
    spec.clearcoat, spec.clearcoatRoughness,
  ]);
  let mat = matsCache.get(matKey);
  if (!mat) {
    const tex = makeProceduralTexture(spec.texture);
    if (spec.flat) {
      if (tex) tex.colorSpace = THREE.SRGBColorSpace;
      const bOpts = { color: tex ? 0xffffff : (spec.color || '#ffffff'), transparent: (spec.opacity ?? 1) < 1, opacity: spec.opacity ?? 1, side: spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide };
      if (tex) bOpts.map = tex;
      mat = new THREE.MeshBasicMaterial(bOpts);
    } else if (tex) {
      tex.colorSpace = THREE.SRGBColorSpace;
      mat = isToonMode
        ? createToonMaterial('#ffffff', spec.emissive || null)
        : createIndustryPbrMaterial({
          roughness: 0.78,
          metalness: 0.05,
          normalScale: 0.45,
          ...spec,
          color: '#ffffff',
          surface: spec.surface || { kind: 'plaster_stucco', repeat: spec.texture.repeat || [4, 4] },
        });
      mat.map = tex;
      if ((spec.opacity ?? 1) < 1) { mat.transparent = true; mat.opacity = spec.opacity; }
    } else if (isToonMode) {
      mat = createToonMaterial(spec.color || '#cbd5e1', spec.emissive || null);
      if ((spec.opacity ?? 1) < 1) { mat.transparent = true; mat.opacity = spec.opacity; }
    } else {
      mat = createIndustryPbrMaterial(spec, '#cbd5e1');
    }
    matsCache.set(matKey, mat);
  }
  const outlineMat = spec.outline ? createOutlineMaterial(spec.outlineColor || '#070a12', spec.outlineThickness ?? 0.022) : null;

  let obj = null;
  switch (spec.type) {
    case 'box': {
      const [w = 1, h = 1, d = 1] = spec.size || [1, 1, 1];
      obj = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      break;
    }
    case 'sphere': {
      obj = new THREE.Mesh(new THREE.SphereGeometry(spec.radius ?? 0.5, spec.wSegs ?? 18, spec.hSegs ?? 14), mat);
      break;
    }
    case 'cylinder': {
      obj = new THREE.Mesh(new THREE.CylinderGeometry(spec.rTop ?? 0.2, spec.rBot ?? 0.2, spec.height ?? 1, spec.segs ?? 14), mat);
      break;
    }
    case 'capsule': {
      obj = new THREE.Mesh(new THREE.CapsuleGeometry(spec.radius ?? 0.12, spec.length ?? 0.8, 6, 10), mat);
      break;
    }
    case 'cone': {
      obj = new THREE.Mesh(new THREE.ConeGeometry(spec.radius ?? 0.5, spec.height ?? 1, spec.segs ?? 16), mat);
      break;
    }
    case 'torus': {
      obj = new THREE.Mesh(new THREE.TorusGeometry(spec.radius ?? 2, spec.tube ?? 0.08, 10, spec.radialSegs ?? 48, spec.arc ?? Math.PI * 2), mat);
      break;
    }
    case 'plane': {
      const [w = 20, d = 20] = spec.size || [20, 20];
      obj = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      if (spec.horizontal !== false) obj.rotation.x = -Math.PI / 2;
      break;
    }
    case 'ring': {
      obj = new THREE.Mesh(new THREE.RingGeometry(spec.rInner ?? 0.8, spec.rOuter ?? 1.0, spec.segs ?? 48), mat);
      if (spec.horizontal !== false) obj.rotation.x = -Math.PI / 2;
      break;
    }
    case 'extrude_poly': {
      const pts = spec.points || [[0, 0], [1, 0], [0.5, 1]];
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
      shape.closePath();
      const holeSpecs = spec.holes || [];
      for (const hPts of holeSpecs) {
        if (!hPts || hPts.length < 3) continue;
        const hp = new THREE.Path();
        hp.moveTo(hPts[0][0], hPts[0][1]);
        for (let i = 1; i < hPts.length; i++) hp.lineTo(hPts[i][0], hPts[i][1]);
        hp.closePath();
        shape.holes.push(hp);
      }
      obj = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: spec.depth ?? 0.3, bevelEnabled: !!spec.bevel, bevelThickness: spec.bevelSize ?? 0.05, bevelSize: spec.bevelSize ?? 0.05 }), mat);
      break;
    }
    case 'tube_path': {
      const pts = (spec.points || [[0, 0, 0], [2, 2, 0], [4, 0, 0]]).map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(pts);
      obj = new THREE.Mesh(new THREE.TubeGeometry(curve, spec.segs ?? 32, spec.radius ?? 0.08, 8, !!spec.closed), mat);
      break;
    }
    case 'lathe': {
      const prof = (spec.profile || [[0, 0], [0.5, 0.2], [0.3, 1.0]]).map((p) => new THREE.Vector2(p[0], p[1]));
      obj = new THREE.Mesh(new THREE.LatheGeometry(prof, spec.segs ?? 20), mat);
      break;
    }
    case 'group': {
      obj = new THREE.Group();
      for (const ch of spec.children || []) obj.add(build3DNode(ch, matsCache, articulatedList, usePbrDefault));
      break;
    }
    case 'instanced_crowd': {
      const count = spec.count ?? 240;
      const rng = createRng(spec.seed ?? 77);
      const geo = new THREE.CylinderGeometry(0.18, 0.22, 0.85, 6);
      const instMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const im = new THREE.InstancedMesh(geo, instMat, count);
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      const palette = spec.palette || ['#3b82f6', '#ef4444', '#f59e0b', '#e2e8f0', '#22c55e', '#a855f7'];
      const tiers = spec.tiers ?? 4;
      const rBase = spec.radius ?? 26;
      for (let i = 0; i < count; i++) {
        const tier = i % tiers;
        const ang = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.04;
        const r = rBase + tier * (spec.tierSpacing ?? 1.4) + (rng() - 0.5) * 0.4;
        const y = (spec.baseY ?? 1.2) + tier * (spec.tierHeight ?? 1.15);
        dummy.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
        dummy.scale.setScalar(0.85 + rng() * 0.35);
        dummy.rotation.y = -ang;
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        col.set(palette[Math.floor(rng() * palette.length)]);
        im.setColorAt(i, col);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.userData = { isCrowd: true, tierHeight: spec.tierHeight ?? 1.15 };
      return im;
    }
    default:
      obj = new THREE.Group();
  }

  if (obj.isMesh && obj.geometry) {
    ensureUv2(obj.geometry);
  }
  if (outlineMat && obj.isMesh) {
    obj.add(new THREE.Mesh(obj.geometry, outlineMat));
  }
  if (obj.isMesh) {
    obj.castShadow = spec.castShadow !== false;
    obj.receiveShadow = spec.receiveShadow !== false;
  }
  if (spec.pos) obj.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
  if (spec.rotDeg) obj.rotation.set((spec.rotDeg[0] * Math.PI) / 180, (spec.rotDeg[1] * Math.PI) / 180, (spec.rotDeg[2] * Math.PI) / 180);
  if (spec.scale) {
    if (Array.isArray(spec.scale)) obj.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
    else obj.scale.setScalar(spec.scale);
  }
  if (spec.hingeAnim && articulatedList) {
    articulatedList.push({ obj, anim: spec.hingeAnim });
  }
  return obj;
}

export class StickIt3DEngine {
  constructor(canvas, sceneSpec) {
    this.canvas = canvas;
    this.spec = sceneSpec;
    this.w = sceneSpec.meta?.width || 1280;
    this.h = sceneSpec.meta?.height || 720;
    this.fps = sceneSpec.meta?.fps || 24;
    this.durationSec = sceneSpec.meta?.durationSec || 10;
    this.totalFrames = Math.max(1, Math.round(this.durationSec * this.fps));

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(this.w, this.h, false);
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.look = resolveVisuals(sceneSpec, true);
    this.reflections = new PlanarReflections(this.w, this.h);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = sceneSpec.stage?.exposure ?? 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    setProceduralMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    this.usePbrDefault = sceneSpec.stage?.style !== 'toon';
    this.scene = new THREE.Scene();
    const bg = sceneSpec.stage?.background || '#0a1222';
    this.scene.background = new THREE.Color(bg);
    const stage = sceneSpec.stage || {};
    const volume = this.look.fog && stage.postProcessing?.enabled !== false;
    if (!volume && stage.fog && sceneSpec.visuals?.fog !== false) {
      this.scene.fog = new THREE.FogExp2(sceneSpec.stage.fog.color || bg, sceneSpec.stage.fog.density ?? 0.012);
    }

    // Generate real PMREM HDR Sky/Studio IBL Environment so chrome, clearcoat paint, water & glass reflect richly!
    this.iblTarget = buildProceduralIBL(this.renderer, sceneSpec.stage || {});
    this.scene.environment = this.iblTarget.texture;
    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = sceneSpec.stage?.envIntensity ?? 0.95;
    }

    // Initialize Multi-Pass Post-Processing Composer (Linear HalfFloat HDR -> SSAO + Bilateral Blur -> Dual HDR Bloom -> ACES Filmic -> FXAA)
    this.postComposer = new StickItPostComposer(this.renderer, this.w, this.h, {
      exposure: sceneSpec.stage?.exposure ?? 1.08,
      ...(sceneSpec.stage?.postProcessing || {}),
      grade: this.look.grade,
      fogDensity: volume ? (stage.fog?.density ?? 0.005) : 0,
      fogColor: stage.fog?.color || stage.skyDome?.horizon || bg,
      groundY: stage.groundY ?? 0,
    });

    const camFar = sceneSpec.stage?.cameraFar || 250;
    this.camera = new THREE.PerspectiveCamera(45, this.w / this.h, 0.12, camFar);
    this.matsCache = new Map();
    this.actors = new Map();
    this.trajectories = new Map();
    this.trajMeshes = new Map();
    this.trailLines = new Map();
    this.crowds = [];
    this.assets = sceneSpec.assets || {};
    this.splineTables = new Map();
    this.rapierFrames = null;
    this.rapierStatus = 'none';
    this.vfx3d = [];
    this.clothSims = new Map();
    this.doors = [];
    this.articulatedNodes = [];
    this.followShadowLights = [];
    this.solidAABBs = [];
    this.bakedGaits = [];
    this.trackGaits = new Map();
    this.ownedProps = [];
    this.ambientMotes = [];
    this.skyDomeMesh = null;
    this.editList = sceneSpec.acts ? flattenActsToEdit(sceneSpec.acts) : (sceneSpec.edit || []);

    this._buildSkyDome();
    this._buildLights();
    this._buildStage();
    this._buildTrajectories();
    this._buildActors();
    this._prebakeGaits3D();
    this._buildOwnedProps();
    this._buildVfx3d();
    this._buildCameras();
    this._build2DOverlayCanvas();
    this._prebakeCloth3D();
  }

  _evalDoorOpenFrac(dc, t) {
    let frac = 0;
    for (const ev of dc.openEvents || []) {
      const s = ev.startSec ?? 0;
      const e = ev.endSec ?? (s + 0.8);
      const hold = ev.holdSec ?? 3.0;
      const closeEnd = e + hold + (ev.closeSec ?? 0.8);
      if (t >= s && t < e) frac = Math.max(frac, ease('cubic_in_out', (t - s) / Math.max(0.01, e - s)));
      else if (t >= e && t < e + hold) frac = 1;
      else if (t >= e + hold && t < closeEnd) frac = Math.max(frac, 1 - ease('cubic_in_out', (t - (e + hold)) / Math.max(0.01, ev.closeSec ?? 0.8)));
    }
    return clamp(frac, 0, 1);
  }

  _updateDoors(t) {
    for (const d of this.doors) {
      const dc = d.control;
      const f = this._evalDoorOpenFrac(dc, t);
      if (dc.mode === 'slide') dc.hinge.position.x = dc.baseX + f * (dc.width * 0.92);
      else dc.hinge.rotation.y = f * dc.maxAngleRad;
    }
    for (const an of this.articulatedNodes) {
      const axis = an.anim.axis || 'z';
      const deg = evalKeyframesDeg(an.anim.keyframes || [], t);
      an.obj.rotation[axis] = (deg * Math.PI) / 180;
    }
  }

  _getActiveSolidBoxes(t) {
    const out = [];
    for (const b of this.solidAABBs) {
      if (b.doorRef) {
        if (this._evalDoorOpenFrac(b.doorRef.control, t) > 0.55) continue;
      }
      out.push(b);
    }
    return out;
  }

  _prebakeGaits3D() {
    for (const [id, entry] of this.actors.entries()) {
      const scale = entry.spec.scale ?? 1.0;
      const tracks = entry.spec.tracks || [];
      for (let ti = 0; ti < tracks.length; ti++) {
        const tr = tracks[ti];
        if (tr.motion === 'walk_ik' || tr.motion === 'run_ik') {
          const baked = prebakeFootLockedGait3D({
            startPos: tr.startPos || entry.spec.pos || [0, 0, 0],
            endPos: tr.endPos || tr.startPos || entry.spec.pos || [0, 0, 0],
            durationSec: tr.durationSec ?? 1.0,
            ease: tr.ease || 'sine_in_out',
            isRun: tr.motion === 'run_ik',
            scale,
            groundY: tr.groundY ?? (tr.startPos?.[1] ?? entry.spec.pos?.[1] ?? 0),
          }, this.fps);
          this.trackGaits.set(`${id}#${ti}`, baked);
          this.bakedGaits.push({ actorId: id, trackIdx: ti, frames: baked.frames });
        }
      }
    }
  }

  _buildOwnedProps() {
    for (const pSpec of this.spec.props || []) {
      const mesh = buildCompoundAsset(pSpec) || build3DNode(pSpec, this.matsCache, this.articulatedNodes, this.usePbrDefault);
      this.scene.add(mesh);
      this.ownedProps.push({ spec: pSpec, mesh });
    }
  }

  _prebakeCloth3D() {
    const dt = 1 / this.fps;
    for (const [id, entry] of this.actors.entries()) {
      const clothList = entry.spec.cloths || (entry.spec.cloth ? [entry.spec.cloth] : []);
      if (!clothList.length) continue;
      for (let ci = 0; ci < clothList.length; ci++) {
        const cs = clothList[ci];
        const count = Math.max(3, cs.count ?? 7);
        const segLen = cs.segLen ?? 0.14;
        const width = cs.width ?? 0.36;
        const socketId = cs.socket || 'back';
        const wind = cs.wind || [-0.8, 0, -1.2];
        const sim = new VerletChain3D(count, segLen, { damping: cs.damping ?? 0.88, gravity: cs.gravity ?? 9.81 });
        const frames = [];
        for (let fi = 0; fi < this.totalFrames; fi++) {
          const t = fi * dt;
          this._evalActorState(id, t, true);
          const anchor = entry.rig.getSocketWorldPosition(socketId);
          // Clamp giant single-step teleports so cloth stays taut and clean across high-speed 35m/s rides
          if (sim.initialized) {
            const dx = anchor.x - sim.nodes[0].x;
            const dy = anchor.y - sim.nodes[0].y;
            const dz = anchor.z - sim.nodes[0].z;
            if (Math.hypot(dx, dy, dz) > 0.35) {
              for (let ni = 1; ni < sim.nodes.length; ni++) {
                sim.nodes[ni].x += dx * 0.88; sim.nodes[ni].px += dx * 0.88;
                sim.nodes[ni].y += dy * 0.88; sim.nodes[ni].py += dy * 0.88;
                sim.nodes[ni].z += dz * 0.88; sim.nodes[ni].pz += dz * 0.88;
              }
            }
          }
          sim.step({ x: anchor.x, y: anchor.y, z: anchor.z }, dt, { x: wind[0], y: wind[1], z: wind[2] }, t);
          frames.push(sim.snapshot());
        }
        const positions = new Float32Array(count * 2 * 3);
        const indices = [];
        for (let k = 0; k < count - 1; k++) {
          const a = k * 2, b = k * 2 + 1, c = k * 2 + 2, d = k * 2 + 3;
          indices.push(a, b, c, b, d, c);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setIndex(indices);
        const mat = new THREE.MeshToonMaterial({ color: new THREE.Color(cs.color || entry.spec.accentColor || '#ff3b5c'), side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.clothSims.set(`${id}_cloth_${ci}`, { actorId: id, mesh, frames, width, count });
      }
    }
  }

  _buildSkyDome() {
    const sd = this.spec.stage?.skyDome;
    if (!sd) return;
    this.skyDomeMesh = buildPaintedSkyDome(sd);
    const sScale = Math.max(1, (this.spec.stage?.cameraFar || 250) / 210);
    this.skyDomeMesh.scale.setScalar(sScale);
    this.scene.add(this.skyDomeMesh);
  }

  _buildVfx3d() {
    const glowTex = createSoftGlowSpriteTexture();
    for (const v of this.spec.vfx3d || []) {
      if (v.type === 'beam_3d') {
        const p0 = new THREE.Vector3(...(v.from || [0, 1, 0]));
        const p1 = new THREE.Vector3(...(v.to || [5, 1, 0]));
        const len = p0.distanceTo(p1);
        const geo = new THREE.CylinderGeometry(v.radius ?? 0.12, v.radius ?? 0.12, len, 10);
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: v.color || '#38f2ff', transparent: true, opacity: 0.85 }));
        mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
        mesh.visible = false;
        this.scene.add(mesh);
        this.vfx3d.push({ spec: v, mesh });
      } else if (v.type === 'lightning_3d') {
        const pts = [];
        for (let i = 0; i < 14; i++) pts.push(new THREE.Vector3());
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: v.color || '#67e8f9' }));
        line.visible = false;
        this.scene.add(line);
        this.vfx3d.push({ spec: v, mesh: line, isLightning: true });
      } else if (v.type === 'particle_burst_3d') {
        const rng = createRng(v.seed ?? 99);
        const cnt = v.count ?? 28;
        const pos = new Float32Array(cnt * 3);
        const vels = [];
        for (let i = 0; i < cnt; i++) {
          const ang = rng() * Math.PI * 2;
          const spd = (v.speed ?? 6) * (0.4 + rng() * 0.8);
          vels.push([Math.cos(ang) * spd, (v.speed ?? 6) * (0.5 + rng() * 0.7), Math.sin(ang) * spd]);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const pts = new THREE.Points(geo, new THREE.PointsMaterial({
          map: glowTex,
          color: v.color || '#facc15',
          size: v.size ?? 0.34,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }));
        pts.visible = false;
        this.scene.add(pts);
        this.vfx3d.push({ spec: v, mesh: pts, vels, isBurst: true });
      } else if (v.type === 'spark_shower_3d') {
        // Continuous deterministic spark spray (ideal for under-truck metal scrape & car crashes!)
        const cnt = v.count ?? 72;
        const rng = createRng(v.seed ?? 303);
        const pos = new Float32Array(cnt * 3);
        const seeds = [];
        for (let i = 0; i < cnt; i++) {
          seeds.push({
            phase: rng(),
            life: 0.18 + rng() * 0.28,
            vx: (rng() - 0.5) * (v.spread ?? 4.2),
            vy: 1.2 + rng() * (v.lift ?? 4.5),
            vz: -(2.5 + rng() * (v.backSpeed ?? 9.5)),
          });
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const pts = new THREE.Points(geo, new THREE.PointsMaterial({
          map: glowTex,
          color: v.color || '#fbbf24',
          size: v.size ?? 0.26,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }));
        pts.frustumCulled = false;
        pts.visible = false;
        this.scene.add(pts);
        this.vfx3d.push({ spec: v, mesh: pts, seeds, isSparkShower: true });
      } else if (v.type === 'explosion_3d') {
        // Volumetric FBM-Displaced Pyrotechnic Shader Fireball + Scorch Crater + Tumbling 3D Debris + Billowing Smoke + HDR Blast Light!
        const grp = new THREE.Group();
        grp.position.set(...(v.pos || [0, 0.5, 0]));
        grp.visible = false;

        const fireMat = new THREE.ShaderMaterial({
          vertexShader: VOLUMETRIC_FIREBALL_VERT,
          fragmentShader: VOLUMETRIC_FIREBALL_FRAG,
          transparent: true,
          depthWrite: false,
          uniforms: {
            uTime: { value: 0 },
            uDisplace: { value: 0.42 },
            uHeat: { value: 1.35 },
            uOpacity: { value: 1.0 },
          },
        });
        const fireball = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0, 4), fireMat);

        const shockMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color('#fde047').multiplyScalar(2.6),
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const shock = new THREE.Mesh(new THREE.RingGeometry(0.80, 1.0, 48), shockMat);
        shock.rotation.x = -Math.PI / 2;
        shock.position.y = 0.08;

        // Ground scorch crater mark that persists after detonation!
        const scorchCanvas = document.createElement('canvas');
        scorchCanvas.width = 128; scorchCanvas.height = 128;
        const sctx = scorchCanvas.getContext('2d');
        const sg = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
        sg.addColorStop(0.0, 'rgba(10,10,12,0.92)');
        sg.addColorStop(0.55, 'rgba(24,20,18,0.72)');
        sg.addColorStop(1.0, 'rgba(20,20,20,0.0)');
        sctx.fillStyle = sg; sctx.fillRect(0, 0, 128, 128);
        const scorchTex = new THREE.CanvasTexture(scorchCanvas);
        const scorch = new THREE.Mesh(
          new THREE.PlaneGeometry((v.radius ?? 7.5) * 1.45, (v.radius ?? 7.5) * 1.45),
          new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, depthWrite: false }),
        );
        scorch.rotation.x = -Math.PI / 2;
        scorch.position.y = -0.44;

        const rng = createRng(v.seed ?? 707);
        const smokeMaps = buildProceduralPbrMaps({ kind: 'concrete', colorA: '#334155', colorB: '#1e293b', repeat: [2, 2], bumpStrength: 1.8 });
        const smokePuffs = [];
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2 + rng() * 0.4;
          const smMat = new THREE.MeshStandardMaterial({
            map: smokeMaps.map,
            normalMap: smokeMaps.normalMap,
            emissive: new THREE.Color(i < 5 ? '#ea580c' : '#1e293b'),
            emissiveIntensity: i < 5 ? 0.55 : 0.12,
            roughness: 0.96,
            transparent: true,
            opacity: 0.52,
            depthWrite: false,
          });
          const sm = new THREE.Mesh(ensureUv2(new THREE.IcosahedronGeometry(0.75 + rng() * 0.55, 2)), smMat);
          grp.add(sm);
          smokePuffs.push({
            mesh: sm,
            mat: smMat,
            isHotBase: i < 5,
            dx: Math.cos(ang) * (0.7 + rng() * 2.5),
            dz: Math.sin(ang) * (0.7 + rng() * 2.5),
            rise: 1.5 + rng() * 3.8,
            spin: (rng() - 0.5) * 1.4,
            baseScale: 0.65 + rng() * 0.85,
          });
        }

        // Physical tumbling 3D debris chunks flying outward with bounce!
        const debrisMat = createIndustryPbrMaterial({ color: '#27272a', surface: 'asphalt', roughness: 0.82, metalness: 0.35 });
        const debrisChunks = [];
        const dCount = v.debrisCount ?? 18;
        for (let i = 0; i < dCount; i++) {
          const a = rng() * Math.PI * 2;
          const sp = (v.radius ?? 7.5) * (0.85 + rng() * 1.55);
          const dGeo = i % 2 === 0
            ? new THREE.DodecahedronGeometry(0.14 + rng() * 0.20, 0)
            : new THREE.BoxGeometry(0.18 + rng() * 0.28, 0.08 + rng() * 0.14, 0.14 + rng() * 0.24);
          const dm = new THREE.Mesh(ensureUv2(dGeo), debrisMat);
          dm.castShadow = true;
          grp.add(dm);
          debrisChunks.push({
            mesh: dm,
            vx: Math.cos(a) * sp,
            vy: 4.5 + rng() * 8.5,
            vz: Math.sin(a) * sp,
            rx: (rng() - 0.5) * 9,
            ry: (rng() - 0.5) * 9,
          });
        }

        // HDR Ember particle burst
        const eCnt = v.emberCount ?? 140;
        const ePos = new Float32Array(eCnt * 3);
        const eVels = [];
        for (let i = 0; i < eCnt; i++) {
          const a = rng() * Math.PI * 2;
          const el = rng() * Math.PI * 0.46;
          const sp = (v.radius ?? 7.5) * (1.4 + rng() * 2.4);
          eVels.push([Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp + 4.0, Math.sin(a) * Math.cos(el) * sp]);
        }
        const eGeo = new THREE.BufferGeometry();
        eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
        const embers = new THREE.Points(eGeo, new THREE.PointsMaterial({
          map: glowTex,
          color: new THREE.Color('#fde047').multiplyScalar(3.2),
          size: 0.36,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }));
        embers.frustumCulled = false;

        const blastLight = new THREE.PointLight('#fb923c', 0, (v.radius ?? 7.5) * 10);
        blastLight.position.set(0, 3.0, 0);

        grp.add(scorch, fireball, shock, embers, blastLight);
        this.scene.add(grp);
        this.vfx3d.push({
          spec: v, mesh: grp, isExplosion: true,
          fireball, fireMat, scorch, shock, shockMat, smokePuffs, debrisChunks, embers, eVels, blastLight,
        });
      }
    }
  }

  _buildLights() {
    const lights = this.spec.stage?.lights || [
      { type: 'ambient', color: '#8ea8cc', intensity: 0.72 },
      { type: 'directional', color: '#fff4dc', intensity: 1.8, pos: [14, 24, 18], castShadow: true },
      { type: 'directional', color: '#58a6ff', intensity: 0.65, pos: [-16, 12, -14], castShadow: false },
    ];
    const key = this.look.softShadows && !lights.some(l => l.castShadow)
      ? lights.find(l => ['directional', 'spot'].includes(l.type) && l.castShadow == null)
      : null;
    for (const l of lights) {
      if (l.type === 'ambient') {
        this.scene.add(new THREE.AmbientLight(l.color || '#ffffff', l.intensity ?? 0.6));
      } else if (l.type === 'directional') {
        const dl = new THREE.DirectionalLight(l.color || '#ffffff', l.intensity ?? 1.5);
        const offset = new THREE.Vector3(...(l.pos || [10, 20, 10]));
        dl.position.copy(offset);
        if (l.castShadow || l === key) {
          dl.castShadow = true;
          dl.shadow.radius = l.shadowRadius ?? (this.look.softShadows ? 2 : 1);
          dl.shadow.normalBias = l.normalBias ?? 0.015;
          const mapSz = l.shadowMapSize ?? 1024;
          const ext = l.shadowExtent ?? 28;
          dl.shadow.mapSize.set(mapSz, mapSz);
          dl.shadow.camera.left = -ext; dl.shadow.camera.right = ext;
          dl.shadow.camera.top = ext; dl.shadow.camera.bottom = -ext;
          dl.shadow.camera.near = 1; dl.shadow.camera.far = l.shadowFar ?? 130;
          dl.shadow.bias = -0.0005;
          this.scene.add(dl.target);
          if (l.followTarget !== false) {
            this.followShadowLights.push({ light: dl, offset });
          }
        }
        this.scene.add(dl);
      } else if (l.type === 'hemisphere') {
        this.scene.add(new THREE.HemisphereLight(l.skyColor || '#bae6fd', l.groundColor || '#1e293b', l.intensity ?? 0.75));
      } else if (l.type === 'spot') {
        const sl = new THREE.SpotLight(l.color || '#fde68a', l.intensity ?? 3.5, l.distance ?? 60, ((l.angleDeg ?? 28) * Math.PI) / 180, l.penumbra ?? 0.45);
        sl.position.set(...(l.pos || [0, 14, 4]));
        if (l.target) { sl.target.position.set(...l.target); this.scene.add(sl.target); }
        sl.castShadow = !!l.castShadow || l === key;
        sl.shadow.radius = l.shadowRadius ?? (this.look.softShadows ? 2 : 1);
        sl.shadow.normalBias = l.normalBias ?? 0.01;
        sl.shadow.mapSize.setScalar(l.shadowMapSize ?? 1024);
        this.scene.add(sl);
      } else if (l.type === 'point') {
        const pl = new THREE.PointLight(l.color || '#ffffff', l.intensity ?? 2.0, l.distance ?? 40);
        pl.position.set(...(l.pos || [0, 8, 0]));
        this.scene.add(pl);
      }
    }
  }

  _buildStage() {
    for (const node of this.spec.stage?.nodes || []) {
      const obj = buildEnvNode(node) || buildCompoundAsset(node) || build3DNode(node, this.matsCache, this.articulatedNodes, this.usePbrDefault);
      if (node.hingeAnim && !this.articulatedNodes.some((a) => a.obj === obj)) {
        this.articulatedNodes.push({ obj, anim: node.hingeAnim });
      }
      this.scene.add(obj);
      obj.updateMatrixWorld(true);
      this.reflections.add(node, obj, this.look);
      if (obj.userData?.motesData) this.ambientMotes.push(obj);
      if (obj.userData?.isCrowd) this.crowds.push(obj);
      if (obj.userData?.doorControl) {
        const doorEntry = { id: node.id || 'door', obj, control: obj.userData.doorControl };
        this.doors.push(doorEntry);
        if (node.solid !== false) {
          const box = new THREE.Box3().setFromObject(doorEntry.control.hinge);
          this.solidAABBs.push({
            id: `${doorEntry.id}_panel`,
            min: { x: box.min.x, y: box.min.y, z: box.min.z },
            max: { x: box.max.x, y: box.max.y, z: box.max.z },
            transparent: node.glass !== false,
            doorRef: doorEntry,
          });
        }
      } else if (node.solid && !node.walkable) {
        const box = new THREE.Box3().setFromObject(obj);
        this.solidAABBs.push({
          id: node.id || node.type || 'prop',
          min: { x: box.min.x, y: box.min.y, z: box.min.z },
          max: { x: box.max.x, y: box.max.y, z: box.max.z },
          transparent: !!node.glass || (node.opacity ?? 1) < 0.7,
        });
      }
    }
    if (this.look.particles) {
      const weather = this.look.precipitation;
      const motes = buildEnvNode({
        type: 'ambient_motes', count: weather ? 480 : 36, seed: this.spec.meta?.seed ?? 42,
        color: weather ? '#d9ecff' : '#fff1d6', opacity: weather ? 0.46 : 0.20,
        size: weather === 'rain' ? 0.035 : 0.065, pos: [0, this.spec.stage?.groundY ?? 0, 0],
      });
      motes.userData.motesData.fallSpeed = weather === 'rain' ? 7 : weather === 'snow' ? 0.85 : 0;
      this.scene.add(motes);
      this.ambientMotes.push(motes);
    }
    for (const sc of this.spec.stage?.colliders || []) {
      if (sc.solidQa) {
        const b = makeAABB(sc.pos || [0, 1, 0], sc.size || [1, 1, 1], true);
        this.solidAABBs.push({ id: sc.id || 'collider', ...b, walkable: !!sc.walkable, transparent: !!sc.transparent });
      }
    }
  }

  _buildActors() {
    for (const aSpec of this.spec.actors || []) {
      const rig = buildStickRig3D(aSpec, this.look.shading);
      for (const att of aSpec.attachments || []) {
        const sock = rig.sockets[att.socket || 'hand_r'];
        const assetSpec = att.asset ? this.assets[att.asset] : att.node;
        if (!sock || !assetSpec) continue;
        const mesh = build3DNode(assetSpec, this.matsCache, null, this.usePbrDefault);
        if (att.offset) mesh.position.set(att.offset[0], att.offset[1], att.offset[2]);
        if (att.rotDeg) mesh.rotation.set((att.rotDeg[0] * Math.PI) / 180, (att.rotDeg[1] * Math.PI) / 180, (att.rotDeg[2] * Math.PI) / 180);
        if (att.scale) mesh.scale.setScalar(att.scale);
        sock.add(mesh);
      }
      this.scene.add(rig.root);
      this.actors.set(aSpec.id, { spec: aSpec, rig });
    }
  }

  _buildTrajectories() {
    const g = this.spec.stage?.gravity ?? 9.81;
    for (const tr of this.spec.trajectories || []) {
      const compiled = compileTrajectoryChain(tr.segments || [], g);
      const meshSpec = tr.mesh || { type: 'sphere', radius: 0.14, color: '#ff3b5c', emissive: '#ff3b5c', outline: true };
      const mesh = buildCompoundAsset(meshSpec) || build3DNode(meshSpec, this.matsCache, null, this.usePbrDefault);
      this.scene.add(mesh);
      this.trajMeshes.set(tr.id, mesh);

      // Pre-tabulate exact cumulative arc-length per frame for 100% deterministic random-access wheel spin!
      let cumDist = null;
      if (tr.autoOrient || mesh.userData?.wheels) {
        cumDist = new Float32Array(this.totalFrames);
        let acc = 0;
        let prevP = sampleTrajectoryChain(compiled, 0);
        for (let fi = 0; fi < this.totalFrames; fi++) {
          const curP = sampleTrajectoryChain(compiled, fi / this.fps);
          if (fi > 0) acc += dist3(prevP, curP);
          cumDist[fi] = acc;
          prevP = curP;
        }
      }

      this.trajectories.set(tr.id, { spec: tr, compiled, cumDist });

      if (tr.trail !== false) {
        const pts = [];
        for (let k = 0; k < 24; k++) pts.push(new THREE.Vector3());
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const lMat = new THREE.LineBasicMaterial({ color: tr.trailColor || '#ffd166', transparent: true, opacity: 0.85 });
        const line = new THREE.Line(geo, lMat);
        line.frustumCulled = false;
        this.scene.add(line);
        this.trailLines.set(tr.id, line);
      }
    }
  }

  _evalTrajectoryPose(id, t) {
    const entry = this.trajectories.get(id);
    if (!entry) return null;
    const { spec, compiled } = entry;
    const pos = sampleTrajectoryChain(compiled, t);
    const quat = new THREE.Quaternion();
    if (!spec.autoOrient) {
      return { pos, quat, yawRad: 0, pitchRad: 0, rollRad: 0 };
    }

    // Smooth central-difference tangent (with backward fallback when parked/stopped at end!)
    const eps = 0.05;
    let pA = sampleTrajectoryChain(compiled, Math.max(0, t - eps));
    let pB = sampleTrajectoryChain(compiled, Math.min(this.durationSec, t + eps));
    let dx = pB.x - pA.x;
    let dy = pB.y - pA.y;
    let dz = pB.z - pA.z;
    let planar = Math.hypot(dx, dz);

    if (planar < 1e-3 && t > 0.1) {
      // Stopped vehicle: preserve arrival heading by looking back to last moving segment!
      for (let lookBack = 0.25; lookBack <= 15.0; lookBack += 0.5) {
        const pOld = sampleTrajectoryChain(compiled, Math.max(0, t - lookBack));
        if (Math.hypot(pos.x - pOld.x, pos.z - pOld.z) > 0.05) {
          dx = pos.x - pOld.x; dy = 0; dz = pos.z - pOld.z;
          planar = Math.hypot(dx, dz);
          break;
        }
      }
    }

    const activeInfo = findActiveTrajectorySegment(compiled, t);
    const seg = activeInfo?.seg;
    const segU = activeInfo?.u ?? 0;

    // Parked wrecks / halted vehicles: freeze the exact final orientation of the previous segment (zero pose snap!)
    if (seg && seg.kind === 'hold' && seg.inheritPose && seg.t0 > 0.01) {
      const prevPose = this._evalTrajectoryPose(id, seg.t0 - 1e-3);
      if (prevPose) return { ...prevPose, pos };
    }

    let yawRad = seg?.fixedYawDeg != null
      ? (seg.fixedYawDeg * Math.PI) / 180
      : (planar > 1e-4 ? Math.atan2(dx, dz) : ((spec.initialYawDeg ?? 90) * Math.PI) / 180);
    yawRad += ((spec.yawOffsetDeg ?? 0) * Math.PI) / 180;

    const slipDeg = evalCurveScalar(seg?.yawSlipDeg, segU);
    yawRad += (slipDeg * Math.PI) / 180;

    // Automatic physical slope pitch + optional stunt wheelie/nose-up pitch
    let slopePitch = (spec.autoSlopePitch !== false && planar > 0.01) ? -Math.atan2(dy, planar) : 0;
    if (seg?.crashTumble) slopePitch *= 1 - ease('cubic_out', segU); // wrecks settle flat on the ground
    const extraPitch = (evalCurveScalar(seg?.pitchDeg, segU) * Math.PI) / 180;
    let pitchRad = clamp(slopePitch, -0.65, 0.65) + extraPitch;

    // Automatic corner banking from angular velocity dYaw/dt + explicit stunt rollDeg (e.g. 68° under-truck slide!)
    let autoBankRad = 0;
    if (spec.autoBank && planar > 0.02) {
      const pPrev2 = sampleTrajectoryChain(compiled, Math.max(0, t - 0.14));
      const pNext2 = sampleTrajectoryChain(compiled, Math.min(this.durationSec, t + 0.14));
      const yaw1 = Math.atan2(pos.x - pPrev2.x, pos.z - pPrev2.z);
      const yaw2 = Math.atan2(pNext2.x - pos.x, pNext2.z - pos.z);
      const yawRate = wrapAngleRad(yaw2 - yaw1) / 0.14;
      const speed = planar / (eps * 2);
      const maxBank = ((spec.maxAutoBankDeg ?? 38) * Math.PI) / 180;
      autoBankRad = clamp(-yawRate * speed * (spec.autoBankFactor ?? 0.032), -maxBank, maxBank);
    }
    let rollRad = autoBankRad + (evalCurveScalar(seg?.rollDeg, segU) * Math.PI) / 180;

    if (seg?.crashTumble) {
      const ct = seg.crashTumble;
      const k = ease(ct.ease || 'cubic_out', segU);
      pitchRad += ((ct.pitchDeg ?? 0) * k * Math.PI) / 180;
      yawRad += ((ct.yawDeg ?? 0) * k * Math.PI) / 180;
      rollRad += ((ct.rollDeg ?? 0) * k * Math.PI) / 180;
    }

    const euler = new THREE.Euler(pitchRad, yawRad, rollRad, 'YXZ');
    quat.setFromEuler(euler);
    return { pos, quat, yawRad, pitchRad, rollRad };
  }

  _buildCameras() {
    for (const [id, cam] of Object.entries(this.spec.cameras || {})) {
      if (cam.spline && cam.spline.length >= 2) {
        this.splineTables.set(id, buildArcLengthTable3D(cam.spline, 96));
      }
    }
  }

  _build2DOverlayCanvas() {
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCanvas.width = this.w;
    this.compositeCanvas.height = this.h;
    this.compCtx = this.compositeCanvas.getContext('2d');
  }

  async bakeRapierIfNeeded() {
    const rbSpecs = this.spec.rapierBodies || [];
    if (!rbSpecs.length) return;
    try {
      const RAPIER = await import('./vendor/rapier.mjs');
      await RAPIER.init();
      const world = new RAPIER.World({ x: 0, y: -(this.spec.stage?.gravity ?? 9.81), z: 0 });
      world.createCollider(RAPIER.ColliderDesc.cuboid(2500, 0.5, 600).setTranslation(1000, -0.5, 0));
      for (const sc of this.spec.stage?.colliders || []) {
        const [sx = 2, sy = 2, sz = 1] = sc.size || [2, 2, 1];
        const col = RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
          .setTranslation(...(sc.pos || [0, 1, 0]))
          .setRestitution(sc.restitution ?? 0.5);
        world.createCollider(col);
      }
      const bodies = [];
      for (const spec of rbSpecs) {
        const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(...(spec.pos || [0, 3, 0]));
        if (spec.vel) desc.setLinvel(...spec.vel);
        const body = world.createRigidBody(desc);
        const colDesc = spec.shape === 'box'
          ? RAPIER.ColliderDesc.cuboid((spec.size?.[0] ?? 0.5) / 2, (spec.size?.[1] ?? 0.5) / 2, (spec.size?.[2] ?? 0.5) / 2)
          : RAPIER.ColliderDesc.ball(spec.radius ?? 0.25);
        colDesc.setRestitution(spec.restitution ?? 0.65);
        world.createCollider(colDesc, body);
        const mesh = build3DNode(spec.mesh || { type: 'sphere', radius: spec.radius ?? 0.25, color: spec.color || '#38bdf8', outline: true }, this.matsCache);
        this.scene.add(mesh);
        bodies.push({ id: spec.id, body, mesh });
      }
      this.rapierFrames = [];
      for (let i = 0; i < this.totalFrames; i++) {
        world.step();
        this.rapierFrames.push(bodies.map((b) => {
          const p = b.body.translation();
          const r = b.body.rotation();
          return { p: [p.x, p.y, p.z], r: [r.x, r.y, r.z, r.w] };
        }));
      }
      this._rapierMeshes = bodies.map((b) => b.mesh);
      this.rapierStatus = `ok (${bodies.length} dynamic, ${(this.spec.stage?.colliders || []).length} static)`;
    } catch (err) {
      this.rapierStatus = `error: ${err.message}`;
      console.warn('Rapier3D bake failed:', err.message);
    }
  }

  _evalActorState(id, t, skipConstraints = false) {
    const entry = this.actors.get(id);
    if (!entry) return null;
    const { spec, rig } = entry;
    const tracks = spec.tracks || [];
    let pos = spec.pos ? { x: spec.pos[0], y: spec.pos[1], z: spec.pos[2] } : { x: 0, y: 0, z: 0 };
    let rotYDeg = spec.rotYDeg ?? 0;
    let motion = spec.defaultMotion || 'idle';
    let localT = t;
    let dur = this.durationSec;
    let params = {};
    let activeMount = spec.mount || null;

    let gaitSample = null;
    for (let ti = 0; ti < tracks.length; ti++) {
      const tr = tracks[ti];
      if (t >= tr.startSec && t <= tr.startSec + tr.durationSec) {
        motion = tr.motion || 'idle';
        localT = t - tr.startSec;
        dur = tr.durationSec;
        params = tr.params || {};
        if (tr.mount !== undefined) activeMount = tr.mount;
        const key = `${id}#${ti}`;
        if (this.trackGaits.has(key)) {
          gaitSample = sampleGait3D(this.trackGaits.get(key), localT);
          pos = gaitSample.rootPos;
          rotYDeg = tr.rotYDeg ?? gaitSample.yawDeg;
        } else if (!activeMount) {
          const u = clamp(localT / Math.max(0.001, dur), 0, 1);
          const p0 = tr.startPos ? { x: tr.startPos[0], y: tr.startPos[1], z: tr.startPos[2] } : pos;
          const p1 = tr.endPos ? { x: tr.endPos[0], y: tr.endPos[1], z: tr.endPos[2] } : p0;
          pos = lerp3(p0, p1, ease(tr.ease || 'linear', u));
          if (tr.rotYDeg != null) rotYDeg = tr.rotYDeg;
          else if (tr.endPos && (p1.x !== p0.x || p1.z !== p0.z)) rotYDeg = (Math.atan2(p1.x - p0.x, p1.z - p0.z) * 180) / Math.PI;
        }
        break;
      }
      if (t > tr.startSec + tr.durationSec && tr.endPos && !activeMount) {
        pos = { x: tr.endPos[0], y: tr.endPos[1], z: tr.endPos[2] };
        if (tr.rotYDeg != null) rotYDeg = tr.rotYDeg;
        motion = tr.holdMotion || 'idle';
      }
    }

    let isSpeaking = false;
    for (const d of this.spec.dialogue || []) {
      if (d.speaker === id && d.autoSpeakAnim !== false && t >= d.startSec && t < d.endSec) {
        isSpeaking = true;
        if (motion === 'idle') motion = 'speak_pulse';
        params = { ...params, speaking: true };
        break;
      }
    }

    let isMounted = false;
    if (activeMount && activeMount.target && this.trajectories.has(activeMount.target)) {
      const vPose = this._evalTrajectoryPose(activeMount.target, t);
      if (vPose) {
        isMounted = true;
        const off = new THREE.Vector3(...(activeMount.offset || [0, 0.72, -0.22]));
        off.applyQuaternion(vPose.quat);
        pos = { x: vPose.pos.x + off.x, y: vPose.pos.y + off.y, z: vPose.pos.z + off.z };
        rig.root.position.set(pos.x, pos.y, pos.z);
        rig.root.quaternion.copy(vPose.quat);
        if (activeMount.rotOffsetDeg) {
          const ro = activeMount.rotOffsetDeg;
          const qOff = new THREE.Quaternion().setFromEuler(new THREE.Euler((ro[0] * Math.PI) / 180, (ro[1] * Math.PI) / 180, (ro[2] * Math.PI) / 180, 'YXZ'));
          rig.root.quaternion.multiply(qOff);
        }
        rotYDeg = (vPose.yawRad * 180) / Math.PI;
      }
    }

    if (!isMounted) {
      rig.root.rotation.set(0, (rotYDeg * Math.PI) / 180, 0);
      rig.root.position.set(pos.x, pos.y, pos.z);
    }

    if (gaitSample) {
      applyPose3D(rig, 'idle', localT, dur, params);
      rig.pelvis.position.set(0, gaitSample.pelvisLocalY, 0);
      rig.torsoPivot.rotation.x = gaitSample.torsoLeanX;
      rig.legL.hip.rotation.set(gaitSample.legL.hipRotX, 0, gaitSample.legL.hipRotZ);
      rig.legL.knee.rotation.x = gaitSample.legL.kneeRotX;
      rig.legR.hip.rotation.set(gaitSample.legR.hipRotX, 0, gaitSample.legR.hipRotZ);
      rig.legR.knee.rotation.x = gaitSample.legR.kneeRotX;
      rig.armL.sh.rotation.x = gaitSample.armLRotX;
      rig.armL.el.rotation.x = -0.35;
      rig.armR.sh.rotation.x = gaitSample.armRRotX;
      rig.armR.el.rotation.x = -0.35;
    } else {
      applyPose3D(rig, motion, localT, dur, params);
    }

    if (!skipConstraints) {
      for (const con of this.spec.constraints || []) {
        if (con.type === 'lookAt' && con.actor === id) {
          if (con.startSec != null && (t < con.startSec || t > (con.endSec ?? this.durationSec))) continue;
          const tp = Array.isArray(con.target) ? { x: con.target[0], y: con.target[1], z: con.target[2] } : this._resolveNodePosAt(con.target, t);
          if (tp) {
            const worldYaw = Math.atan2(tp.x - pos.x, tp.z - pos.z);
            const localYaw = wrapAngleRad(worldYaw - (rotYDeg * Math.PI) / 180);
            rig.headPivot.rotation.y = clamp(localYaw, -1.05, 1.05);
          }
        }
      }
    }
    return { pos, rotYDeg, motion, isSpeaking, isMounted };
  }

  _resolveNodePosAt(nodeRef, t) {
    if (!nodeRef) return null;
    if (this.trajectories.has(nodeRef)) {
      return sampleTrajectoryChain(this.trajectories.get(nodeRef).compiled, t);
    }
    if (nodeRef.includes('.')) {
      const [aid, sock] = nodeRef.split('.');
      if (this.actors.has(aid)) {
        this._evalActorState(aid, t, true);
        const v = this.actors.get(aid).rig.getSocketWorldPosition(sock);
        return { x: v.x, y: v.y, z: v.z };
      }
    }
    if (this.actors.has(nodeRef)) {
      const st = this._evalActorState(nodeRef, t, true);
      return st ? st.pos : null;
    }
    return null;
  }

  _evalCameraPose(camSpec, camId, t, localT, u) {
    let pos = camSpec.pos ? { x: camSpec.pos[0], y: camSpec.pos[1], z: camSpec.pos[2] } : { x: 0, y: 4, z: 14 };

    // Dynamic vehicle/actor chase-cam attachment (local or world space + optional dolly interpolation!)
    if (camSpec.followTarget) {
      const o0 = camSpec.followOffset || [0, 2.0, -5.5];
      const o1 = camSpec.followOffsetEnd || o0;
      const eu = ease(camSpec.ease || 'sine_in_out', u);
      const off = new THREE.Vector3(lerp(o0[0], o1[0], eu), lerp(o0[1], o1[1], eu), lerp(o0[2], o1[2], eu));
      if (this.trajectories.has(camSpec.followTarget)) {
        const vp = this._evalTrajectoryPose(camSpec.followTarget, t);
        if (camSpec.followSpace !== 'world') {
          if (camSpec.ignoreRoll) {
            off.applyAxisAngle(new THREE.Vector3(0, 1, 0), vp.yawRad);
          } else {
            off.applyQuaternion(vp.quat);
          }
        }
        pos = { x: vp.pos.x + off.x, y: Math.max(0.18, vp.pos.y + off.y), z: vp.pos.z + off.z };
      } else {
        const ap = this._resolveNodePosAt(camSpec.followTarget, t);
        if (ap) pos = { x: ap.x + off.x, y: Math.max(0.18, ap.y + off.y), z: ap.z + off.z };
      }
    } else if (camSpec.spline && this.splineTables.has(camId)) {
      pos = sampleSplineConstSpeed3D(this.splineTables.get(camId), ease(camSpec.ease || 'sine_in_out', u));
    } else if (camSpec.orbit) {
      const o = camSpec.orbit;
      const c = o.centerTarget ? (this._resolveNodePosAt(o.centerTarget, t) || { x: 0, y: 1.2, z: 0 }) : { x: (o.center || [0, 1.2, 0])[0], y: (o.center || [0, 1.2, 0])[1], z: (o.center || [0, 1.2, 0])[2] };
      const ang = ((o.startDeg ?? 0) + (o.speedDegPerSec ?? 22) * localT) * (Math.PI / 180);
      pos = {
        x: c.x + Math.cos(ang) * (o.radius ?? 10),
        y: c.y + (o.height ?? 3.5),
        z: c.z + Math.sin(ang) * (o.radius ?? 10),
      };
    }

    let look = camSpec.lookAt ? { x: camSpec.lookAt[0], y: camSpec.lookAt[1], z: camSpec.lookAt[2] } : { x: 0, y: 1.1, z: 0 };
    if (camSpec.trackTarget) {
      const offArr = camSpec.trackOffset || [0, 0, 0];
      if (camSpec.trackLocal && this.trajectories.has(camSpec.trackTarget)) {
        const vp = this._evalTrajectoryPose(camSpec.trackTarget, t);
        const lv = new THREE.Vector3(offArr[0], offArr[1], offArr[2]);
        if (camSpec.ignoreRoll) lv.applyAxisAngle(new THREE.Vector3(0, 1, 0), vp.yawRad);
        else lv.applyQuaternion(vp.quat);
        look = { x: vp.pos.x + lv.x, y: vp.pos.y + lv.y, z: vp.pos.z + lv.z };
      } else {
        const tp = this._resolveNodePosAt(camSpec.trackTarget, t);
        if (tp) {
          look = { x: tp.x + offArr[0], y: tp.y + offArr[1], z: tp.z + offArr[2] };
        }
      }
    }

    let fov = camSpec.focalLengthMm ? focalLengthToFovDeg(camSpec.focalLengthMm) : (camSpec.fovDeg ?? 42);
    if (camSpec.dollyZoom) {
      fov = solveDollyZoomFovDeg(pos, look, camSpec.dollyZoom.refDist ?? 12, camSpec.dollyZoom.refFovDeg ?? fov);
    }
    return { pos, look, fov, rollDeg: camSpec.rollDeg ?? 0 };
  }

  renderFrame(frameIdx) {
    const i = clamp(frameIdx, 0, this.totalFrames - 1);
    const t = i / this.fps;

    // 0. Update articulated doors, bascule drawbridge spans & boom barriers
    this._updateDoors(t);

    // 0b. Animate soft ambient floating motes/fireflies
    for (const motes of this.ambientMotes) {
      const md = motes.userData.motesData;
      const arr = motes.geometry.attributes.position.array;
      for (let k = 0; k < md.phases.length; k++) {
        const ph = md.phases[k];
        arr[k * 3] = md.base[k * 3] + Math.sin(t * md.driftSpeed + ph) * md.driftAmp;
        const initialY = md.base[k * 3 + 1];
        arr[k * 3 + 1] = md.fallSpeed
          ? THREE.MathUtils.euclideanModulo(initialY - t * md.fallSpeed, 7.5)
          : initialY + Math.cos(t * md.driftSpeed * 0.7 + ph * 1.3) * (md.driftAmp * 0.6);
        arr[k * 3 + 2] = md.base[k * 3 + 2] + Math.sin(t * md.driftSpeed * 0.5 + ph * 0.7) * md.driftAmp;
      }
      motes.geometry.attributes.position.needsUpdate = true;
    }

    // 1. Update all 6-DOF vehicle & projectile trajectories FIRST (so mounted riders lock cleanly!)
    let idxCounter = 0;
    for (const [id, entry] of this.trajectories.entries()) {
      idxCounter++;
      const vp = this._evalTrajectoryPose(id, t);
      const mesh = this.trajMeshes.get(id);
      mesh.position.set(vp.pos.x, vp.pos.y, vp.pos.z);
      if (entry.spec.autoOrient) {
        mesh.quaternion.copy(vp.quat);
      }
      // Deterministic wheel spin from pre-baked cumulative travel distance!
      if (mesh.userData?.wheels && entry.cumDist) {
        const r = mesh.userData.wheelRadius || 0.35;
        const spin = entry.cumDist[i] / r;
        const ax = mesh.userData.wheelSpinAxis || 'x';
        for (const wMesh of mesh.userData.wheels) {
          wMesh.rotation[ax] = spin;
        }
      }
      // Alternating Red & Blue Indian Police Roof Beacon Strobe!
      if (mesh.userData?.strobeLights) {
        const sl = mesh.userData.strobeLights;
        const redOn = Math.sin(t * 21.0 + idxCounter * 1.7) >= 0;
        sl.redHalo.visible = redOn;
        sl.blueHalo.visible = !redOn;
        sl.redLens.scale.setScalar(redOn ? 1.12 : 0.92);
        sl.blueLens.scale.setScalar(!redOn ? 1.12 : 0.92);
      }

      const line = this.trailLines.get(id);
      if (line) {
        const arr = line.geometry.attributes.position.array;
        for (let k = 0; k < 24; k++) {
          const tk = Math.max(0, t - (k / 24) * 0.55);
          const pk = sampleTrajectoryChain(entry.compiled, tk);
          arr[k * 3] = pk.x; arr[k * 3 + 1] = pk.y; arr[k * 3 + 2] = pk.z;
        }
        line.geometry.attributes.position.needsUpdate = true;
      }
    }

    // 2. Update all actors (including 6-DOF mounted bike riders & zero-slide IK pedestrians!)
    for (const id of this.actors.keys()) this._evalActorState(id, t);

    // 2a. Update single-owner props (supports world, actor.socket, trajectory, and hidden states!)
    for (const op of this.ownedProps) {
      const state = resolvePropOwnerAt(op.spec.ownership || [], t);
      op.mesh.visible = !state.hidden;
      if (state.hidden) continue;

      if (op.mesh.userData?.bombBeacon) {
        const bb = op.mesh.userData.bombBeacon;
        const blink = Math.sin(t * 32.0) > 0;
        bb.halo.visible = blink;
      }

      if (!state.owner || state.owner === 'world') {
        const p = state.pos || op.spec.pos || [0, 0, 0];
        op.mesh.position.set(p[0], p[1], p[2]);
        const r = state.rotDeg || op.spec.rotDeg || [0, 0, 0];
        op.mesh.rotation.set((r[0] * Math.PI) / 180, (r[1] * Math.PI) / 180, (r[2] * Math.PI) / 180);
      } else {
        const anchor = this._resolveNodePosAt(state.owner, t);
        if (anchor) {
          const off = state.offset || [0, 0, 0];
          op.mesh.position.set(anchor.x + off[0], anchor.y + off[1], anchor.z + off[2]);
          if (state.spinDegPerSec) {
            op.mesh.rotation.set(t * 4.5, t * 3.1, t * ((state.spinDegPerSec * Math.PI) / 180));
          }
        }
      }
    }

    // 2b. Update pre-baked 3D Verlet cloth scarves / kurta sashes
    for (const cloth of this.clothSims.values()) {
      const nodes = cloth.frames[i];
      if (!nodes) continue;
      const entry = this.actors.get(cloth.actorId);
      const eul = new THREE.Euler().setFromQuaternion(entry ? entry.rig.root.quaternion : new THREE.Quaternion(), 'YXZ');
      const yaw = eul.y;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const arr = cloth.mesh.geometry.attributes.position.array;
      const hw = cloth.width * 0.5;
      for (let k = 0; k < cloth.count; k++) {
        const p = nodes[k];
        const taper = 0.72 + (k / Math.max(1, cloth.count - 1)) * 0.55;
        arr[k * 6] = p.x - rx * hw * taper;
        arr[k * 6 + 1] = p.y;
        arr[k * 6 + 2] = p.z - rz * hw * taper;
        arr[k * 6 + 3] = p.x + rx * hw * taper;
        arr[k * 6 + 4] = p.y;
        arr[k * 6 + 5] = p.z + rz * hw * taper;
      }
      cloth.mesh.geometry.attributes.position.needsUpdate = true;
      cloth.mesh.geometry.computeVertexNormals();
    }

    // 3. Update optional Rapier3D baked rigid bodies
    if (this.rapierFrames && this._rapierMeshes) {
      const snaps = this.rapierFrames[i];
      if (snaps) {
        snaps.forEach((s, idx) => {
          const m = this._rapierMeshes[idx];
          m.position.set(s.p[0], s.p[1], s.p[2]);
          m.quaternion.set(s.r[0], s.r[1], s.r[2], s.r[3]);
        });
      }
    }

    // 3b. Update 3D VFX (beam_3d, lightning_3d, particle_burst_3d, spark_shower_3d, explosion_3d)
    for (const v of this.vfx3d) {
      const s = v.spec;
      const active = t >= (s.startSec ?? 0) && t <= (s.endSec ?? this.durationSec);
      v.mesh.visible = active;
      if (!active) continue;
      if (v.isLightning) {
        const rng = createRng((s.seed ?? 55) + Math.floor(t * (s.flickerHz ?? 16)) * 31);
        const f0 = s.from || [0, 14, 0], f1 = s.to || [0, 1, 0];
        const arr = v.mesh.geometry.attributes.position.array;
        for (let k = 0; k < 14; k++) {
          const frac = k / 13;
          const j = (k === 0 || k === 13) ? 0 : (rng() - 0.5) * (s.displacement ?? 1.4);
          arr[k * 3] = lerp(f0[0], f1[0], frac) + j;
          arr[k * 3 + 1] = lerp(f0[1], f1[1], frac);
          arr[k * 3 + 2] = lerp(f0[2], f1[2], frac) + j * 0.5;
        }
        v.mesh.geometry.attributes.position.needsUpdate = true;
      } else if (v.isBurst) {
        const dtB = t - (s.startSec ?? 0);
        const orig = s.pos || [0, 2, 0];
        const gB = s.gravity ?? 9.81;
        const arr = v.mesh.geometry.attributes.position.array;
        for (let k = 0; k < v.vels.length; k++) {
          const [vx, vy, vz] = v.vels[k];
          arr[k * 3] = orig[0] + vx * dtB;
          arr[k * 3 + 1] = Math.max(0.05, orig[1] + vy * dtB - 0.5 * gB * dtB * dtB);
          arr[k * 3 + 2] = orig[2] + vz * dtB;
        }
        v.mesh.geometry.attributes.position.needsUpdate = true;
      } else if (v.isSparkShower) {
        let orig = s.pos ? new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]) : new THREE.Vector3();
        let yaw = 0;
        if (s.attachTo && this.trajectories.has(s.attachTo)) {
          const vp = this._evalTrajectoryPose(s.attachTo, t);
          const off = new THREE.Vector3(...(s.offset || [0, 0.12, 0]));
          off.applyQuaternion(vp.quat);
          orig = new THREE.Vector3(vp.pos.x + off.x, Math.max(0.04, vp.pos.y + off.y), vp.pos.z + off.z);
          yaw = vp.yawRad;
        }
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const arr = v.mesh.geometry.attributes.position.array;
        for (let k = 0; k < v.seeds.length; k++) {
          const sd = v.seeds[k];
          const age = ((t - (s.startSec ?? 0)) / sd.life + sd.phase) % 1.0;
          const dtS = age * sd.life;
          const lx = sd.vx * dtS;
          const lz = sd.vz * dtS;
          const wx = lx * cy + lz * sy;
          const wz = -lx * sy + lz * cy;
          arr[k * 3] = orig.x + wx;
          arr[k * 3 + 1] = Math.max(0.02, orig.y + sd.vy * dtS - 0.5 * 14.0 * dtS * dtS);
          arr[k * 3 + 2] = orig.z + wz;
        }
        v.mesh.geometry.attributes.position.needsUpdate = true;
      } else if (v.isExplosion) {
        const dtE = Math.max(0, t - (s.startSec ?? 0));
        const rad = s.radius ?? 7.5;
        const flashK = clamp(1 - dtE / 0.55, 0, 1);
        const fireK = clamp(1 - dtE / 2.35, 0, 1);
        const expand = ease('expo_out', clamp(dtE / 0.95, 0, 1));

        v.scorch.visible = dtE >= 0.04;

        v.fireball.visible = fireK > 0.01;
        const fbScale = 0.65 + expand * rad * 0.72;
        v.fireball.scale.set(fbScale, fbScale * (1.0 + dtE * 0.12), fbScale);
        v.fireball.position.y = 0.75 + dtE * 1.65;
        v.fireMat.uniforms.uTime.value = dtE;
        v.fireMat.uniforms.uDisplace.value = 0.34 + Math.min(0.45, dtE * 0.22);
        v.fireMat.uniforms.uHeat.value = 1.65 * fireK + flashK * 0.65;
        v.fireMat.uniforms.uOpacity.value = clamp(fireK * 1.35, 0, 1);

        const shockK = clamp(1 - dtE / 0.75, 0, 1);
        v.shock.visible = shockK > 0.01;
        v.shock.scale.setScalar(1.0 + (dtE / 0.75) * rad * 3.2);
        v.shockMat.opacity = shockK * 0.85;

        v.blastLight.intensity = flashK * 36.0 + fireK * 10.0;

        // Rising turbulent PBR-textured smoke column
        const smokeGrow = Math.min(1.0, dtE / 1.25);
        const smokeFade = clamp(1 - Math.max(0, dtE - 16.0) / 18.0, 0.22, 1.0);
        for (let k = 0; k < v.smokePuffs.length; k++) {
          const sp = v.smokePuffs[k];
          const drift = Math.min(4.0, dtE);
          sp.mesh.position.set(
            sp.dx * smokeGrow * (1 + drift * 0.20),
            1.0 + sp.rise * Math.min(4.8, dtE * 0.82),
            sp.dz * smokeGrow * (1 + drift * 0.20),
          );
          sp.mesh.rotation.set(dtE * sp.spin, dtE * sp.spin * 0.7, 0);
          sp.mesh.scale.setScalar(sp.baseScale * (0.6 + smokeGrow * (rad * 0.22) + Math.min(1.4, dtE * 0.11)));
          sp.mat.emissiveIntensity = sp.isHotBase ? (0.85 * fireK + 0.08) : 0.06;
          sp.mat.opacity = 0.54 * smokeFade;
        }

        // Physical tumbling debris chunks with ground bounce!
        for (let k = 0; k < v.debrisChunks.length; k++) {
          const dc = v.debrisChunks[k];
          const dtD = Math.min(6.0, dtE);
          let py = 0.4 + dc.vy * dtD - 0.5 * 13.5 * dtD * dtD;
          let drag = 1.0;
          if (py < -0.36) {
            py = -0.36 + Math.abs(Math.sin(dtD * 5.0)) * Math.exp(-dtD * 1.4) * 0.45;
            drag = Math.max(0.35, 1.0 - (dtD - 1.0) * 0.18);
          }
          dc.mesh.position.set(dc.vx * dtD * drag * 0.42, py, dc.vz * dtD * drag * 0.42);
          dc.mesh.rotation.set(dtD * dc.rx, dtD * dc.ry, 0);
        }

        const eArr = v.embers.geometry.attributes.position.array;
        const dtEm = Math.min(4.0, dtE);
        for (let k = 0; k < v.eVels.length; k++) {
          const [vx, vy, vz] = v.eVels[k];
          eArr[k * 3] = vx * dtEm * 0.65;
          eArr[k * 3 + 1] = Math.max(-0.35, 0.8 + vy * dtEm * 0.65 - 0.5 * 9.81 * dtEm * dtEm);
          eArr[k * 3 + 2] = vz * dtEm * 0.65;
        }
        v.embers.geometry.attributes.position.needsUpdate = true;
        v.embers.visible = dtE < 3.6;
      }
    }

    // 4. Resolve active camera from NLE edit[] timeline
    const editInfo = resolveEditShot(this.editList, t);
    const camId = editInfo.shot.camera;
    const camSpec = (this.spec.cameras || {})[camId] || { pos: [0, 5, 18], lookAt: [0, 1.2, 0] };
    let pose = this._evalCameraPose(camSpec, camId, t, editInfo.localT, editInfo.u);

    if (editInfo.prevShot && editInfo.blendFrac < 1) {
      const pCamSpec = (this.spec.cameras || {})[editInfo.prevShot.camera];
      if (pCamSpec) {
        const pPose = this._evalCameraPose(pCamSpec, editInfo.prevShot.camera, t, editInfo.prevShot.durationSec, 1);
        const f = ease('cubic_in_out', editInfo.blendFrac);
        pose = { pos: lerp3(pPose.pos, pose.pos, f), look: lerp3(pPose.look, pose.look, f), fov: lerp(pPose.fov, pose.fov, f), rollDeg: lerp(pPose.rollDeg, pose.rollDeg, f) };
      }
    }

    // Decaying trauma camera shake from syncMarkers[]
    let shake = 0;
    for (const mk of this.spec.syncMarkers || []) {
      const durS = mk.shakeDuration ?? 0.55;
      if (t >= mk.time && t - mk.time < durS && mk.cameraShake) {
        const k = 1 - (t - mk.time) / durS;
        shake = Math.max(shake, mk.cameraShake * k * k);
      }
    }
    const sx = shake * 0.30 * Math.sin(t * 62);
    const sy = shake * 0.24 * Math.cos(t * 54);

    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(pose.pos.x + sx, pose.pos.y + sy, pose.pos.z);
    this.camera.lookAt(pose.look.x, pose.look.y, pose.look.z);
    if (pose.rollDeg) this.camera.rotateZ((pose.rollDeg * Math.PI) / 180);

    // Keep infinite skyDome centered on active camera & keep shadow frustum locked onto current action zone!
    if (this.skyDomeMesh) {
      this.skyDomeMesh.position.copy(this.camera.position);
    }
    for (const fl of this.followShadowLights) {
      const snapX = Math.round(pose.look.x * 2) * 0.5;
      const snapZ = Math.round(pose.look.z * 2) * 0.5;
      fl.light.target.position.set(snapX, 0, snapZ);
      fl.light.position.set(snapX + fl.offset.x, fl.offset.y, snapZ + fl.offset.z);
      fl.light.target.updateMatrixWorld();
    }

    // 5. Render true WebGL 3D scene through HDR + SSAO + Bloom + ACES Filmic + FXAA Post-Composer!
    const reuseShadows = this.reflections.render(this.renderer, this.scene, this.camera);
    const shadows = this.renderer.shadowMap;
    const autoUpdate = shadows.autoUpdate;
    try {
      if (reuseShadows) shadows.autoUpdate = false;
      this.postComposer.render(this.scene, this.camera);
    } finally {
      shadows.autoUpdate = autoUpdate;
    }

    // 6. Composite 2D overlays (letterbox, transitions, radial speed lines, subtitles, titles)
    const c = this.compCtx;
    c.clearRect(0, 0, this.w, this.h);
    c.drawImage(this.canvas, 0, 0, this.w, this.h);

    // Optional anime/action radial speed lines on nitro/stunt shots!
    if (editInfo.shot.speedLines) {
      const intensity = typeof editInfo.shot.speedLines === 'number' ? editInfo.shot.speedLines : 0.35;
      c.save();
      c.strokeStyle = `rgba(255,255,255,${intensity * 0.32})`;
      c.lineWidth = 2;
      const cx = this.w * 0.5, cy = this.h * 0.5;
      const rngS = createRng(1000 + Math.floor(i / 2) * 17);
      for (let sl = 0; sl < 28; sl++) {
        const ang = (sl / 28) * Math.PI * 2 + rngS() * 0.14;
        const r0 = Math.min(this.w, this.h) * (0.36 + rngS() * 0.14);
        const r1 = Math.max(this.w, this.h) * 0.78;
        c.beginPath();
        c.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        c.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        c.stroke();
      }
      c.restore();
    }

    const tr = evalShotTransition(editInfo.shot, editInfo.localT, editInfo.shot.durationSec);
    if (tr) {
      c.save();
      c.fillStyle = tr.type === 'flash_white' ? `rgba(255,255,255,${tr.alpha})` : `rgba(4,6,11,${tr.alpha})`;
      c.fillRect(0, 0, this.w, this.h);
      c.restore();
    }

    if (editInfo.shot.letterbox !== false && this.spec.meta?.letterbox !== false) {
      const bar = Math.round(this.h * 0.08);
      c.fillStyle = '#04060b';
      c.fillRect(0, 0, this.w, bar);
      c.fillRect(0, this.h - bar, this.w, bar);
    }

    for (const d of this.spec.dialogue || []) {
      if (t < d.startSec || t >= d.endSec) continue;
      const mode = d.display || 'both';
      const fade = Math.min(clamp((t - d.startSec) / 0.18, 0, 1), clamp((d.endSec - t) / 0.18, 0, 1));
      const accent = d.color || '#38f2ff';
      const label = (d.speakerName || d.speaker || '').toUpperCase();

      c.save();
      c.globalAlpha = fade;

      if ((mode === 'bubble' || mode === 'both') && d.speaker && this.actors.has(d.speaker)) {
        const hp = this.actors.get(d.speaker).rig.getSocketWorldPosition('head');
        hp.y += 0.55;
        const sc = projectWorldToScreen(hp, this.camera, this.w, this.h);
        if (sc.inFront) {
          c.font = '700 18px "Segoe UI", system-ui, sans-serif';
          const tw = Math.min(460, c.measureText(d.text || '').width + 38);
          const bx = clamp(sc.x - tw / 2, 24, this.w - tw - 24);
          const by = clamp(sc.y - 68, 76, this.h - 190);
          c.fillStyle = 'rgba(248,250,252,0.96)';
          c.strokeStyle = accent;
          c.lineWidth = 3;
          c.beginPath(); c.roundRect ? c.roundRect(bx, by, tw, 50, 14) : c.rect(bx, by, tw, 50); c.fill(); c.stroke();
          const tx = clamp(sc.x, bx + 20, bx + tw - 20);
          c.beginPath(); c.moveTo(tx - 9, by + 48); c.lineTo(tx, by + 64); c.lineTo(tx + 9, by + 48); c.closePath(); c.fill();
          c.fillStyle = '#0f172a';
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(d.text || '', bx + tw / 2, by + 25, tw - 22);
        }
      }

      if (mode === 'subtitle' || mode === 'both') {
        const sy = this.h - (this.spec.meta?.letterbox !== false ? 102 : 46);
        c.font = '700 22px "Segoe UI", system-ui, sans-serif';
        const fullTxt = label ? `${label}:  ${d.text}` : d.text;
        const barW = Math.min(this.w - 80, c.measureText(fullTxt).width + 52);
        const bx = (this.w - barW) / 2;
        c.fillStyle = 'rgba(5,9,18,0.84)';
        c.fillRect(bx, sy - 22, barW, 44);
        c.fillStyle = accent;
        c.fillRect(bx, sy - 22, 6, 44);
        c.textAlign = 'left'; c.textBaseline = 'middle';
        let cursorX = bx + 20;
        if (label) {
          c.fillStyle = accent;
          c.font = '800 18px "Segoe UI", system-ui, sans-serif';
          c.fillText(`${label}`, cursorX, sy);
          cursorX += c.measureText(`${label}`).width + 14;
        }
        c.fillStyle = '#f8fafc';
        c.font = '600 20px "Segoe UI", system-ui, sans-serif';
        c.fillText(d.text || '', cursorX, sy, barW - (cursorX - bx) - 18);
      }
      c.restore();
    }

    for (const ov of this.spec.overlays || []) {
      if (t >= ov.startSec && t < ov.endSec) {
        const fade = Math.min(clamp((t - ov.startSec) / 0.25, 0, 1), ov.holdToEnd ? 1 : clamp((ov.endSec - t) / 0.25, 0, 1));
        c.save();
        c.globalAlpha = fade;
        if (ov.type === 'scoreboard') {
          const bx = 42, by = this.h - 110;
          c.fillStyle = 'rgba(8,14,26,0.90)';
          c.fillRect(bx, by, 440, 50);
          c.fillStyle = ov.accentColor || '#f59e0b';
          c.fillRect(bx, by, 7, 50);
          c.fillStyle = '#ffffff';
          c.font = '800 22px "Segoe UI", system-ui, sans-serif';
          c.textAlign = 'left'; c.textBaseline = 'middle';
          c.fillText(ov.text || '', bx + 20, by + 25);
        } else {
          c.textAlign = 'center';
          c.font = ov.font || `900 ${Math.round(this.h * 0.085)}px "Segoe UI", system-ui, sans-serif`;
          if (ov.glowColor) { c.shadowColor = ov.glowColor; c.shadowBlur = 24; }
          c.fillStyle = ov.color || '#ffffff';
          c.fillText(ov.text || '', this.w * (ov.xRatio ?? 0.5), this.h * (ov.yRatio ?? 0.20));
          if (ov.subtitle) {
            c.shadowBlur = 0;
            c.font = `600 ${Math.round(this.h * 0.028)}px "Segoe UI", system-ui, sans-serif`;
            c.fillStyle = 'rgba(235,245,255,0.88)';
            c.fillText(ov.subtitle, this.w * (ov.xRatio ?? 0.5), this.h * (ov.yRatio ?? 0.20) + 46);
          }
        }
        c.restore();
      }
    }

    if (this.spec.meta?.showCamHud) {
      c.save();
      c.fillStyle = 'rgba(8,14,26,0.72)';
      c.fillRect(this.w - 230, 70, 194, 30);
      c.fillStyle = '#38f2ff';
      c.font = '700 13px "Segoe UI", system-ui, sans-serif';
      c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(`CAM: ${camId} · ${Math.round(pose.fov)}°`, this.w - 218, 85);
      c.restore();
    }
  }

  captureDataURL(type = 'image/png', quality = 0.94) {
    return this.compositeCanvas.toDataURL(type, quality);
  }

  getEvents() {
    const out = [];
    for (const mk of this.spec.syncMarkers || []) {
      if (mk.sfx) out.push({ time: mk.time, type: mk.sfx, intensity: mk.sfxGain ?? 0.85 });
    }
    out.push(...extractAudioCuts(this.editList || []));
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  getRenderQuality() {
    const { enabled, exposure, aoMix, ssaoIntensity, ssaoRadius } = this.postComposer.cfg;
    const mappedMaterials = { procedural: 0, normal: 0, roughness: 0, ambientOcclusion: 0 };
    const materials = new Set();
    this.scene.traverseVisible(obj => {
      if (!obj.isMesh || !obj.geometry?.getAttribute('uv')) return;
      const assigned = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of assigned) if (material?.visible) materials.add(material);
    });
    for (const material of materials) {
      if ([material.map, material.normalMap, material.roughnessMap, material.aoMap].some(map => map?.isDataTexture)) mappedMaterials.procedural++;
      if (material.normalMap && material.normalScale.lengthSq() > 0) mappedMaterials.normal++;
      if (material.roughnessMap) mappedMaterials.roughness++;
      if (material.aoMap && material.aoMapIntensity > 0) mappedMaterials.ambientOcclusion++;
    }
    return {
      toneMapping: 'ACES Filmic',
      pbrMaterials: [...materials].filter(m => m.isMeshStandardMaterial).length,
      hdri: !!this.scene.environment && this.scene.environmentIntensity > 0,
      softShadows: this.scene.children.some(o => o.isLight && o.castShadow && o.shadow?.radius > 1),
      planarReceivers: this.reflections.receivers.length,
      volumetricFog: enabled && this.postComposer.cfg.fogDensity > 0,
      ambientParticles: this.ambientMotes.reduce((n, obj) => n + obj.userData.motesData.phases.length, 0),
      colorGrade: enabled ? this.look.grade : null,
      exposure,
      ssao: enabled && aoMix > 0 && ssaoIntensity > 0 && ssaoRadius > 0,
      mappedMaterials,
    };
  }

  auditScene() {
    const axis = this.spec.continuityAxis;
    const axisReport = axis && axis.a && axis.b
      ? check180Rule(this.editList, this.spec.cameras || {}, { x: axis.a[0], y: axis.a[1], z: axis.a[2] }, { x: axis.b[0], y: axis.b[1], z: axis.b[2] })
      : { ok: true, warnings: [] };
    const contactReport = auditContacts(this.spec.contactEvents || [], (ref, t) => this._resolveNodePosAt(ref, t));
    const frustumReport = auditFrustum(this.editList, (actorId, t, sh) => {
      if (!this.actors.has(actorId)) return null;
      this.renderFrame(Math.min(this.totalFrames - 1, Math.round(t * this.fps)));
      const head = this.actors.get(actorId).rig.getSocketWorldPosition('head');
      const sc = projectWorldToScreen(head, this.camera, this.w, this.h);
      return { inView: sc.inView, headClipped: sc.y < this.h * 0.05 };
    });

    const samples = [];
    const camSamples = [];
    // Cap QA timeline samples to ~360 checks even on 9,000+ frame movies so Phase A audit finishes in < 1.5s!
    const step = Math.max(1, Math.floor(this.totalFrames / 320));
    for (let fi = 0; fi < this.totalFrames; fi += step) {
      const t = fi / this.fps;
      this._updateDoors(t);
      const actorSnaps = [];
      for (const [aid, entry] of this.actors.entries()) {
        const st = this._evalActorState(aid, t);
        const sc = entry.spec.scale ?? 1.0;
        actorSnaps.push({
          id: aid,
          pos: st.pos,
          radius: 0.20 * sc,
          height: 1.76 * sc,
          airborne: !!(entry.spec.airborne || st.isMounted),
        });
      }
      samples.push({ t, actors: actorSnaps });
      const editInfo = resolveEditShot(this.editList, t);
      const camSpec = (this.spec.cameras || {})[editInfo.shot.camera] || { pos: [0, 5, 18], lookAt: [0, 1.2, 0] };
      const cp = this._evalCameraPose(camSpec, editInfo.shot.camera, t, editInfo.localT, editInfo.u);
      const fActor = editInfo.shot.focusActor && this.actors.has(editInfo.shot.focusActor)
        ? this.actors.get(editInfo.shot.focusActor).rig.getSocketWorldPosition('head')
        : null;
      camSamples.push({
        t,
        shotId: editInfo.shot.id,
        focusActor: editInfo.shot.focusActor,
        focusHead: fActor ? { x: fActor.x, y: fActor.y + 0.14, z: fActor.z } : null,
        pos: cp.pos,
        look: cp.look,
      });
    }
    const footSlideReport = auditFootSlide(this.bakedGaits);
    const interpenReport = auditInterpenetration(samples, (t) => this._getActiveSolidBoxes(t));
    const camOccReport = auditCameraOcclusion(
      camSamples,
      (t) => this._getActiveSolidBoxes(t),
      (t) => {
        const out = [];
        for (const [aid, entry] of this.actors.entries()) {
          const st = this._evalActorState(aid, t, true);
          const sc = entry.spec.scale ?? 1.0;
          const r = 0.19 * sc;
          out.push({
            id: aid,
            min: { x: st.pos.x - r, y: st.pos.y + 1.0 * sc, z: st.pos.z - r },
            max: { x: st.pos.x + r, y: st.pos.y + 1.86 * sc, z: st.pos.z + r },
          });
        }
        return out;
      },
    );
    const groundYBase = this.spec.stage?.groundY ?? 0;
    const groundReport = auditGroundContact(samples, () => groundYBase, 0.06);

    return {
      rapierStatus: this.rapierStatus,
      axis180: axisReport,
      contacts: contactReport,
      frustum: frustumReport,
      footSlide: footSlideReport,
      interpenetration: interpenReport,
      cameraOcclusion: camOccReport,
      groundContact: groundReport,
      ok: axisReport.ok && contactReport.ok && footSlideReport.ok && interpenReport.ok && camOccReport.ok,
    };
  }
}
