// stick-it v0.4 general-purpose deterministic 2D physics & math engine.
// Zero dependencies. Pure math helpers for ballistics, springs, pendulums,
// rigid-body collisions, boids steering, 2D fBM noise, arc-length splines, and balance checks.

import { clamp, createRng, lerp } from './math.js';

// ---------- 1. Deterministic 2D Value Noise & fBM ----------

function hash2D(ix, iy, seed = 0) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function noise2D(x, y, seed = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy) * 2 - 1;
}

export function fbm2D(x, y, octaves = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2D(x * freq, y * freq, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / (norm || 1);
}

// ---------- 2. Damped Harmonic Spring-Damper ----------

/**
 * Spring-damper using angular frequency (omega) and damping ratio (zeta):
 *   zeta < 1  -> underdamped (bouncy overshoot, great for pops & cartoon squash)
 *   zeta == 1 -> critically damped (fastest settle, zero overshoot, great for UI/camera)
 *   zeta > 1  -> overdamped (heavy/sluggish settle)
 */
export class SpringDamper {
  constructor(initial = 0, { omega = 12.0, zeta = 0.65 } = {}) {
    this.x = initial;
    this.v = 0;
    this.omega = omega;
    this.zeta = zeta;
  }

  step(target, dt) {
    // Semi-implicit Euler sub-stepped for unconditional stability
    const sub = 4;
    const sdt = dt / sub;
    const k = this.omega * this.omega;
    const c = 2 * this.zeta * this.omega;
    for (let i = 0; i < sub; i++) {
      const acc = -k * (this.x - target) - c * this.v;
      this.v += acc * sdt;
      this.x += this.v * sdt;
    }
    return this.x;
  }

  impulse(dv) {
    this.v += dv;
  }
}

export function evalAnalyticalSpring(t, from, to, { omega = 11.0, zeta = 0.55 } = {}) {
  if (t <= 0) return from;
  const x0 = from - to;
  if (Math.abs(zeta - 1) < 1e-4) {
    return to + (x0 * (1 + omega * t)) * Math.exp(-omega * t);
  }
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega * t);
    return to + decay * (x0 * Math.cos(wd * t) + ((zeta * omega * x0) / wd) * Math.sin(wd * t));
  }
  const s = Math.sqrt(zeta * zeta - 1);
  const r1 = -omega * (zeta - s);
  const r2 = -omega * (zeta + s);
  const c2 = (r1 * x0) / (r1 - r2);
  const c1 = x0 - c2;
  return to + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
}

// ---------- 3. Exact Ballistic Trajectory Solver ----------

/**
 * Given start (x0,y0), target (x1,y1), gravity g (>0, +Y down), and desired apex height
 * above the higher of start/target, returns exact { vx, vy, flightTime } so a projectile
 * or jumping character lands DEAD-CENTER on target!
 */
export function solveBallisticArc(start, target, apexAboveHighest = 120, gravity = 980) {
  const apexY = Math.min(start.y, target.y) - Math.max(1, apexAboveHighest);
  const hUp = start.y - apexY;
  const hDown = target.y - apexY;
  const vy = -Math.sqrt(2 * gravity * hUp);
  const tUp = Math.sqrt((2 * hUp) / gravity);
  const tDown = Math.sqrt((2 * hDown) / gravity);
  const flightTime = tUp + tDown;
  const vx = (target.x - start.x) / Math.max(1e-6, flightTime);
  return { vx, vy, flightTime, gravity };
}

export function sampleBallistic(start, solution, t) {
  const clampedT = clamp(t, 0, solution.flightTime);
  return {
    x: start.x + solution.vx * clampedT,
    y: start.y + solution.vy * clampedT + 0.5 * solution.gravity * clampedT * clampedT,
  };
}

// ---------- 4. Damped Nonlinear Pendulum ----------

export class Pendulum {
  constructor(angleRad = Math.PI * 0.3, { length = 180, gravity = 980, damping = 0.996 } = {}) {
    this.angle = angleRad; // 0 = hanging straight down (+Y)
    this.omega = 0;
    this.length = length;
    this.gravity = gravity;
    this.damping = damping;
  }

  step(dt, driveTorque = 0) {
    const sub = 4;
    const sdt = dt / sub;
    for (let i = 0; i < sub; i++) {
      const alpha = -(this.gravity / this.length) * Math.sin(this.angle) + driveTorque;
      this.omega = (this.omega + alpha * sdt) * Math.pow(this.damping, 1 / sub);
      this.angle += this.omega * sdt;
    }
    return this.angle;
  }

  bobPos(pivotX, pivotY) {
    return {
      x: pivotX + Math.sin(this.angle) * this.length,
      y: pivotY + Math.cos(this.angle) * this.length,
    };
  }
}

// ---------- 5. 2D Rigid-Circle Impulse Physics World ----------

export class CirclePhysicsWorld {
  constructor({ gravity = 980, bounds = { xMin: 0, xMax: 1280, yFloor: 580 } } = {}) {
    this.gravity = gravity;
    this.bounds = bounds;
    this.bodies = [];
  }

  addBody({ id, x, y, vx = 0, vy = 0, r = 22, mass = 1, restitution = 0.72, friction = 0.985, color = '#38bdf8' }) {
    const b = { id, x, y, vx, vy, r, mass, invMass: mass > 0 ? 1 / mass : 0, restitution, friction, color };
    this.bodies.push(b);
    return b;
  }

  step(dt) {
    const { xMin, xMax, yFloor } = this.bounds;
    const bodies = this.bodies;

    // Integrate
    for (const b of bodies) {
      if (b.invMass === 0) continue;
      b.vy += this.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Floor collision
      if (b.y + b.r > yFloor) {
        b.y = yFloor - b.r;
        if (b.vy > 0) b.vy = -b.vy * b.restitution;
        b.vx *= b.friction;
      }
      // Side wall collisions
      if (b.x - b.r < xMin) { b.x = xMin + b.r; if (b.vx < 0) b.vx = -b.vx * b.restitution; }
      if (b.x + b.r > xMax) { b.x = xMax - b.r; if (b.vx > 0) b.vx = -b.vx * b.restitution; }
    }

    // Pairwise circle-circle impulse resolution (conserves linear momentum!)
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const minDist = a.r + b.r;
        if (dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          const totalInv = a.invMass + b.invMass;
          if (totalInv === 0) continue;

          // Positional correction
          a.x -= nx * overlap * (a.invMass / totalInv);
          a.y -= ny * overlap * (a.invMass / totalInv);
          b.x += nx * overlap * (b.invMass / totalInv);
          b.y += ny * overlap * (b.invMass / totalInv);

          // Relative velocity along collision normal
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal > 0) continue;

          const e = Math.min(a.restitution, b.restitution);
          const jImp = (-(1 + e) * velAlongNormal) / totalInv;
          const impX = jImp * nx;
          const impY = jImp * ny;
          a.vx -= impX * a.invMass;
          a.vy -= impY * a.invMass;
          b.vx += impX * b.invMass;
          b.vy += impY * b.invMass;
        }
      }
    }
  }

  snapshot() {
    return this.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.r, color: b.color }));
  }

  totalMomentum() {
    return this.bodies.reduce((acc, b) => ({ x: acc.x + b.mass * b.vx, y: acc.y + b.mass * b.vy }), { x: 0, y: 0 });
  }
}

// ---------- 6. 2D Boids / Steering Flock Simulation ----------

export class BoidsFlock {
  constructor(count = 14, { bounds = [0, 40, 1280, 320], maxSpeed = 190, seed = 42, sepDist = 46, neighborDist = 110 } = {}) {
    const rng = createRng(seed);
    this.bounds = bounds;
    this.maxSpeed = maxSpeed;
    this.sepDist = sepDist;
    this.neighborDist = neighborDist;
    this.agents = [];
    for (let i = 0; i < count; i++) {
      const ang = (rng() - 0.5) * 0.7;
      const spd = maxSpeed * (0.65 + rng() * 0.35);
      this.agents.push({
        x: lerp(bounds[0], bounds[2], rng()),
        y: lerp(bounds[1], bounds[3], rng()),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
      });
    }
  }

  step(dt) {
    const [x0, y0, x1, y1] = this.bounds;
    const n = this.agents.length;
    const forces = this.agents.map(() => ({ fx: 0, fy: 0 }));

    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      let cx = 0, cy = 0, avx = 0, avy = 0, sx = 0, sy = 0, cnt = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const b = this.agents[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < this.neighborDist) {
          cx += b.x; cy += b.y;
          avx += b.vx; avy += b.vy;
          cnt++;
          if (d < this.sepDist) {
            sx -= dx / (d * d);
            sy -= dy / (d * d);
          }
        }
      }
      let fx = sx * 2400;
      let fy = sy * 2400;
      if (cnt > 0) {
        fx += (cx / cnt - a.x) * 0.65 + (avx / cnt - a.vx) * 1.4;
        fy += (cy / cnt - a.y) * 0.65 + (avy / cnt - a.vy) * 1.4;
      }
      // Gentle bias rightward & soft boundary push
      fx += 28;
      if (a.y < y0 + 24) fy += 240;
      if (a.y > y1 - 24) fy -= 240;
      forces[i].fx = fx;
      forces[i].fy = fy;
    }

    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      a.vx += forces[i].fx * dt;
      a.vy += forces[i].fy * dt;
      const spd = Math.hypot(a.vx, a.vy) || 1;
      if (spd > this.maxSpeed) { a.vx = (a.vx / spd) * this.maxSpeed; a.vy = (a.vy / spd) * this.maxSpeed; }
      else if (spd < this.maxSpeed * 0.45) { a.vx = (a.vx / spd) * this.maxSpeed * 0.45; a.vy = (a.vy / spd) * this.maxSpeed * 0.45; }
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      // Seamless horizontal wrap
      if (a.x > x1 + 40) a.x = x0 - 40;
      if (a.x < x0 - 40) a.x = x1 + 40;
    }
  }

  snapshot() {
    return this.agents.map((a) => ({ x: a.x, y: a.y, angleDeg: (Math.atan2(a.vy, a.vx) * 180) / Math.PI }));
  }
}

// ---------- 7. Arc-Length Parameterized Catmull-Rom Spline ----------

export function sampleCatmullRom(points, u) {
  const n = points.length;
  if (n === 0) return { x: 0, y: 0 };
  if (n === 1) return { x: points[0][0], y: points[0][1] };
  const s = clamp(u, 0, 1) * (n - 1);
  const i = Math.min(n - 2, Math.floor(s));
  const t = s - i;
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(n - 1, i + 2)];
  const t2 = t * t;
  const t3 = t2 * t;
  const calc = (a, b, c, d) =>
    0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return { x: calc(p0[0], p1[0], p2[0], p3[0]), y: calc(p0[1], p1[1], p2[1], p3[1]) };
}

export function buildArcLengthTable(points, samples = 80) {
  const table = [{ u: 0, s: 0, pt: sampleCatmullRom(points, 0) }];
  let total = 0;
  for (let i = 1; i <= samples; i++) {
    const u = i / samples;
    const pt = sampleCatmullRom(points, u);
    const prev = table[i - 1].pt;
    total += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    table.push({ u, s: total, pt });
  }
  return { table, totalLength: total };
}

export function sampleConstantSpeed(arcTable, frac) {
  const targetS = clamp(frac, 0, 1) * arcTable.totalLength;
  const tbl = arcTable.table;
  for (let i = 1; i < tbl.length; i++) {
    if (tbl[i].s >= targetS) {
      const prev = tbl[i - 1];
      const seg = tbl[i].s - prev.s || 1;
      const alpha = (targetS - prev.s) / seg;
      return { x: lerp(prev.pt.x, tbl[i].pt.x, alpha), y: lerp(prev.pt.y, tbl[i].pt.y, alpha) };
    }
  }
  return tbl[tbl.length - 1].pt;
}

// ---------- 8. Center-of-Mass & Balance Check ----------

const JOINT_WEIGHTS = {
  head: 0.08, chest: 0.24, spine: 0.14, pelvis: 0.16,
  elbow_l: 0.03, hand_l: 0.02, elbow_r: 0.03, hand_r: 0.02,
  knee_l: 0.09, foot_l: 0.05, knee_r: 0.09, foot_r: 0.05,
};

export function computeCenterOfMass(joints) {
  let sx = 0, sy = 0, tw = 0;
  for (const [id, w] of Object.entries(JOINT_WEIGHTS)) {
    const pt = joints[id];
    if (!pt) continue;
    sx += pt.x * w;
    sy += pt.y * w;
    tw += w;
  }
  return tw > 0 ? { x: sx / tw, y: sy / tw } : { x: 0, y: 0 };
}

export function isStaticallyBalanced(joints, marginPx = 24) {
  const com = computeCenterOfMass(joints);
  if (!joints.foot_l || !joints.foot_r) return true;
  const minX = Math.min(joints.foot_l.x, joints.foot_r.x) - marginPx;
  const maxX = Math.max(joints.foot_l.x, joints.foot_r.x) + marginPx;
  return com.x >= minX && com.x <= maxX;
}
