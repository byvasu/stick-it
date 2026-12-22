// Pre-bake simulator + pure-function deterministic Canvas 2D stick-figure renderer.
// Because Verlet chains, particles, hitstop, and camera trauma are pre-baked once at fixed dt,
// renderFrame(ctx, baked, frameIdx) is 100% deterministic for ANY random seek!

import { VerletChain, clamp, createRng, ease, lerp } from './math.js';
import { blendPoses, solveRigWorld } from './rig.js';
import { collectTrackEvents, evaluateMotion } from './motions.js';
import { drawWorldBackground, drawWorldGround, drawWorldProps, getPalette } from './worlds.js';
import { drawBladeSmearArc, drawParticles, drawSpeedLines, drawWeather, spawnBurstParticles, stepParticles } from './effects.js';
import { drawLetterbox, drawVignette, evaluateCamera, resolveShot } from './camera.js';

function evalActorTrackState(actor, t, clipRegistry) {
  const tracks = actor.tracks || [];
  if (!tracks.length) {
    return { x: 400, y: 0, facing: 1, pose: evaluateMotion('idle_breathe', t, 2.4, {}, clipRegistry), trackId: 'idle' };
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
  const x0 = active.startPos?.[0] ?? 400;
  const y0 = active.startPos?.[1] ?? 0;
  const x1 = active.endPos?.[0] ?? x0;
  const y1 = active.endPos?.[1] ?? y0;
  const posEase = active.params?.posEase || 'linear';
  const x = lerp(x0, x1, ease(posEase, u));
  const y = lerp(y0, y1, ease(posEase, u));
  const facing = active.facing === 'left' ? -1 : 1;

  let pose = evaluateMotion(active.motion, localT, active.durationSec, active.params || {}, clipRegistry);

  // Smooth blend from previous track
  const idx = tracks.indexOf(active);
  const blendIn = active.blendInSec ?? 0.14;
  if (idx > 0 && localT < blendIn && blendIn > 0) {
    const prev = tracks[idx - 1];
    const prevPose = evaluateMotion(prev.motion, prev.durationSec, prev.durationSec, prev.params || {}, clipRegistry);
    pose = blendPoses(prevPose, pose, ease('sine_in_out', localT / blendIn));
  }

  return { x, y, facing, pose, trackId: active.motion, activeTrack: active };
}

/**
 * Deterministic pre-bake pass.
 * Computes every single frame's exact rig joints, Verlet nodes, particles, camera, and audio event log.
 */
export function bakeScene(scene, clipRegistry = {}) {
  const meta = scene.meta;
  const fps = meta.fps || 24;
  const durationSec = meta.durationSec || 6;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const w = meta.width || 1280;
  const h = meta.height || 720;
  const groundY = Math.round(h * (scene.world.groundYRatio ?? 0.79));
  const pal = getPalette(scene.world);
  const rng = createRng(meta.seed ?? 42);
  const surface = scene.world.preset === 'neon_rain_city' ? 'puddle' : 'concrete';

  // Collect audio/VFX events across all actor tracks
  const events = [];
  for (const actor of scene.actors) {
    for (const tr of actor.tracks || []) {
      events.push(...collectTrackEvents(tr, actor.id, surface));
    }
  }
  events.sort((a, b) => a.time - b.time);

  // Initialize Verlet chains per actor accessory (scarf / cape / headband)
  const chains = new Map();
  for (const actor of scene.actors) {
    const acc = actor.accessories || [];
    const actorChains = [];
    const hPx = actor.heightPx || 240;
    if (acc.includes('scarf')) {
      actorChains.push({
        id: 'scarf',
        anchor: 'neck',
        color: actor.accentColor || pal.scarfColor || '#ff2d6b',
        width: Math.max(6, hPx * 0.042),
        chain: new VerletChain(8, hPx * 0.072, { damping: 0.90, gravity: 480, windScale: 1.4 }),
      });
    }
    if (acc.includes('headband_tails')) {
      actorChains.push({
        id: 'headband_tails',
        anchor: 'head',
        color: actor.accentColor || pal.accent || '#38f2ff',
        width: Math.max(4, hPx * 0.024),
        chain: new VerletChain(5, hPx * 0.055, { damping: 0.89, gravity: 240, windScale: 1.9 }),
      });
    }
    chains.set(actor.id, actorChains);
  }

  const dt = 1 / fps;
  const particles = [];
  let trauma = 0;
  let invertFlashRemaining = 0;
  let hitstopRemaining = 0;
  let animTime = 0;
  let nextEventIdx = 0;
  const frames = [];

  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;

    // Step world clock & fire due events
    let speedLinesAmt = 0;
    while (nextEventIdx < events.length && events[nextEventIdx].time <= t + 0.0001) {
      const ev = events[nextEventIdx++];
      if (ev.cameraShake) trauma = Math.min(1.0, trauma + ev.cameraShake);
      if (ev.invertFlash) invertFlashRemaining = 1;
      if (ev.hitstopSec) hitstopRemaining = Math.max(hitstopRemaining, ev.hitstopSec);

      const act = scene.actors.find((a) => a.id === ev.actorId) || scene.actors[0];
      const st = evalActorTrackState(act, t, clipRegistry);
      if (ev.vfx) {
        spawnBurstParticles(particles, rng, st.x, groundY + st.y, ev.vfx, act.accentColor || pal.accent);
      }
    }

    // Pause character animTime during hitstop freeze frames (world trauma still vibrates!)
    if (hitstopRemaining > 0) {
      hitstopRemaining -= dt;
    } else {
      animTime += dt;
    }

    // Optional "animated on 2s" character stepping for classic punchy feel
    const poseTime = meta.stepOnTwos ? Math.floor((animTime * fps) / 2) * (2 / fps) : animTime;

    // Evaluate all actors
    const actorSnapshots = [];
    for (const actor of scene.actors) {
      const st = evalActorTrackState(actor, poseTime, clipRegistry);
      const hPx = actor.heightPx || 240;
      const rig = solveRigWorld(st.pose, st.x, groundY + st.y, hPx, st.facing);

      if (st.trackId === 'run_cycle' || st.trackId === 'power_slide' || st.trackId === 'sword_slash_arc') {
        speedLinesAmt = Math.max(speedLinesAmt, st.trackId === 'run_cycle' ? 0.52 : 0.88);
      }

      // Update Verlet chains against real-world actor motion & wind!
      const actorChains = chains.get(actor.id) || [];
      const chainSnaps = [];
      for (const ac of actorChains) {
        const anchorPt = rig.joints[ac.anchor] || rig.joints.neck;
        const baseWindX = st.trackId === 'run_cycle' ? -1550 * st.facing
          : st.trackId === 'power_slide' ? -1850 * st.facing
          : st.trackId === 'jump_arc' ? -980 * st.facing
          : st.trackId === 'sword_slash_arc' ? -1100 * st.facing
          : st.trackId === 'bvh_clip' || st.trackId === 'walk_cycle' ? -240 * st.facing
          : -95 * st.facing;
        const baseGravity = st.trackId === 'run_cycle' || st.trackId === 'power_slide' ? 420 : 1250;
        ac.chain.gravity = baseGravity;
        const substeps = 3;
        for (let s = 0; s < substeps; s++) {
          ac.chain.step(anchorPt.x, anchorPt.y, dt / substeps, baseWindX, -40, t);
        }
        chainSnaps.push({ id: ac.id, color: ac.color, width: ac.width, points: ac.chain.snapshot() });
      }

      actorSnapshots.push({
        id: actor.id,
        color: actor.color || pal.actorPrimary,
        rimColor: actor.rimColor ?? pal.actorRim,
        accentColor: actor.accentColor || pal.scarfColor,
        heldProp: actor.heldProp || null,
        trackId: st.trackId,
        x: st.x,
        y: st.y,
        rig,
        chains: chainSnaps,
      });
    }

    stepParticles(particles, dt);

    const shot = resolveShot(scene.shots, t);
    const focusActor = actorSnapshots.find((a) => a.id === shot.focusActor) || actorSnapshots[0];
    const cam = evaluateCamera(shot, t, focusActor.x, w, h, trauma);

    const invertFlash = invertFlashRemaining > 0;
    if (invertFlashRemaining > 0) invertFlashRemaining--;
    trauma = Math.max(0, trauma - 2.35 * dt);

    frames.push({
      index: i,
      t,
      shotId: shot.id,
      cam,
      actors: actorSnapshots,
      particles: particles.map((p) => ({ ...p })),
      speedLinesAmt,
      invertFlash,
    });
  }

  return {
    scene,
    meta: { width: w, height: h, fps, durationSec, totalFrames, title: meta.title, groundY },
    palette: pal,
    events,
    frames,
  };
}

// ---------- Drawing Helpers ----------

function drawTaperedLimbPass(ctx, a, b, wA, wB, color, isRim = false, jitter = 0, rng = null) {
  let ax = a.x, ay = a.y, bx = b.x, by = b.y;
  if (jitter > 0 && rng) {
    ax += (rng() - 0.5) * jitter;
    ay += (rng() - 0.5) * jitter;
    bx += (rng() - 0.5) * jitter;
    by += (rng() - 0.5) * jitter;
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
  // Handle
  ctx.strokeStyle = '#1b1d28';
  ctx.lineWidth = Math.max(5, heightPx * 0.026);
  ctx.beginPath();
  ctx.moveTo(handPt.x - dx * 0.16, handPt.y - dy * 0.16);
  ctx.lineTo(handPt.x + dx * 0.04, handPt.y + dy * 0.04);
  ctx.stroke();
  // Glowing blade edge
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

function drawActor(ctx, actorSnap, camX, groundY, lineStyle, frameIdx, debugBones = false) {
  const { rig, color, rimColor, accentColor, heldProp, chains } = actorSnap;
  const j = rig.joints;
  const hPx = rig.heightPx;
  const p = rig.props;
  const isRough = lineStyle === 'rough_boil';
  const rng = isRough ? createRng(Math.floor(frameIdx / 3) * 31 + 17) : null;
  const jitter = isRough ? 2.4 : 0;

  const off = (pt) => ({ x: pt.x - camX, y: pt.y });

  // Cast soft ground shadow locked cleanly to groundY
  ctx.save();
  const footMinY = Math.max(j.foot_l?.y ?? groundY, j.foot_r?.y ?? groundY);
  const airDist = Math.max(0, groundY - footMinY);
  const heightFade = clamp(1 - airDist / 260, 0.22, 0.65);
  ctx.fillStyle = `rgba(0,0,0,${heightFade * 0.58})`;
  ctx.beginPath();
  ctx.ellipse(j.pelvis.x - camX, groundY + 4, hPx * 0.19 * heightFade, hPx * 0.032, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Flowing Verlet scarf/headband
  for (const ch of chains) drawChain(ctx, ch, camX);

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

  // PASS 1: Unified silhouette rim behind the ENTIRE figure (no cut seams inside joints!)
  if (rimColor) {
    for (const [a, b, wa, wb] of segments) {
      drawTaperedLimbPass(ctx, off(a), off(b), wa, wb, rimColor, true, jitter, rng);
    }
    ctx.save();
    ctx.fillStyle = rimColor;
    ctx.beginPath();
    ctx.arc(hd.x + 2, hd.y - 2, hr + 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // PASS 2: Solid body fill cleanly on top (slight tint for back limbs on light actors)
  const isLightActor = color === '#f2ede4' || color === '#edf2f7' || color === '#f7f7f5';
  const backColor = isLightActor ? '#d6d2c9' : color;
  for (const [a, b, wa, wb, isBack] of segments) {
    drawTaperedLimbPass(ctx, off(a), off(b), wa, wb, isBack ? backColor : color, false, jitter, rng);
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(hd.x, hd.y, hr, 0, Math.PI * 2);
  ctx.fill();

  // Subtle glowing eye for dark silhouettes during focus beats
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

  // Held weapon & crescent smear arc
  if (heldProp === 'katana') {
    const wAng = rig.weaponAngleDeg ?? 20;
    drawKatana(ctx, off(j.hand_r), wAng, rig.facing, hPx, rimColor);
    if (rig.smear?.limb === 'weapon_arc') {
      drawBladeSmearArc(ctx, off(j.hand_r), hPx, rig.facing, rig.smear.arcStartDeg, rig.smear.arcEndDeg, accentColor || '#38f2ff');
    }
  }

  // Debug bone overlay (for player.html inspection!)
  if (debugBones) {
    ctx.save();
    ctx.fillStyle = '#00ff88';
    for (const pt of Object.values(j)) {
      ctx.beginPath();
      ctx.arc(pt.x - camX, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Pure-function deterministic renderer for frame `frameIdx`.
 */
export function renderFrame(ctx, baked, frameIdx, options = {}) {
  const { width: w, height: h, groundY } = baked.meta;
  const f = baked.frames[clamp(frameIdx, 0, baked.frames.length - 1)];
  const world = baked.scene.world;
  const pal = baked.palette;
  const { cam } = f;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Apply virtual camera transform (zoom, roll, trauma screen shake)
  ctx.translate(w / 2 + cam.shakeX, h / 2 + cam.shakeY);
  ctx.rotate((cam.rollDeg * Math.PI) / 180);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-w / 2, -h / 2);

  // 1. Background parallax layers
  drawWorldBackground(ctx, w, h, groundY, cam.camX, f.t, world, pal);

  // 2. Ground & rooftop gaps
  drawWorldGround(ctx, w, h, groundY, cam.camX, world, pal, world.gaps || []);

  // 3. World props (back/mid)
  drawWorldProps(ctx, cam.camX, groundY, world.props || [], pal, f.t);

  // 4. Optional onion-skin ghosts (live player debug toggle)
  if (options.onionSkin && frameIdx > 2) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    for (const actorSnap of baked.frames[frameIdx - 2].actors) {
      drawActor(ctx, actorSnap, cam.camX, groundY, world.lineStyle, frameIdx - 2, false);
    }
    ctx.restore();
  }

  // 5. Stick actors
  for (const actorSnap of f.actors) {
    drawActor(ctx, actorSnap, cam.camX, groundY, world.lineStyle, frameIdx, options.debugBones);
  }

  // 6. Front VFX particles & speed lines
  drawParticles(ctx, f.particles, cam.camX);
  drawSpeedLines(ctx, w, h, f.speedLinesAmt, f.t);

  // 7. Weather
  drawWeather(ctx, w, h, groundY, f.t, world.weather || [], baked.scene.meta.seed ?? 42);

  ctx.restore();

  // 8. Screen-space post effects: impact invert flash, vignette, letterbox, title cards
  if (f.invertFlash) {
    ctx.save();
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  drawVignette(ctx, w, h, world.preset === 'paper_sketchbook' ? 0.08 : 0.34);
  if (cam.letterbox) drawLetterbox(ctx, w, h, 0.088);

  // Title overlays (defined cleanly in scene.overlays[])
  for (const ov of baked.scene.overlays || []) {
    if (f.t >= ov.startSec && f.t < ov.endSec) {
      const localU = clamp((f.t - ov.startSec) / 0.35, 0, 1);
      const outU = ov.holdToEnd ? 1.0 : clamp((ov.endSec - f.t) / 0.35, 0, 1);
      const alpha = Math.min(localU, outU);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = ov.align || 'center';
      ctx.font = ov.font || `900 ${Math.round(h * 0.11)}px "Segoe UI", system-ui, sans-serif`;
      if (ov.glowColor) {
        ctx.shadowColor = ov.glowColor;
        ctx.shadowBlur = 28;
      }
      ctx.fillStyle = ov.color || '#ffffff';
      const oy = h * (ov.yRatio ?? 0.44) + (1 - ease('expo_out', localU)) * 24;
      ctx.fillText(ov.text, w * (ov.xRatio ?? 0.5), oy);
      if (ov.subtitle) {
        ctx.shadowBlur = 0;
        ctx.font = `600 ${Math.round(h * 0.03)}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = ov.subtitleColor || 'rgba(235,245,255,0.85)';
        ctx.fillText(ov.subtitle, w * (ov.xRatio ?? 0.5), oy + h * 0.068);
      }
      ctx.restore();
    }
  }
}
