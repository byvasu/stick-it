// stick-it v0.3 unified scene-graph, dynamics, socket-attachment & crowd renderer.
// 100% primitives-first & zero scenario bias, while staying fully backwards-compatible with v0.2 scenes.

import { VerletChain, clamp, createRng, ease, lerp } from './math.js';
import { blendPoses, getSocketTransform, resolveProportions, solveRigWorld } from './rig.js';
import { collectTrackEvents, evaluateMotion } from './motions.js';
import { drawWorldBackground, drawWorldGround, drawWorldProps, getPalette } from './worlds.js';
import { resolveVisuals } from './visuals.js';
import { actorFinish, limbPaint, headPaint, makeMotes, drawAtmosphere, gradeFrame } from './lighting2d.js';
import { drawBladeSmearArc, drawParticles, drawSpeedLines, drawWeather, spawnBurstParticles, stepParticles } from './effects.js';
import { drawLetterbox, drawVignette, evaluateCamera, resolveShot } from './camera.js';
import { drawNode, expandInstancer } from './primitives.js';
import {
  VerletCloth,
  bakeRigidDebris,
  drawBeamRay,
  drawFractalPath,
  drawRigidDebris,
  drawShellDome,
  drawVerletCloth,
  stepRigidDebris,
} from './dynamics.js';
import {
  BoidsFlock,
  CirclePhysicsWorld,
  Pendulum,
  evalAnalyticalSpring,
  sampleBallistic,
  solveBallisticArc,
} from './physics.js';
import { auditFootSlide2D, prebakeFootLockedGait2D } from './locomotion2d.js';

function evalActorTrackState(actor, t, clipRegistry) {
  const tracks = actor.tracks || [];
  if (!tracks.length) {
    return { x: actor.x ?? 400, y: actor.y ?? 0, facing: actor.facing === 'left' ? -1 : 1, pose: evaluateMotion(actor.defaultMotion || 'idle_breathe', t + (actor._phaseOffset ?? 0), 2.4, actor.defaultMotionParams || {}, clipRegistry), trackId: actor.defaultMotion || 'idle_breathe' };
  }

  let active = tracks[tracks.length - 1];
  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    if (t >= tr.startSec && t < tr.startSec + tr.durationSec) {
      active = tr;
      break;
    }
  }

  const localT = clamp(t - active.startSec, 0, active.durationSec);
  const u = active.durationSec > 0 ? localT / active.durationSec : 0;
  const x0 = active.startPos?.[0] ?? actor.x ?? 400;
  const y0 = active.startPos?.[1] ?? actor.y ?? 0;
  const x1 = active.endPos?.[0] ?? x0;
  const y1 = active.endPos?.[1] ?? y0;
  const posEase = active.params?.posEase || 'linear';
  const x = lerp(x0, x1, ease(posEase, u));
  const y = lerp(y0, y1, ease(posEase, u));
  const facing = (active.facing || actor.facing) === 'left' ? -1 : 1;

  let pose = evaluateMotion(active.motion, localT + (actor._phaseOffset ?? 0), active.durationSec, active.params || {}, clipRegistry);

  const idx = tracks.indexOf(active);
  const blendIn = active.blendInSec ?? 0.14;
  if (idx > 0 && localT < blendIn && blendIn > 0) {
    const prev = tracks[idx - 1];
    const prevPose = evaluateMotion(prev.motion, prev.durationSec + (actor._phaseOffset ?? 0), prev.durationSec, prev.params || {}, clipRegistry);
    pose = blendPoses(prevPose, pose, ease('sine_in_out', localT / blendIn));
  }

  return { x, y, facing, pose, trackId: active.motion, activeTrack: active };
}

function expandAllActors(scene, defaultGroundY) {
  const list = [...(scene.actors || [])];
  for (const grp of scene.actorGroups || []) {
    const proto = grp.prototype || {};
    const places = expandInstancer(grp);
    places.forEach((pl, i) => {
      list.push({
        ...proto,
        id: `${grp.id}_${i}`,
        heightPx: (proto.heightPx ?? 210) * pl.scale,
        color: pl.color || proto.color,
        x: pl.x,
        y: pl.y - defaultGroundY,
        facing: grp.facing || proto.facing || 'right',
        _phaseOffset: pl.phaseOffset,
        _isCrowd: true,
        _sortY: pl.y,
      });
    });
  }
  return list;
}

/**
 * Deterministic pre-bake pass for both v0.2 legacy scenes and v0.3 primitive scene-graph scenes.
 */
export function bakeScene(scene, clipRegistry = {}) {
  const meta = scene.meta;
  const fps = meta.fps || 24;
  const durationSec = meta.durationSec || 6;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const w = meta.width || 1280;
  const h = meta.height || 720;
  const world = scene.world || { preset: 'abstract_spotlight_void', groundYRatio: 0.80 };
  const groundY = Math.round(h * (world.groundYRatio ?? 0.80));
  const pal = getPalette(world);
  const rng = createRng(meta.seed ?? 42);
  const surface = world.preset === 'neon_rain_city' ? 'puddle' : 'concrete';

  const allActors = expandAllActors(scene, groundY);
  const look = resolveVisuals(scene);
  const finishes = new Map(allActors.map(a => [a, look.shading ? actorFinish(a, pal) : null]));
  const motes = look.particles ? makeMotes(meta.seed ?? 42) : [];
  const assets = scene.assets || {};

  // Collect events from actor tracks + explicit v0.3 syncMarkers
  const events = [];
  for (const actor of allActors) {
    if (actor._isCrowd) continue;
    for (const tr of actor.tracks || []) {
      events.push(...collectTrackEvents(tr, actor.id, surface));
    }
  }
  for (const mk of scene.syncMarkers || []) {
    events.push({
      time: mk.time,
      type: mk.sfx || '__marker__',
      intensity: mk.sfxGain ?? 0.85,
      cameraShake: mk.cameraShake || 0,
      hitstopSec: mk.hitstopSec || 0,
      invertFlash: !!mk.invertFlash,
      flashWhite: !!mk.flashWhite,
      vfx: mk.vfx || null,
      actorId: mk.actorId || allActors[0]?.id,
    });
  }
  events.sort((a, b) => a.time - b.time);

  // Initialize Verlet chains & cloths (from legacy accessories AND general v0.3 attachments!)
  const dynamicSims = new Map();
  for (const actor of allActors) {
    const hPx = actor.heightPx || 240;
    const sims = [];

    // Legacy v0.2 scarf/headband shorthand
    const acc = actor.accessories || [];
    if (acc.includes('scarf')) {
      sims.push({
        id: 'scarf',
        kind: 'chain',
        socket: 'neck',
        layer: 'back',
        color: actor.accentColor || pal.scarfColor || '#ff2d6b',
        width: Math.max(5, hPx * 0.042),
        sim: new VerletChain(8, hPx * 0.072, { damping: 0.90, gravity: 480, windScale: 1.4 }),
      });
    }
    if (acc.includes('headband_tails')) {
      sims.push({
        id: 'headband_tails',
        kind: 'chain',
        socket: 'head',
        layer: 'back',
        color: actor.accentColor || pal.accent || '#38f2ff',
        width: Math.max(4, hPx * 0.024),
        sim: new VerletChain(5, hPx * 0.055, { damping: 0.89, gravity: 240, windScale: 1.9 }),
      });
    }

    // v0.3 general socket dynamics (chain / cloth attachments on ANY socket!)
    for (const att of actor.attachments || []) {
      if (att.cloth) {
        const c = att.cloth;
        sims.push({
          id: att.id || `cloth_${sims.length}`,
          kind: 'cloth',
          socket: att.socket || 'back',
          layer: att.layer || 'back',
          offsetX: att.offsetX || 0,
          offsetY: att.offsetY || 0,
          startSec: att.startSec,
          endSec: att.endSec,
          windScale: c.windScale ?? 1.0,
          baseWindX: c.windX ?? -260,
          sim: new VerletCloth(c.rows ?? 6, (c.length ?? 0.56) * hPx, {
            topWidth: (c.topWidth ?? 0.08) * hPx,
            bottomWidth: (c.bottomWidth ?? 0.30) * hPx,
            damping: c.damping ?? 0.91,
            gravity: c.gravity ?? 760,
            color: c.color || actor.accentColor || '#c93b2b',
            highlightColor: c.highlightColor || null,
          }),
        });
      } else if (att.chain) {
        const c = att.chain;
        sims.push({
          id: att.id || `chain_${sims.length}`,
          kind: 'chain',
          socket: att.socket || 'neck',
          layer: att.layer || 'back',
          color: c.color || actor.accentColor || '#ff2d6b',
          width: Math.max(3, (c.width ?? 0.036) * hPx),
          sim: new VerletChain(c.count ?? 7, (c.segmentLen ?? 0.065) * hPx, {
            damping: c.damping ?? 0.90,
            gravity: c.gravity ?? 620,
            windScale: c.windScale ?? 1.2,
          }),
        });
      }
    }

    dynamicSims.set(actor.id, sims);
  }

  // Initialize any world-level rigid_debris FX sims
  const debrisSims = new Map();
  for (const fx of scene.fx || []) {
    if (fx.type === 'rigid_debris') {
      debrisSims.set(fx.id || `debris_${debrisSims.size}`, { fx, sim: bakeRigidDebris(fx, groundY), started: false });
    }
  }

  // Initialize v0.4 deterministic physics simulations (pendulum, circle_world, boids_flock, ballistic_arc)
  const physSims = (scene.physics || []).map((spec, idx) => {
    const id = spec.id || `phys_${idx}`;
    if (spec.type === 'pendulum') {
      return { id, spec, sim: new Pendulum(((spec.startDeg ?? 48) * Math.PI) / 180, { length: spec.length ?? 180, gravity: spec.gravity ?? 980, damping: spec.damping ?? 0.996 }) };
    }
    if (spec.type === 'circle_world') {
      const cw = new CirclePhysicsWorld({ gravity: spec.gravity ?? 980, bounds: { xMin: spec.xMin ?? 40, xMax: spec.xMax ?? w - 40, yFloor: spec.yFloor ?? groundY } });
      for (const b of spec.bodies || []) cw.addBody(b);
      return { id, spec, sim: cw };
    }
    if (spec.type === 'boids_flock') {
      return { id, spec, sim: new BoidsFlock(spec.count ?? 14, { bounds: spec.bounds || [0, 40, w, groundY * 0.5], maxSpeed: spec.maxSpeed ?? 190, seed: spec.seed ?? 42 }) };
    }
    if (spec.type === 'ballistic_arc') {
      const start = { x: spec.start[0], y: spec.start[1] };
      const target = { x: spec.target[0], y: spec.target[1] };
      return { id, spec, start, target, sol: solveBallisticArc(start, target, spec.apexHeight ?? 160, spec.gravity ?? 980) };
    }
    return null;
  }).filter(Boolean);

  const dt = 1 / fps;
  // v3.1: Pre-bake ZERO-SLIDE foot-locked 2D IK gait tables for walk_ik / run_ik tracks!
  const gait2DMap = new Map();
  const bakedGait2DList = [];
  for (const actor of allActors) {
    if (actor._isCrowd) continue;
    const hPx = actor.heightPx || 240;
    const tracks = actor.tracks || [];
    for (let ti = 0; ti < tracks.length; ti++) {
      const tr = tracks[ti];
      if ((tr.motion === 'walk_ik' || tr.motion === 'run_ik') && tr.startPos && tr.endPos) {
        const isRun = tr.motion === 'run_ik';
        const bakedG = prebakeFootLockedGait2D({
          x0: tr.startPos[0],
          x1: tr.endPos[0],
          groundY: groundY + (tr.startPos[1] ?? 0),
          durationSec: tr.durationSec ?? 1.0,
          fps,
          hipHeight: hPx * (isRun ? 0.39 : 0.42),
          stepLength: hPx * (isRun ? 0.42 : 0.29),
          stepHeight: hPx * (isRun ? 0.14 : 0.085),
          easeName: tr.params?.posEase || 'sine_in_out',
        });
        gait2DMap.set(`${actor.id}#${ti}`, bakedG);
        bakedGait2DList.push({ actorId: actor.id, frames: bakedG.frames });
      }
    }
  }

  // v3.1: Pre-warm 2D Verlet scarves/chains & cloths for 24 gravity sub-steps before frame 0
  // so they drape naturally on frame 0 instead of shooting out horizontally!
  const prewarmed = new Set();

  const particles = [];
  let trauma = 0;
  let invertFlashRemaining = 0;
  let whiteFlashRemaining = 0;
  let hitstopRemaining = 0;
  let animTime = 0;
  let nextEventIdx = 0;
  const frames = [];

  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;

    let speedLinesAmt = 0;
    while (nextEventIdx < events.length && events[nextEventIdx].time <= t + 0.0001) {
      const ev = events[nextEventIdx++];
      if (ev.cameraShake) trauma = Math.min(1.0, trauma + ev.cameraShake);
      if (ev.invertFlash) invertFlashRemaining = 1;
      if (ev.flashWhite) whiteFlashRemaining = 2;
      if (ev.hitstopSec) hitstopRemaining = Math.max(hitstopRemaining, ev.hitstopSec);

      const act = allActors.find((a) => a.id === ev.actorId) || allActors[0];
      if (ev.vfx && act) {
        const st = evalActorTrackState(act, t, clipRegistry);
        spawnBurstParticles(particles, rng, st.x, groundY + st.y, ev.vfx, act.accentColor || pal.accent);
      }
    }

    if (hitstopRemaining > 0) hitstopRemaining -= dt;
    else animTime += dt;

    const poseTime = meta.stepOnTwos ? Math.floor((animTime * fps) / 2) * (2 / fps) : animTime;

    const actorSnapshots = [];
    for (const actor of allActors) {
      const st = evalActorTrackState(actor, poseTime, clipRegistry);
      const hPx = actor.heightPx || 240;
      const props = resolveProportions(actor);
      // Apply zero-slide world-locked 2D foot IK when active track is walk_ik / run_ik!
      if (st.activeTrack && actor.tracks) {
        const ti = actor.tracks.indexOf(st.activeTrack);
        const gk = `${actor.id}#${ti}`;
        if (gait2DMap.has(gk)) {
          const g = gait2DMap.get(gk);
          const localT = clamp(poseTime - st.activeTrack.startSec, 0, st.activeTrack.durationSec);
          const fi = clamp(Math.round(localT / Math.max(1e-4, g.dt)), 0, g.frames.length - 1);
          const gf = g.frames[fi];
          st.x = gf.hip.x;
          const floorY = groundY + st.y;
          st.pose.pelvis = { x: 0, y: (gf.hip.y - floorY) / hPx };
          st.pose.footL = { x: ((gf.lFoot.x - st.x) / hPx) * st.facing, y: (gf.lFoot.y - floorY) / hPx };
          st.pose.footR = { x: ((gf.rFoot.x - st.x) / hPx) * st.facing, y: (gf.rFoot.y - floorY) / hPx };
        }
      }
      const rig = solveRigWorld(st.pose, st.x, groundY + st.y, hPx, st.facing, props);

      // Universal per-joint floor clamp for primary actors (skip instanced depth-crowd rows)
      if (!actor._isCrowd && meta.groundClamp !== false) {
        const floorY = groundY + st.y;
        const hr = hPx * (props.headRadius || 0.095);
        for (const [jid, pt] of Object.entries(rig.joints)) {
          const limit = jid === 'head' ? floorY - hr : floorY - 3;
          if (pt.y > limit) pt.y = limit;
        }
      }

      if (!actor._isCrowd && (st.trackId === 'run_cycle' || st.trackId === 'power_slide' || st.trackId === 'sword_slash_arc')) {
        speedLinesAmt = Math.max(speedLinesAmt, st.trackId === 'run_cycle' ? 0.50 : 0.85);
      }

      const sims = dynamicSims.get(actor.id) || [];
      const chainSnaps = [];
      const clothSnaps = [];
      for (const s of sims) {
        const sock = getSocketTransform(rig, s.socket, groundY);
        const ax = sock.x + (s.offsetX || 0) * hPx * st.facing;
        const ay = sock.y + (s.offsetY || 0) * hPx;
        if (s.kind === 'chain') {
          const isFast = st.trackId === 'run_cycle' || st.trackId === 'run_ik' || st.trackId === 'power_slide' || st.trackId === 'jump_arc' || st.trackId === 'sword_slash_arc';
          const windX = isFast ? -1450 * st.facing : (st.trackId === 'walk_cycle' || st.trackId === 'walk' || st.trackId === 'walk_ik' || st.trackId === 'bvh_clip' || st.trackId === 'locomote') ? -240 * st.facing : -90 * st.facing;
          s.sim.gravity = isFast ? 420 : 1250;
          const warmKey = `${actor.id}:${s.id}`;
          if (!prewarmed.has(warmKey)) {
            prewarmed.add(warmKey);
            for (let wk = 0; wk < 24; wk++) s.sim.step(ax, ay, 1 / 72, windX * 0.25, 0, 0);
          }
          for (let k = 0; k < 3; k++) s.sim.step(ax, ay, dt / 3, windX, -40, t);
          chainSnaps.push({ id: s.id, layer: s.layer, color: s.color, width: s.width, points: s.sim.snapshot() });
        } else if (s.kind === 'cloth') {
          const windX = s.baseWindX * st.facing;
          const warmKey = `${actor.id}:${s.id}`;
          if (!prewarmed.has(warmKey)) {
            prewarmed.add(warmKey);
            for (let wk = 0; wk < 24; wk++) s.sim.step(ax, ay, 1 / 72, windX * 0.35, 0, 0, st.facing);
          }
          for (let k = 0; k < 3; k++) s.sim.step(ax, ay, dt / 3, windX, 0, t, st.facing);
          clothSnaps.push({ id: s.id, layer: s.layer, startSec: s.startSec, endSec: s.endSec, snap: s.sim.snapshot() });
        }
      }

      actorSnapshots.push({
        id: actor.id,
        finish: finishes.get(actor),
        color: actor.color || pal.actorPrimary,
        rimColor: actor.rimColor !== undefined ? actor.rimColor : pal.actorRim,
        accentColor: actor.accentColor || pal.scarfColor,
        heldProp: actor.heldProp || null,
        attachments: actor.attachments || [],
        trackId: st.trackId,
        x: st.x,
        y: st.y,
        _sortY: actor._sortY ?? groundY,
        rig,
        chains: chainSnaps,
        cloths: clothSnaps,
      });
    }

    // Sort actors back-to-front by ground depth for clean crowds!
    actorSnapshots.sort((a, b) => a._sortY - b._sortY);

    // Step rigid debris sims
    const debrisSnaps = [];
    for (const [id, d] of debrisSims.entries()) {
      const start = d.fx.startSec ?? 0;
      const end = d.fx.endSec ?? durationSec;
      if (t >= start && t <= end) {
        stepRigidDebris(d.sim, dt);
        const fade = end - t < 0.4 ? Math.max(0, (end - t) / 0.4) : 1;
        debrisSnaps.push({ id, alpha: fade, pieces: d.sim.pieces.map((p) => ({ ...p })) });
      }
    }

    stepParticles(particles, dt);

    // Step v0.4 physics sims & capture pure immutable snapshots
    const physSnaps = [];
    for (const ps of physSims) {
      if (ps.spec.type === 'pendulum') {
        ps.sim.step(dt);
        physSnaps.push({ type: 'pendulum', spec: ps.spec, bob: ps.sim.bobPos(ps.spec.pivotX ?? w * 0.5, ps.spec.pivotY ?? 0) });
      } else if (ps.spec.type === 'circle_world') {
        for (let k = 0; k < 2; k++) ps.sim.step(dt / 2);
        physSnaps.push({ type: 'circle_world', spec: ps.spec, bodies: ps.sim.snapshot() });
      } else if (ps.spec.type === 'boids_flock') {
        ps.sim.step(dt);
        physSnaps.push({ type: 'boids_flock', spec: ps.spec, agents: ps.sim.snapshot() });
      } else if (ps.spec.type === 'ballistic_arc') {
        const launch = ps.spec.startSec ?? 0;
        if (t >= launch && t <= launch + ps.sol.flightTime + 0.4) {
          const lt = clamp(t - launch, 0, ps.sol.flightTime);
          physSnaps.push({
            type: 'ballistic_arc',
            spec: ps.spec,
            pos: sampleBallistic(ps.start, ps.sol, lt),
            target: ps.target,
            start: ps.start,
            sol: ps.sol,
          });
        }
      }
    }

    const shot = resolveShot(scene.shots, t);
    const focusActor = actorSnapshots.find((a) => a.id === shot.focusActor) || actorSnapshots.find((a) => !a.id.includes('_')) || actorSnapshots[0];
    const focusX = shot.focusPos ? shot.focusPos[0] : (focusActor?.x ?? w * 0.5);
    const cam = evaluateCamera(shot, t, focusX, w, h, trauma);

    const invertFlash = invertFlashRemaining > 0;
    if (invertFlashRemaining > 0) invertFlashRemaining--;
    const whiteFlash = whiteFlashRemaining > 0;
    if (whiteFlashRemaining > 0) whiteFlashRemaining--;
    trauma = Math.max(0, trauma - 2.35 * dt);

    frames.push({
      index: i,
      t,
      shotId: shot.id,
      cam,
      actors: actorSnapshots,
      particles: particles.map((p) => ({ ...p })),
      debris: debrisSnaps,
      physics: physSnaps,
      speedLinesAmt,
      invertFlash,
      whiteFlash,
    });
  }

  const footSlide2D = {
    ok: bakedGait2DList.every((g) => auditFootSlide2D(g.frames, 3.0).ok),
    maxDriftPx: bakedGait2DList.reduce((m, g) => Math.max(m, auditFootSlide2D(g.frames, 3.0).maxDriftPx), 0),
  };

  return {
    scene,
    assets,
    meta: { width: w, height: h, fps, durationSec, totalFrames, title: meta.title, groundY },
    palette: pal,
    look, motes,
    events,
    frames,
    qa: { footSlide2D, renderQuality: {
      shadedActors: [...finishes.values()].filter(Boolean).length,
      softShadows: look.softShadows, planarReflections: look.reflections,
      layeredFog: look.fog, ambientParticles: motes.length, colorGrade: look.grade,
    } },
  };
}

// ---------- Drawing ----------

function drawTaperedLimbPass(ctx, a, b, wA, wB, color, isRim = false, jitter = 0, rng = null) {
  let ax = a.x, ay = a.y, bx = b.x, by = b.y;
  if (jitter > 0 && rng) {
    ax += (rng() - 0.5) * jitter; ay += (rng() - 0.5) * jitter;
    bx += (rng() - 0.5) * jitter; by += (rng() - 0.5) * jitter;
  }
  const offX = isRim ? 2.0 : 0;
  const offY = isRim ? -2.0 : 0;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = (wA + wB) * 0.5 + (isRim ? 4.8 : 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(ax + offX, ay + offY);
  ctx.lineTo(bx + offX, by + offY);
  ctx.stroke();
  ctx.restore();
}

function drawChain(ctx, ch, camX) {
  const pts = ch.points;
  if (pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = ch.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < pts.length - 1; i++) {
    const taper = 1 - (i / pts.length) * 0.45;
    ctx.lineWidth = ch.width * taper;
    ctx.beginPath();
    ctx.moveTo(pts[i].x - camX, pts[i].y);
    ctx.lineTo(pts[i + 1].x - camX, pts[i + 1].y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawKatana(ctx, handPt, angleDeg, facing, heightPx, rimColor = '#38f2ff') {
  const len = heightPx * 0.68;
  const ang = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(ang) * len * facing;
  const dy = Math.sin(ang) * len;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#1b1d28';
  ctx.lineWidth = Math.max(5, heightPx * 0.026);
  ctx.beginPath();
  ctx.moveTo(handPt.x - dx * 0.16, handPt.y - dy * 0.16);
  ctx.lineTo(handPt.x + dx * 0.04, handPt.y + dy * 0.04);
  ctx.stroke();
  ctx.strokeStyle = '#f2fbff';
  ctx.shadowColor = rimColor || '#38f2ff';
  ctx.shadowBlur = 12;
  ctx.lineWidth = Math.max(3.5, heightPx * 0.018);
  ctx.beginPath();
  ctx.moveTo(handPt.x + dx * 0.04, handPt.y + dy * 0.04);
  ctx.lineTo(handPt.x + dx, handPt.y + dy);
  ctx.stroke();
  ctx.restore();
}

function drawSocketAttachments(ctx, actorSnap, layer, assets, camX, groundY, t, frameIdx) {
  for (const att of actorSnap.attachments || []) {
    if ((att.layer || 'front') !== layer) continue;
    if (att.cloth || att.chain) continue; // drawn via dynamics arrays
    if (att.startSec != null && t < att.startSec) continue;
    if (att.endSec != null && t > att.endSec) continue;

    const sock = getSocketTransform(actorSnap.rig, att.socket || 'chest', groundY);
    const hPx = actorSnap.rig.heightPx;
    const node = att.asset ? assets[att.asset] : att.node;
    if (!node) continue;

    ctx.save();
    ctx.translate(sock.x - camX + (att.offsetX || 0) * hPx * sock.facing, sock.y + (att.offsetY || 0) * hPx);
    if (att.followBone) ctx.rotate((sock.angleDeg * Math.PI) / 180);
    if (att.rotDeg) ctx.rotate((att.rotDeg * Math.PI) / 180);
    const sc = (att.scale ?? 1.0) * (hPx / 240);
    ctx.scale(sc * sock.facing, sc);
    drawNode(ctx, node, assets, t, frameIdx);
    ctx.restore();
  }
}

function drawActor(ctx, actorSnap, assets, camX, groundY, lineStyle, t, frameIdx, debugBones = false, soft = false, reflected = false) {
  const { rig, color, rimColor, accentColor, heldProp, chains, cloths } = actorSnap;
  const j = rig.joints;
  const hPx = rig.heightPx;
  const p = rig.props;
  const isRough = lineStyle === 'rough_boil';
  const rng = isRough ? createRng(Math.floor(frameIdx / 3) * 31 + 17) : null;
  const jitter = isRough ? 2.4 : 0;
  const off = (pt) => ({ x: pt.x - camX, y: pt.y });

  if (!reflected) {
    ctx.save();
    const feet = Math.max(j.foot_l?.y ?? groundY, j.foot_r?.y ?? groundY);
    const air = clamp((groundY - feet) / hPx, 0, 1);
    ctx.translate(j.pelvis.x - camX, groundY + 4);
    if (soft) {
      ctx.scale(hPx * (0.23 + air * 0.08), hPx * (0.049 + air * 0.03));
      const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      shadow.addColorStop(0, 'rgba(0,0,0,0.55)');
      shadow.addColorStop(1, 'transparent');
      ctx.globalAlpha *= 1 - air * 0.85;
      ctx.fillStyle = shadow;
      ctx.fillRect(-1, -1, 2, 2);
    } else {
      const fade = clamp(1 - Math.max(0, groundY - feet) / 260, 0.20, 0.62);
      ctx.fillStyle = `rgba(0,0,0,${fade * 0.56})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, hPx * 0.19 * fade, hPx * 0.032, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Back dynamics & back socket attachments
  for (const cl of cloths || []) {
    if (cl.layer !== 'front' && (cl.startSec == null || t >= cl.startSec) && (cl.endSec == null || t <= cl.endSec)) {
      drawVerletCloth(ctx, cl.snap, camX);
    }
  }
  for (const ch of chains || []) if (ch.layer !== 'front') drawChain(ctx, ch, camX);
  drawSocketAttachments(ctx, actorSnap, 'back', assets, camX, groundY, t, frameIdx);

  const wT = hPx * p.strokeTorso;
  const wU = hPx * p.strokeLimbUpper;
  const wL = hPx * p.strokeLimbLower;
  const wN = hPx * p.strokeNeck;
  const hd = off(j.head);
  const hr = hPx * p.headRadius;

  const segments = [
    [j.hip_l, j.knee_l, wU, wL, true],
    [j.knee_l, j.foot_l, wL, wL * 0.85, true],
    [j.shoulder_l, j.elbow_l, wU * 0.92, wL * 0.88, true],
    [j.elbow_l, j.hand_l, wL * 0.88, wL * 0.82, true],
    [j.pelvis, j.spine, wT, wT * 0.96, false],
    [j.spine, j.chest, wT * 0.96, wT, false],
    [j.chest, j.neck, wN, wN, false],
    [j.hip_r, j.knee_r, wU, wL, false],
    [j.knee_r, j.foot_r, wL, wL * 0.85, false],
    [j.shoulder_r, j.elbow_r, wU * 0.94, wL * 0.9, false],
    [j.elbow_r, j.hand_r, wL * 0.9, wL * 0.82, false],
  ];

  // 2-pass unified silhouette rim
  if (rimColor) {
    for (const [a, b, wa, wb] of segments) drawTaperedLimbPass(ctx, off(a), off(b), wa, wb, rimColor, true, jitter, rng);
    ctx.save();
    ctx.fillStyle = rimColor;
    ctx.beginPath();
    ctx.arc(hd.x + 2, hd.y - 2, hr + 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const isLightActor = ['#f2ede4', '#edf2f7', '#f7f7f5', '#f4f6fa', '#e8edf5'].includes(String(color).toLowerCase());
  const backColor = isLightActor ? '#cfd4df' : color;
  for (const [a, b, wa, wb, isBack] of segments) {
    const paint = actorSnap.finish && !isBack && !reflected
      ? limbPaint(ctx, actorSnap.finish, off(a), off(b), (wa + wb) / 2)
      : isBack ? backColor : color;
    drawTaperedLimbPass(ctx, off(a), off(b), wa, wb, paint, false, jitter, rng);
  }
  ctx.fillStyle = actorSnap.finish && !reflected ? headPaint(ctx, actorSnap.finish, hd, hr) : color;
  ctx.beginPath();
  ctx.arc(hd.x, hd.y, hr, 0, Math.PI * 2);
  ctx.fill();

  if (rig.expression === 'focus' && rimColor && !isLightActor) {
    ctx.save();
    ctx.fillStyle = accentColor || '#ffffff';
    ctx.shadowColor = accentColor || '#ffffff';
    ctx.shadowBlur = 10;
    const ex = hd.x + hr * 0.44 * rig.facing;
    const ey = hd.y - hr * 0.08;
    ctx.beginPath();
    ctx.ellipse(ex, ey, hr * 0.22, hr * 0.11, -0.2 * rig.facing, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Front socket attachments & front dynamics
  drawSocketAttachments(ctx, actorSnap, 'front', assets, camX, groundY, t, frameIdx);
  for (const cl of cloths || []) if (cl.layer === 'front') drawVerletCloth(ctx, cl.snap, camX);
  for (const ch of chains || []) if (ch.layer === 'front') drawChain(ctx, ch, camX);

  // Legacy v0.2 katana shorthand
  if (heldProp === 'katana') {
    drawKatana(ctx, off(j.hand_r), rig.weaponAngleDeg ?? 20, rig.facing, hPx, rimColor);
    if (rig.smear?.limb === 'weapon_arc') {
      drawBladeSmearArc(ctx, off(j.hand_r), hPx, rig.facing, rig.smear.arcStartDeg, rig.smear.arcEndDeg, accentColor || '#38f2ff');
    }
  }

  if (debugBones) {
    ctx.save();
    ctx.fillStyle = '#00ff88';
    for (const pt of Object.values(j)) {
      ctx.beginPath(); ctx.arc(pt.x - camX, pt.y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawPhysicsSnaps(ctx, physSnaps = [], camX = 0) {
  for (const ps of physSnaps) {
    if (ps.type === 'pendulum') {
      const px = (ps.spec.pivotX ?? 640) - camX;
      const py = ps.spec.pivotY ?? 0;
      const bx = ps.bob.x - camX;
      const by = ps.bob.y;
      ctx.save();
      ctx.strokeStyle = ps.spec.cableColor || '#94a3b8';
      ctx.lineWidth = ps.spec.cableWidth ?? 3;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(bx, by); ctx.stroke();
      ctx.fillStyle = ps.spec.bobColor || '#f59e0b';
      if (ps.spec.glowColor) { ctx.shadowColor = ps.spec.glowColor; ctx.shadowBlur = 26; }
      ctx.beginPath(); ctx.arc(bx, by, ps.spec.bobRadius ?? 24, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (ps.type === 'circle_world') {
      for (const b of ps.bodies) {
        ctx.save();
        ctx.fillStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(b.x - camX, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    } else if (ps.type === 'boids_flock') {
      ctx.save();
      ctx.fillStyle = ps.spec.color || '#e2e8f0';
      for (const a of ps.agents) {
        ctx.save();
        ctx.translate(a.x - camX, a.y);
        ctx.rotate((a.angleDeg * Math.PI) / 180);
        const s = ps.spec.agentSize ?? 8;
        ctx.beginPath();
        ctx.moveTo(s * 1.4, 0);
        ctx.lineTo(-s, -s * 0.7);
        ctx.lineTo(-s * 0.5, 0);
        ctx.lineTo(-s, s * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    } else if (ps.type === 'ballistic_arc') {
      // Optional dashed preview trajectory
      if (ps.spec.showTrail !== false) {
        ctx.save();
        ctx.strokeStyle = ps.spec.trailColor || 'rgba(56,242,255,0.35)';
        ctx.setLineDash([6, 8]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const pt = sampleBallistic(ps.start, ps.sol, (k / 24) * ps.sol.flightTime);
          if (k === 0) ctx.moveTo(pt.x - camX, pt.y); else ctx.lineTo(pt.x - camX, pt.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      // Target marker
      ctx.save();
      ctx.strokeStyle = ps.spec.targetColor || '#f59e0b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(ps.target.x - camX, ps.target.y, 24, 7, 0, 0, Math.PI * 2); ctx.stroke();
      // Projectile orb
      ctx.fillStyle = ps.spec.color || '#38f2ff';
      ctx.shadowColor = ps.spec.color || '#38f2ff';
      ctx.shadowBlur = 22;
      ctx.beginPath(); ctx.arc(ps.pos.x - camX, ps.pos.y, ps.spec.radius ?? 14, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}

function drawDynamicFx(ctx, scene, frame, camX, t) {
  for (const fx of scene.fx || []) {
    if (fx.startSec != null && t < fx.startSec) continue;
    if (fx.endSec != null && t > fx.endSec) continue;
    if (fx.type === 'fractal_path') drawFractalPath(ctx, fx, t, camX);
    else if (fx.type === 'beam_ray') drawBeamRay(ctx, fx, t, camX);
    else if (fx.type === 'shell_dome') drawShellDome(ctx, fx, t, camX);
    else if (fx.type === 'smear_sweep') {
      drawBladeSmearArc(ctx, { x: (fx.cx ?? 0) - camX, y: fx.cy ?? 0 }, fx.scale ?? 220, fx.facing ?? 1, fx.startDeg ?? -135, fx.endDeg ?? 35, fx.color || '#38f2ff');
    } else if (fx.type === 'flash_radial') {
      const u = clamp((t - (fx.startSec ?? 0)) / Math.max(0.01, (fx.endSec ?? t + 0.1) - (fx.startSec ?? 0)), 0, 1);
      const a = (1 - u) * (fx.alpha ?? 0.9);
      const gx = (fx.x ?? 640) - camX;
      const gy = fx.y ?? 360;
      const r = fx.radius ?? 140;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
      g.addColorStop(0, fx.color || '#ffffff');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  for (const d of frame.debris || []) {
    drawRigidDebris(ctx, d.pieces, camX, d.alpha);
  }
}

function drawOverlayItem(ctx, ov, w, h, t, { hasActiveSubtitle = false, hasLetterbox = false } = {}) {
  if (t < ov.startSec || t >= ov.endSec) return;
  const localU = clamp((t - ov.startSec) / 0.30, 0, 1);
  const outU = ov.holdToEnd ? 1.0 : clamp((ov.endSec - t) / 0.30, 0, 1);
  const alpha = Math.min(localU, outU);
  const kind = ov.type || 'title';

  ctx.save();
  ctx.globalAlpha = alpha;

  if (kind === 'lower_third') {
    const bw = ov.w ?? Math.round(w * 0.44);
    const bh = ov.h ?? Math.round(h * 0.125);
    const bx = Math.round(w * (ov.xRatio ?? 0.06)) - (1 - ease('expo_out', localU)) * 36;
    // v3.1: Auto-shift lower_third cleanly to top-left safe zone whenever subtitles are active (zero overlap!)
    const defaultYRatio = hasActiveSubtitle ? (hasLetterbox ? 0.115 : 0.045) : 0.78;
    const by = Math.round(h * (ov.yRatio ?? defaultYRatio));
    // Backing bar
    ctx.fillStyle = ov.bgColor || 'rgba(10, 16, 30, 0.88)';
    ctx.fillRect(bx, by, bw, bh);
    // Accent bar left
    ctx.fillStyle = ov.accentColor || '#f59e0b';
    ctx.fillRect(bx, by, 8, bh);
    // Optional badge chip
    if (ov.badge) {
      ctx.fillStyle = ov.accentColor || '#f59e0b';
      ctx.fillRect(bx + 20, by - 22, 86, 22);
      ctx.fillStyle = '#0a0e17';
      ctx.font = '800 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ov.badge, bx + 63, by - 11);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = ov.color || '#ffffff';
    ctx.font = `800 ${Math.round(bh * 0.34)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(ov.text || '', bx + 22, by + bh * 0.16);
    if (ov.subtitle) {
      ctx.fillStyle = ov.subtitleColor || 'rgba(220,232,248,0.85)';
      ctx.font = `500 ${Math.round(bh * 0.22)}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(ov.subtitle, bx + 22, by + bh * 0.60);
    }
  } else if (kind === 'speech_bubble') {
    const bw = ov.w ?? 260;
    const bh = ov.h ?? 74;
    const bx = (ov.x ?? w * 0.5) - bw / 2;
    const by = (ov.y ?? h * 0.25) - bh / 2;
    ctx.fillStyle = ov.bgColor || '#ffffff';
    ctx.strokeStyle = ov.strokeColor || '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 16) : ctx.rect(bx, by, bw, bh);
    ctx.fill(); ctx.stroke();
    if (ov.tailX != null && ov.tailY != null) {
      ctx.beginPath();
      ctx.moveTo(bx + bw * 0.35, by + bh - 2);
      ctx.lineTo(ov.tailX, ov.tailY);
      ctx.lineTo(bx + bw * 0.50, by + bh - 2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = ov.textColor || '#0f172a';
    ctx.font = `800 ${ov.fontSize ?? 22}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ov.text || '', bx + bw / 2, by + bh / 2);
  } else {
    ctx.textAlign = ov.align || 'center';
    ctx.font = ov.font || `900 ${Math.round(h * 0.105)}px "Segoe UI", system-ui, sans-serif`;
    if (ov.glowColor) { ctx.shadowColor = ov.glowColor; ctx.shadowBlur = 28; }
    ctx.fillStyle = ov.color || '#ffffff';
    const lift = ov.spring
      ? evalAnalyticalSpring(t - ov.startSec, 34, 0, { omega: 14, zeta: 0.45 })
      : (1 - ease('expo_out', localU)) * 22;
    const oy = h * (ov.yRatio ?? 0.32) + lift;
    ctx.fillText(ov.text || '', w * (ov.xRatio ?? 0.5), oy);
    if (ov.subtitle) {
      ctx.shadowBlur = 0;
      ctx.font = `600 ${Math.round(h * 0.03)}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = ov.subtitleColor || 'rgba(235,245,255,0.88)';
      ctx.fillText(ov.subtitle, w * (ov.xRatio ?? 0.5), oy + h * 0.068);
    }
  }
  ctx.restore();
}

export function renderFrame(ctx, baked, frameIdx, options = {}) {
  const { width: w, height: h, groundY } = baked.meta;
  const f = baked.frames[clamp(frameIdx, 0, baked.frames.length - 1)];
  const scene = baked.scene;
  const world = scene.world || { preset: 'abstract_spotlight_void' };
  const pal = baked.palette;
  const assets = baked.assets || {};
  const { cam } = f;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  ctx.translate(w / 2 + cam.shakeX, h / 2 + cam.shakeY);
  ctx.rotate((cam.rollDeg * Math.PI) / 180);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-w / 2, -h / 2);

  // 1. Background: v0.3 custom primitive layers OR v0.2 world preset fallback
  const hasCustomBackLayers = Array.isArray(scene.layers) && scene.layers.some((l) => (l.depth ?? 0) < 1);
  if (world.preset && world.preset !== 'custom') {
    drawWorldBackground(ctx, w, h, groundY, cam.camX, f.t, world, pal);
    drawWorldGround(ctx, w, h, groundY, cam.camX, world, pal, world.gaps || []);
    drawWorldProps(ctx, cam.camX, groundY, world.props || [], pal, f.t);
  }
  if (hasCustomBackLayers) {
    for (const layer of scene.layers.filter((l) => (l.depth ?? 0) < 1).sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0))) {
      ctx.save();
      ctx.translate(-cam.camX * (layer.parallax ?? 0), 0);
      for (const n of layer.nodes || []) drawNode(ctx, n, assets, f.t, frameIdx);
      ctx.restore();
    }
  }

  if (baked.look.fog || baked.motes.length) drawAtmosphere(ctx, baked, f);
  if (baked.look.reflections) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-w, groundY, 3 * w, h);
    for (const [a, b] of world.gaps || []) ctx.rect(a - cam.camX, groundY, b - a, h);
    ctx.clip('evenodd');
    ctx.globalAlpha = 0.18;
    for (const actor of f.actors) {
      ctx.save();
      ctx.translate(0, actor._sortY);
      ctx.scale(1, -0.56);
      ctx.translate(0, -actor._sortY);
      drawActor(ctx, actor, assets, cam.camX, groundY, world.lineStyle, f.t, frameIdx, false, false, true);
      ctx.restore();
    }
    ctx.restore();
  }

  // 2. Optional onion-skin
  if (options.onionSkin && frameIdx > 2) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    for (const actorSnap of baked.frames[frameIdx - 2].actors) {
      drawActor(ctx, actorSnap, assets, cam.camX, groundY, world.lineStyle, f.t, frameIdx - 2, false);
    }
    ctx.restore();
  }

  // 3. Actors (hero + instanced crowds sorted back-to-front)
  for (const actorSnap of f.actors) {
    drawActor(ctx, actorSnap, assets, cam.camX, actorSnap._sortY, world.lineStyle, f.t, frameIdx, options.debugBones, baked.look.softShadows);
  }

  // 4. Mid/foreground custom primitive layers (depth >= 1 — podiums, barriers, railings, tables in front of speaker!)
  for (const layer of (scene.layers || []).filter((l) => (l.depth ?? 0) >= 1).sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0))) {
    ctx.save();
    ctx.translate(-cam.camX * (layer.parallax ?? 1), 0);
    for (const n of layer.nodes || []) drawNode(ctx, n, assets, f.t, frameIdx);
    ctx.restore();
  }

  // 5. Dynamic VFX, physics & particles
  drawPhysicsSnaps(ctx, f.physics, cam.camX);
  drawDynamicFx(ctx, scene, f, cam.camX, f.t);
  drawParticles(ctx, f.particles, cam.camX);
  drawSpeedLines(ctx, w, h, f.speedLinesAmt, f.t);
  drawWeather(ctx, w, h, groundY, f.t, world.weather || [], scene.meta.seed ?? 42);

  ctx.restore();

  // 6. Screen-space post effects
  if (baked.look.grade) gradeFrame(ctx, baked.look.grade);
  if (f.invertFlash) {
    ctx.save();
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (f.whiteFlash) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  drawVignette(ctx, w, h, world.preset === 'paper_sketchbook' ? 0.08 : 0.30);
  if (cam.letterbox) drawLetterbox(ctx, w, h, 0.082);

  const hasActiveSubtitle = (scene.dialogue || []).some(
    (d) => f.t >= d.startSec && f.t < d.endSec && ((d.display || 'both') === 'subtitle' || (d.display || 'both') === 'both'),
  );
  for (const ov of scene.overlays || []) {
    drawOverlayItem(ctx, ov, w, h, f.t, { hasActiveSubtitle, hasLetterbox: !!cam.letterbox });
  }

  // Character-wise dialogue[] rendering in 2D mode (head-anchored speech bubble + speaker subtitle bar!)
  for (const d of scene.dialogue || []) {
    if (f.t < d.startSec || f.t >= d.endSec) continue;
    const mode = d.display || 'both';
    const fade = Math.min(clamp((f.t - d.startSec) / 0.18, 0, 1), clamp((d.endSec - f.t) / 0.18, 0, 1));
    const accent = d.color || '#38f2ff';
    const label = (d.speakerName || d.speaker || '').toUpperCase();
    ctx.save();
    ctx.globalAlpha = fade;
    if ((mode === 'bubble' || mode === 'both') && d.speaker) {
      const spk = f.actors.find((a) => a.id === d.speaker);
      if (spk) {
        const hx = spk.rig.joints.head.x - cam.camX;
        const hy = spk.rig.joints.head.y - spk.rig.heightPx * 0.24;
        ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
        const tw = Math.min(440, ctx.measureText(d.text || '').width + 36);
        const bx = clamp(hx - tw / 2, 24, w - tw - 24);
        const by = clamp(hy - 58, 28, h - 180);
        ctx.fillStyle = 'rgba(248,250,252,0.96)';
        ctx.strokeStyle = accent; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, tw, 48, 14) : ctx.rect(bx, by, tw, 48); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(d.text || '', bx + tw / 2, by + 24, tw - 20);
      }
    }
    if (mode === 'subtitle' || mode === 'both') {
      const sy = h - 46;
      ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
      const fullTxt = label ? `${label}:  ${d.text}` : d.text;
      const bw = Math.min(w - 80, ctx.measureText(fullTxt).width + 50);
      const bx = (w - bw) / 2;
      ctx.fillStyle = 'rgba(5,9,18,0.85)'; ctx.fillRect(bx, sy - 22, bw, 44);
      ctx.fillStyle = accent; ctx.fillRect(bx, sy - 22, 6, 44);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      let cx = bx + 18;
      if (label) { ctx.fillStyle = accent; ctx.fillText(label, cx, sy); cx += ctx.measureText(label).width + 14; }
      ctx.fillStyle = '#f8fafc'; ctx.fillText(d.text || '', cx, sy, bw - (cx - bx) - 16);
    }
    ctx.restore();
  }
}
