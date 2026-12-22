// Universal deterministic dynamics & procedural VFX primitives.
// Matches dump/primitives/dynamics.json — zero scenario-specific names!

import { clamp, createRng, lerp } from './math.js';

/**
 * 2D Verlet cloth strip / tapered ribbon (capes, flags, banners, curtains, cloaks, sails).
 * Stepped deterministically inside bakeScene().
 */
export class VerletCloth {
  constructor(rows = 6, lengthPx = 140, { topWidth = 18, bottomWidth = 68, damping = 0.91, gravity = 760, color = '#c93b2b', highlightColor = null } = {}) {
    this.rows = rows;
    this.segLen = lengthPx / Math.max(1, rows - 1);
    this.topWidth = topWidth;
    this.bottomWidth = bottomWidth;
    this.damping = damping;
    this.gravity = gravity;
    this.color = color;
    this.highlightColor = highlightColor;
    this.spine = [];
    this.initialized = false;
  }

  reset(ax, ay, facing = 1) {
    this.spine = [];
    for (let i = 0; i < this.rows; i++) {
      const x = ax - facing * i * this.segLen * 0.45;
      const y = ay + i * this.segLen * 0.88;
      this.spine.push({ x, y, px: x, py: y });
    }
    this.initialized = true;
  }

  step(ax, ay, dt, windX = -160, windY = 0, t = 0, facing = 1) {
    if (!this.initialized) this.reset(ax, ay, facing);
    const dt2 = dt * dt;
    this.spine[0].x = ax; this.spine[0].y = ay;
    this.spine[0].px = ax; this.spine[0].py = ay;

    for (let i = 1; i < this.rows; i++) {
      const n = this.spine[i];
      const vx = (n.x - n.px) * this.damping;
      const vy = (n.y - n.py) * this.damping;
      n.px = n.x; n.py = n.y;
      const ripple = Math.sin(t * 7.8 + i * 1.1) * (180 + i * 85);
      const axF = windX + ripple * (-facing) * 0.55;
      const ayF = this.gravity + windY + Math.cos(t * 6.2 + i * 0.9) * 140;
      n.x += vx + axF * dt2;
      n.y += vy + ayF * dt2;
    }

    for (let iter = 0; iter < 5; iter++) {
      this.spine[0].x = ax; this.spine[0].y = ay;
      for (let i = 0; i < this.rows - 1; i++) {
        const a = this.spine[i];
        const b = this.spine[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = (d - this.segLen) / d;
        if (i === 0) {
          b.x -= dx * diff; b.y -= dy * diff;
        } else {
          a.x += dx * diff * 0.5; a.y += dy * diff * 0.5;
          b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5;
        }
      }
    }
  }

  snapshot() {
    return {
      color: this.color,
      highlightColor: this.highlightColor,
      topWidth: this.topWidth,
      bottomWidth: this.bottomWidth,
      points: this.spine.map((n) => ({ x: n.x, y: n.y })),
    };
  }
}

export function drawVerletCloth(ctx, snap, camX = 0) {
  const pts = snap.points;
  if (!pts || pts.length < 2) return;
  const left = [];
  const right = [];

  for (let i = 0; i < pts.length; i++) {
    const u = i / (pts.length - 1);
    const halfW = lerp(snap.topWidth, snap.bottomWidth, u) * 0.5;
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    left.push({ x: pts[i].x - camX + nx * halfW, y: pts[i].y + ny * halfW });
    right.push({ x: pts[i].x - camX - nx * halfW, y: pts[i].y - ny * halfW });
  }

  ctx.save();
  ctx.fillStyle = snap.color;
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  ctx.fill();

  if (snap.highlightColor) {
    ctx.strokeStyle = snap.highlightColor;
    ctx.lineWidth = 2.2;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Recursive midpoint-displacement fractal path (lightning, arcs, cracks, veins, roots).
 */
function subdivideFractal(x1, y1, x2, y2, disp, roughness, rng, out) {
  if (disp < roughness) {
    out.push([x1, y1, x2, y2]);
    return;
  }
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const offset = (rng() - 0.5) * disp;
  const nx = mx + (-dy / len) * offset;
  const ny = my + (dx / len) * offset;
  subdivideFractal(x1, y1, nx, ny, disp * 0.52, roughness, rng, out);
  subdivideFractal(nx, ny, x2, y2, disp * 0.52, roughness, rng, out);
}

export function drawFractalPath(ctx, fx, t, camX = 0) {
  const flicker = fx.flickerHz ?? 18;
  const rng = createRng((fx.seed ?? 42) + Math.floor(t * flicker) * 97);
  const x1 = (fx.x1 ?? 0) - camX;
  const y1 = fx.y1 ?? 0;
  const x2 = (fx.x2 ?? x1) - camX;
  const y2 = fx.y2 ?? 400;

  const mainSegs = [];
  subdivideFractal(x1, y1, x2, y2, fx.displacement ?? 95, fx.roughness ?? 8, rng, mainSegs);

  const branches = fx.branches ?? 3;
  const branchSegs = [];
  for (let b = 0; b < branches; b++) {
    if (!mainSegs.length) break;
    const pick = mainSegs[Math.floor(rng() * mainSegs.length)];
    const bx1 = pick[0], by1 = pick[1];
    const bx2 = bx1 + (rng() - 0.5) * 190;
    const by2 = by1 + 60 + rng() * 140;
    subdivideFractal(bx1, by1, bx2, by2, 42, 9, rng, branchSegs);
  }

  ctx.save();
  if (fx.additive !== false) ctx.globalCompositeOperation = 'lighter';
  const col = fx.color || '#62e6ff';
  const core = fx.coreColor || '#ffffff';
  const lw = fx.lineWidth ?? 5;

  const strokeAll = (segs, color, width, blur) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.shadowColor = col;
    ctx.shadowBlur = blur;
    ctx.beginPath();
    for (const [ax, ay, bx, by] of segs) {
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    }
    ctx.stroke();
  };

  strokeAll(branchSegs, col, lw * 0.55, 14);
  strokeAll(mainSegs, col, lw * 2.2, 28);
  strokeAll(mainSegs, core, lw * 0.72, 8);
  ctx.restore();
}

/**
 * Multi-layer additive beam ray (lasers, spotlights, energy streams, searchlights, beam clashes).
 */
export function drawBeamRay(ctx, fx, t, camX = 0) {
  const x1 = (fx.x1 ?? 0) - camX;
  const y1 = fx.y1 ?? 0;
  const x2 = (fx.x2 ?? 300) - camX;
  const y2 = fx.y2 ?? 0;
  const pulse = 1 + Math.sin(t * (fx.pulseHz ?? 16) * Math.PI * 2) * 0.16;
  const wOuter = (fx.width ?? 18) * pulse;
  const col = fx.color || '#38f2ff';
  const core = fx.coreColor || '#ffffff';

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  // Outer aura
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = wOuter * 2.2;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

  // Mid beam
  ctx.globalAlpha = 0.78;
  ctx.lineWidth = wOuter;
  ctx.shadowColor = col;
  ctx.shadowBlur = 24;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

  // White core
  ctx.strokeStyle = core;
  ctx.globalAlpha = 1.0;
  ctx.lineWidth = Math.max(2.5, wOuter * 0.38);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

  // Optional midpoint or endpoint clash orb
  if (fx.clashOrb) {
    const u = fx.clashPos ?? 1.0;
    const ox = lerp(x1, x2, u);
    const oy = lerp(y1, y2, u);
    const r = (fx.clashOrbRadius ?? 28) * pulse;
    const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r * 1.9);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.4, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(ox, oy, r * 1.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/**
 * Radial / hex barrier shell dome (shields, umbrellas, bubbles, soundwaves, radar sweeps).
 */
export function drawShellDome(ctx, fx, t, camX = 0) {
  const cx = (fx.cx ?? 0) - camX;
  const cy = fx.cy ?? 0;
  const r = (fx.radius ?? 90) + Math.sin(t * (fx.rippleFreq ?? 14)) * (fx.rippleAmp ?? 3);
  const a0 = ((fx.startDeg ?? -110) * Math.PI) / 180;
  const a1 = ((fx.endDeg ?? 110) * Math.PI) / 180;
  const col = fx.color || '#38f2ff';

  ctx.save();
  ctx.globalCompositeOperation = fx.additive === false ? 'source-over' : 'lighter';
  ctx.globalAlpha = fx.alpha ?? 0.6;
  ctx.strokeStyle = col;
  ctx.shadowColor = col;
  ctx.shadowBlur = 22;
  ctx.lineWidth = fx.lineWidth ?? 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1);
  ctx.stroke();

  if (fx.pattern === 'rings') {
    ctx.lineWidth = 2;
    ctx.globalAlpha = (fx.alpha ?? 0.6) * 0.55;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.82, a0, a1); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.64, a0, a1); ctx.stroke();
  }
  if (fx.fillAlpha) {
    ctx.fillStyle = col;
    ctx.globalAlpha = fx.fillAlpha;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Pre-bake a deterministic rigid debris burst (shattering glass/mask/rocks/bricks/plates).
 */
export function bakeRigidDebris(fx, groundY) {
  const rng = createRng(fx.seed ?? 101);
  const count = fx.count ?? 12;
  const [sMin, sMax] = fx.speedRange || [120, 380];
  const [aMin, aMax] = fx.angleRangeDeg || [-160, -20];
  const [szMin, szMax] = fx.sizeRange || [8, 22];
  const [sideMin, sideMax] = fx.sidesRange || [3, 5];
  const gravity = fx.gravity ?? 980;
  const restitution = fx.restitution ?? 0.42;
  const pieces = [];

  for (let i = 0; i < count; i++) {
    const ang = (lerp(aMin, aMax, rng()) * Math.PI) / 180;
    const spd = lerp(sMin, sMax, rng());
    const size = lerp(szMin, szMax, rng());
    const sides = sideMin + Math.floor(rng() * (sideMax - sideMin + 1));
    const poly = [];
    for (let k = 0; k < sides; k++) {
      const pa = (k / sides) * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const pr = size * (0.6 + rng() * 0.5);
      poly.push([Math.cos(pa) * pr, Math.sin(pa) * pr]);
    }
    pieces.push({
      x: fx.cx ?? 0,
      y: fx.cy ?? groundY - 120,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      rot: rng() * Math.PI * 2,
      spin: (rng() - 0.5) * 16,
      poly,
      color: fx.color || '#94a3b8',
      stroke: fx.stroke || '#e2e8f0',
    });
  }
  return { pieces, gravity, restitution, groundY };
}

export function stepRigidDebris(sim, dt) {
  for (const p of sim.pieces) {
    p.vy += sim.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.spin * dt;
    if (p.y > sim.groundY - 4) {
      p.y = sim.groundY - 4;
      p.vy = -p.vy * sim.restitution;
      p.vx *= 0.72;
      p.spin *= 0.65;
    }
  }
}

export function drawRigidDebris(ctx, snap, camX = 0, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  for (const p of snap) {
    ctx.save();
    ctx.translate(p.x - camX, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.stroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.poly[0][0], p.poly[0][1]);
    for (let i = 1; i < p.poly.length; i++) ctx.lineTo(p.poly[i][0], p.poly[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
