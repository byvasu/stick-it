// stick-it v2.0 — Unified Single-Source-of-Truth Three.js 3D Stage, Rapier3D physics pre-bake,
// Blender-like multi-cam rig, NLE edit timeline & automated continuity/contact/180° QA.

import * as THREE from './vendor/three.module.js';
import {
  VerletChain3D,
  buildArcLengthTable3D,
  clamp,
  compileTrajectoryChain,
  createRng,
  ease,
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

function build3DNode(spec, matsCache) {
  const matKey = `${spec.color || '#cbd5e1'}|${spec.emissive || ''}|${spec.flat ? 1 : 0}|${spec.texture ? JSON.stringify(spec.texture) : ''}`;
  let mat = matsCache.get(matKey);
  if (!mat) {
    const tex = makeProceduralTexture(spec.texture);
    mat = spec.flat
      ? new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : (spec.color || '#ffffff'), map: tex || undefined, transparent: (spec.opacity ?? 1) < 1, opacity: spec.opacity ?? 1, side: spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide })
      : createToonMaterial(tex ? '#ffffff' : (spec.color || '#cbd5e1'), spec.emissive || null);
    if (tex && !spec.flat) mat.map = tex;
    if ((spec.opacity ?? 1) < 1 && !spec.flat) { mat.transparent = true; mat.opacity = spec.opacity; }
    matsCache.set(matKey, mat);
  }
  const outlineMat = spec.outline ? createOutlineMaterial(spec.outlineColor || '#070a12', spec.outlineThickness ?? 0.025) : null;

  let obj = null;
  switch (spec.type) {
    case 'box': {
      const [w = 1, h = 1, d = 1] = spec.size || [1, 1, 1];
      obj = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      break;
    }
    case 'sphere': {
      obj = new THREE.Mesh(new THREE.SphereGeometry(spec.radius ?? 0.5, 18, 14), mat);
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
      obj = new THREE.Mesh(new THREE.TorusGeometry(spec.radius ?? 2, spec.tube ?? 0.08, 10, spec.radialSegs ?? 48), mat);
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
      obj = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: spec.depth ?? 0.3, bevelEnabled: !!spec.bevel }), mat);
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
      for (const ch of spec.children || []) obj.add(build3DNode(ch, matsCache));
      break;
    }
    case 'instanced_crowd': {
      // Single-draw-call 3D crowd around a ring/stadium bowl or grid!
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
    });
    this.renderer.setSize(this.w, this.h, false);
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    const bg = sceneSpec.stage?.background || '#0a1222';
    this.scene.background = new THREE.Color(bg);
    if (sceneSpec.stage?.fog) {
      this.scene.fog = new THREE.FogExp2(sceneSpec.stage.fog.color || bg, sceneSpec.stage.fog.density ?? 0.012);
    }

    this.camera = new THREE.PerspectiveCamera(45, this.w / this.h, 0.1, 250);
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
    this.solidAABBs = [];
    this.bakedGaits = [];
    this.trackGaits = new Map();
    this.ownedProps = [];
    this.ambientMotes = [];
    this.editList = sceneSpec.acts ? flattenActsToEdit(sceneSpec.acts) : (sceneSpec.edit || []);

    this._buildSkyDome();
    this._buildLights();
    this._buildStage();
    this._buildActors();
    this._prebakeGaits3D();
    this._buildOwnedProps();
    this._buildTrajectories();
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
  }

  _getActiveSolidBoxes(t) {
    const out = [];
    for (const b of this.solidAABBs) {
      if (b.doorRef) {
        // Dynamic opening door: only blocks movement when mostly closed (< 55% open)!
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
      const mesh = buildCompoundAsset(pSpec) || build3DNode(pSpec, this.matsCache);
      this.scene.add(mesh);
      this.ownedProps.push({ spec: pSpec, mesh });
    }
  }

  _prebakeCloth3D() {
    // Pre-bake deterministic 3D Verlet cloth capes/scarves attached to actor sockets (frame = f(t)).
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
        const sim = new VerletChain3D(count, segLen, { damping: cs.damping ?? 0.90, gravity: cs.gravity ?? 9.81 });
        const frames = [];
        for (let fi = 0; fi < this.totalFrames; fi++) {
          const t = fi * dt;
          this._evalActorState(id, t, true);
          const anchor = entry.rig.getSocketWorldPosition(socketId);
          sim.step({ x: anchor.x, y: anchor.y, z: anchor.z }, dt, { x: wind[0], y: wind[1], z: wind[2] }, t);
          frames.push(sim.snapshot());
        }
        // Build ribbon BufferGeometry (2 vertices per chain node, quads along chain)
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
    this.scene.add(buildPaintedSkyDome(sd));
  }

  _buildVfx3d() {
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
          map: createSoftGlowSpriteTexture(),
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
      }
    }
  }

  _buildLights() {
    const lights = this.spec.stage?.lights || [
      { type: 'ambient', color: '#8ea8cc', intensity: 0.72 },
      { type: 'directional', color: '#fff4dc', intensity: 1.8, pos: [14, 24, 18], castShadow: true },
      { type: 'directional', color: '#58a6ff', intensity: 0.65, pos: [-16, 12, -14], castShadow: false },
    ];
    for (const l of lights) {
      if (l.type === 'ambient') {
        this.scene.add(new THREE.AmbientLight(l.color || '#ffffff', l.intensity ?? 0.6));
      } else if (l.type === 'directional') {
        const dl = new THREE.DirectionalLight(l.color || '#ffffff', l.intensity ?? 1.5);
        dl.position.set(...(l.pos || [10, 20, 10]));
        if (l.castShadow) {
          dl.castShadow = true;
          dl.shadow.mapSize.set(1024, 1024);
          dl.shadow.camera.left = -28; dl.shadow.camera.right = 28;
          dl.shadow.camera.top = 28; dl.shadow.camera.bottom = -28;
          dl.shadow.camera.near = 1; dl.shadow.camera.far = 90;
        }
        this.scene.add(dl);
      } else if (l.type === 'hemisphere') {
        this.scene.add(new THREE.HemisphereLight(l.skyColor || '#bae6fd', l.groundColor || '#1e293b', l.intensity ?? 0.75));
      } else if (l.type === 'spot') {
        const sl = new THREE.SpotLight(l.color || '#fde68a', l.intensity ?? 3.5, l.distance ?? 60, ((l.angleDeg ?? 28) * Math.PI) / 180, l.penumbra ?? 0.45);
        sl.position.set(...(l.pos || [0, 14, 4]));
        if (l.target) { sl.target.position.set(...l.target); this.scene.add(sl.target); }
        sl.castShadow = !!l.castShadow;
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
      const obj = buildEnvNode(node) || buildCompoundAsset(node) || build3DNode(node, this.matsCache);
      this.scene.add(obj);
      obj.updateMatrixWorld(true);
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
    // Include explicit stage.colliders[] for QA if tagged solid!
    for (const sc of this.spec.stage?.colliders || []) {
      if (sc.solidQa) {
        const b = makeAABB(sc.pos || [0, 1, 0], sc.size || [1, 1, 1], true);
        this.solidAABBs.push({ id: sc.id || 'collider', ...b, walkable: !!sc.walkable, transparent: !!sc.transparent });
      }
    }
  }

  _buildActors() {
    for (const aSpec of this.spec.actors || []) {
      const rig = buildStickRig3D(aSpec);
      // Attach any 3D primitive assets straight onto named 3D sockets!
      for (const att of aSpec.attachments || []) {
        const sock = rig.sockets[att.socket || 'hand_r'];
        const assetSpec = att.asset ? this.assets[att.asset] : att.node;
        if (!sock || !assetSpec) continue;
        const mesh = build3DNode(assetSpec, this.matsCache);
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
      this.trajectories.set(tr.id, { spec: tr, compiled });

      // Visual mesh (e.g. ball, projectile, drone, orb)
      const meshSpec = tr.mesh || { type: 'sphere', radius: 0.14, color: '#ff3b5c', emissive: '#ff3b5c', outline: true };
      const mesh = build3DNode(meshSpec, this.matsCache);
      this.scene.add(mesh);
      this.trajMeshes.set(tr.id, mesh);

      // Dynamic glowing trail ribbon!
      if (tr.trail !== false) {
        const pts = [];
        for (let k = 0; k < 24; k++) pts.push(new THREE.Vector3());
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const lMat = new THREE.LineBasicMaterial({ color: tr.trailColor || '#ffd166', transparent: true, opacity: 0.85 });
        const line = new THREE.Line(geo, lMat);
        this.scene.add(line);
        this.trailLines.set(tr.id, line);
      }
    }
  }

  _buildCameras() {
    for (const [id, cam] of Object.entries(this.spec.cameras || {})) {
      if (cam.spline && cam.spline.length >= 2) {
        this.splineTables.set(id, buildArcLengthTable3D(cam.spline, 96));
      }
    }
  }

  _build2DOverlayCanvas() {
    // Clean compositing canvas for 2D titles/scorebugs/letterbox on top of WebGL output!
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCanvas.width = this.w;
    this.compositeCanvas.height = this.h;
    this.compCtx = this.compositeCanvas.getContext('2d');
  }

  /**
   * Optional Rapier3D deterministic physics bake for rigid-body debris/props in 3D!
   */
  async bakeRapierIfNeeded() {
    const rbSpecs = this.spec.rapierBodies || [];
    if (!rbSpecs.length) return;
    try {
      const RAPIER = await import('./vendor/rapier.mjs');
      await RAPIER.init();
      const world = new RAPIER.World({ x: 0, y: -(this.spec.stage?.gravity ?? 9.81), z: 0 });
      // Static ground plane at y = 0
      world.createCollider(RAPIER.ColliderDesc.cuboid(120, 0.5, 120).setTranslation(0, -0.5, 0));
      // Static Rapier colliders from stage.colliders[] so debris/props bounce off REAL walls/ramps!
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
      const dt = 1 / this.fps;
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

    let gaitSample = null;
    for (let ti = 0; ti < tracks.length; ti++) {
      const tr = tracks[ti];
      if (t >= tr.startSec && t <= tr.startSec + tr.durationSec) {
        motion = tr.motion || 'idle';
        localT = t - tr.startSec;
        dur = tr.durationSec;
        params = tr.params || {};
        const key = `${id}#${ti}`;
        if (this.trackGaits.has(key)) {
          gaitSample = sampleGait3D(this.trackGaits.get(key), localT);
          pos = gaitSample.rootPos;
          rotYDeg = tr.rotYDeg ?? gaitSample.yawDeg;
        } else {
          const u = clamp(localT / Math.max(0.001, dur), 0, 1);
          const p0 = tr.startPos ? { x: tr.startPos[0], y: tr.startPos[1], z: tr.startPos[2] } : pos;
          const p1 = tr.endPos ? { x: tr.endPos[0], y: tr.endPos[1], z: tr.endPos[2] } : p0;
          pos = lerp3(p0, p1, ease(tr.ease || 'linear', u));
          if (tr.rotYDeg != null) rotYDeg = tr.rotYDeg;
          else if (tr.endPos && (p1.x !== p0.x || p1.z !== p0.z)) rotYDeg = (Math.atan2(p1.x - p0.x, p1.z - p0.z) * 180) / Math.PI;
        }
        break;
      }
      if (t > tr.startSec + tr.durationSec && tr.endPos) {
        pos = { x: tr.endPos[0], y: tr.endPos[1], z: tr.endPos[2] };
        if (tr.rotYDeg != null) rotYDeg = tr.rotYDeg;
        motion = tr.holdMotion || 'idle';
      }
    }

    // Auto-speak pulse & mouth animation driven directly by scene.dialogue[]!
    let isSpeaking = false;
    for (const d of this.spec.dialogue || []) {
      if (d.speaker === id && d.autoSpeakAnim !== false && t >= d.startSec && t < d.endSec) {
        isSpeaking = true;
        if (motion === 'idle') motion = 'speak_pulse';
        params = { ...params, speaking: true };
        break;
      }
    }

    rig.root.position.set(pos.x, pos.y, pos.z);
    rig.root.rotation.y = (rotYDeg * Math.PI) / 180;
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

    // Optional active 3D head lookAt constraint (turns head smoothly toward listener/object!)
    if (!skipConstraints) {
      for (const con of this.spec.constraints || []) {
        if (con.type === 'lookAt' && con.actor === id) {
          const tp = Array.isArray(con.target) ? { x: con.target[0], y: con.target[1], z: con.target[2] } : this._resolveNodePosAt(con.target, t);
          if (tp) {
            const worldYaw = Math.atan2(tp.x - pos.x, tp.z - pos.z);
            const localYaw = worldYaw - (rotYDeg * Math.PI) / 180;
            rig.headPivot.rotation.y = clamp(localYaw, -0.95, 0.95);
          }
        }
      }
    }
    return { pos, rotYDeg, motion, isSpeaking };
  }

  _resolveNodePosAt(nodeRef, t) {
    // Handles trajectory IDs ("ball") OR actor sockets ("striker.hand_r")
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
    if (camSpec.spline && this.splineTables.has(camId)) {
      pos = sampleSplineConstSpeed3D(this.splineTables.get(camId), ease(camSpec.ease || 'sine_in_out', u));
    } else if (camSpec.orbit) {
      const o = camSpec.orbit;
      const c = o.center || [0, 1.2, 0];
      const ang = ((o.startDeg ?? 0) + (o.speedDegPerSec ?? 22) * localT) * (Math.PI / 180);
      pos = {
        x: c[0] + Math.cos(ang) * (o.radius ?? 10),
        y: (o.height ?? 3.5),
        z: c[2] + Math.sin(ang) * (o.radius ?? 10),
      };
    }

    let look = camSpec.lookAt ? { x: camSpec.lookAt[0], y: camSpec.lookAt[1], z: camSpec.lookAt[2] } : { x: 0, y: 1.1, z: 0 };
    if (camSpec.trackTarget) {
      const tp = this._resolveNodePosAt(camSpec.trackTarget, t);
      if (tp) {
        const off = camSpec.trackOffset || [0, 0, 0];
        look = { x: tp.x + off[0], y: tp.y + off[1], z: tp.z + off[2] };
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

    // 0. Update articulated doors/hinges
    this._updateDoors(t);

    // 0b. Animate soft ambient floating motes/fireflies
    for (const motes of this.ambientMotes) {
      const md = motes.userData.motesData;
      const arr = motes.geometry.attributes.position.array;
      for (let k = 0; k < md.phases.length; k++) {
        const ph = md.phases[k];
        arr[k * 3] = md.base[k * 3] + Math.sin(t * md.driftSpeed + ph) * md.driftAmp;
        arr[k * 3 + 1] = md.base[k * 3 + 1] + Math.cos(t * md.driftSpeed * 0.7 + ph * 1.3) * (md.driftAmp * 0.6);
        arr[k * 3 + 2] = md.base[k * 3 + 2] + Math.sin(t * md.driftSpeed * 0.5 + ph * 0.7) * md.driftAmp;
      }
      motes.geometry.attributes.position.needsUpdate = true;
    }

    // 1. Update all actors in the SAME 3D world
    for (const id of this.actors.keys()) this._evalActorState(id, t);

    // 1a. Update single-owner props (world -> actorA.hand_r -> actorB.hand_r, zero double-render/float!)
    for (const op of this.ownedProps) {
      const state = resolvePropOwnerAt(op.spec.ownership || [], t);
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
        }
      }
    }

    // 1b. Update pre-baked 3D Verlet cloth capes/scarves (width aligned to actor facing axis!)
    for (const cloth of this.clothSims.values()) {
      const nodes = cloth.frames[i];
      if (!nodes) continue;
      const entry = this.actors.get(cloth.actorId);
      const yaw = entry ? entry.rig.root.rotation.y : 0;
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

    // 2. Update all C0-continuous trajectories + glowing trails
    for (const [id, entry] of this.trajectories.entries()) {
      const p = sampleTrajectoryChain(entry.compiled, t);
      const mesh = this.trajMeshes.get(id);
      mesh.position.set(p.x, p.y, p.z);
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

    // 3b. Update 3D VFX (beam_3d, lightning_3d, particle_burst_3d)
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
      }
    }

    // 4. Resolve active camera from NLE edit[] timeline
    const editInfo = resolveEditShot(this.editList, t);
    const camId = editInfo.shot.camera;
    const camSpec = (this.spec.cameras || {})[camId] || { pos: [0, 5, 18], lookAt: [0, 1.2, 0] };
    let pose = this._evalCameraPose(camSpec, camId, t, editInfo.localT, editInfo.u);

    // Smooth camera blend across transition window if requested
    if (editInfo.prevShot && editInfo.blendFrac < 1) {
      const pCamSpec = (this.spec.cameras || {})[editInfo.prevShot.camera];
      if (pCamSpec) {
        const pPose = this._evalCameraPose(pCamSpec, editInfo.prevShot.camera, t, editInfo.prevShot.durationSec, 1);
        const f = ease('cubic_in_out', editInfo.blendFrac);
        pose = { pos: lerp3(pPose.pos, pose.pos, f), look: lerp3(pPose.look, pose.look, f), fov: lerp(pPose.fov, pose.fov, f), rollDeg: lerp(pPose.rollDeg, pose.rollDeg, f) };
      }
    }

    // Apply decaying trauma shake from syncMarkers[]
    let shake = 0;
    for (const mk of this.spec.syncMarkers || []) {
      if (t >= mk.time && t - mk.time < 0.45 && mk.cameraShake) {
        const k = 1 - (t - mk.time) / 0.45;
        shake = Math.max(shake, mk.cameraShake * k * k);
      }
    }
    const sx = shake * 0.28 * Math.sin(t * 62);
    const sy = shake * 0.22 * Math.cos(t * 54);

    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(pose.pos.x + sx, pose.pos.y + sy, pose.pos.z);
    this.camera.lookAt(pose.look.x, pose.look.y, pose.look.z);
    if (pose.rollDeg) this.camera.rotateZ((pose.rollDeg * Math.PI) / 180);

    // 5. Render true WebGL 3D scene
    this.renderer.render(this.scene, this.camera);

    // 6. Composite 2D overlays (letterbox, transitions, 3D-projected speech bubbles, subtitles, titles)
    const c = this.compCtx;
    c.clearRect(0, 0, this.w, this.h);
    c.drawImage(this.canvas, 0, 0, this.w, this.h);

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

    // Render character-wise dialogue[] (3D-projected speech bubbles + cinema subtitle bar!)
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
          // Pointer triangle aimed at speaker head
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

    // Subtle camera POV debug badge in top-right when enabled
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
      return { inView: sc.inView, headClipped: sc.y < this.h * 0.06 };
    });

    // HARD QA GATES (v3.0): footSlide, interpenetration, cameraOcclusion, groundContact!
    const samples = [];
    const camSamples = [];
    const step = Math.max(1, Math.floor(this.fps / 6)); // ~6 Hz timeline sampling
    for (let fi = 0; fi < this.totalFrames; fi += step) {
      const t = fi / this.fps;
      this._updateDoors(t);
      const actorSnaps = [];
      for (const [aid, entry] of this.actors.entries()) {
        const st = this._evalActorState(aid, t);
        const sc = entry.spec.scale ?? 1.0;
        actorSnaps.push({ id: aid, pos: st.pos, radius: 0.20 * sc, height: 1.76 * sc, airborne: !!entry.spec.airborne });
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
    // Check BOTH solid stage meshes AND foreground non-focus actors blocking the focus speaker's face!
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
