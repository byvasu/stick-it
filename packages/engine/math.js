// stick-it core math, easing, PRNG, IK solvers, and Verlet chains.
// Zero dependencies. Deterministic by design.

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export const EASINGS = {
  linear: (t) => clamp(t, 0, 1),
  sine_in_out: (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1)),
  quad_in: (t) => { const x = clamp(t, 0, 1); return x * x; },
  quad_out: (t) => { const x = clamp(t, 0, 1); return 1 - (1 - x) * (1 - x); },
  quad_in_out: (t) => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  },
  cubic_in: (t) => { const x = clamp(t, 0, 1); return x * x * x; },
  cubic_out: (t) => { const x = clamp(t, 0, 1); return 1 - Math.pow(1 - x, 3); },
  cubic_in_out: (t) => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  expo_out: (t) => { const x = clamp(t, 0, 1); return x === 1 ? 1 : 1 - Math.pow(2, -10 * x); },
  expo_in_out: (t) => {
    const x = clamp(t, 0, 1);
    if (x === 0 || x === 1) return x;
    return x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2;
  },
  back_out: (t) => {
    const x = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  },
  spring_overshoot: (t) => {
    const x = clamp(t, 0, 1);
    return 1 - Math.exp(-6.5 * x) * Math.cos(Math.PI * 3.1 * x);
  },
};

export function ease(name, t) {
  const fn = EASINGS[name] || EASINGS.cubic_in_out;
  return fn(t);
}

// Deterministic PRNG (Mulberry32)
export function createRng(seed = 42) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic smooth 1D value noise for camera shake & wind
export function noise1D(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const h = (n) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  };
  return lerp(h(i), h(i + 1), u);
}

export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function vec(x = 0, y = 0) {
  return { x, y };
}

export function lerpVec(a, b, t) {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

export function rotateVec(x, y, rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Exact 2-bone analytical Inverse Kinematics (Law of Cosines).
 * Returns mid (elbow/knee) and clamped end (hand/foot) positions.
 * bendSign: +1 bends toward right-hand normal of (root->target), -1 bends opposite.
 */
export function solveTwoBoneIK(root, target, len1, len2, bendSign = 1) {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = Math.max(0.0001, len1 + len2 - 0.0005);
  const minReach = Math.abs(len1 - len2) + 0.0005;
  const d = clamp(rawDist, minReach, maxReach);

  const dirAngle = Math.atan2(dy, dx);
  const cosAngle = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const offsetAngle = Math.acos(cosAngle) * (bendSign >= 0 ? 1 : -1);

  const mid = {
    x: root.x + Math.cos(dirAngle + offsetAngle) * len1,
    y: root.y + Math.sin(dirAngle + offsetAngle) * len1,
  };
  const end = {
    x: root.x + Math.cos(dirAngle) * d,
    y: root.y + Math.sin(dirAngle) * d,
  };
  return { mid, end };
}

/**
 * FABRIK (Forward And Backward Reaching Inverse Kinematics) for multi-joint chains.
 */
export function solveFABRIK(points, lengths, target, iterations = 6) {
  const n = points.length;
  if (n < 2) return points.map((p) => ({ ...p }));
  const pts = points.map((p) => ({ x: p.x, y: p.y }));
  const root = { x: pts[0].x, y: pts[0].y };

  for (let iter = 0; iter < iterations; iter++) {
    // Backward pass (from tip to root)
    pts[n - 1].x = target.x;
    pts[n - 1].y = target.y;
    for (let i = n - 2; i >= 0; i--) {
      const dx = pts[i].x - pts[i + 1].x;
      const dy = pts[i].y - pts[i + 1].y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const r = lengths[i] / d;
      pts[i].x = pts[i + 1].x + dx * r;
      pts[i].y = pts[i + 1].y + dy * r;
    }
    // Forward pass (anchor root)
    pts[0].x = root.x;
    pts[0].y = root.y;
    for (let i = 0; i < n - 1; i++) {
      const dx = pts[i + 1].x - pts[i].x;
      const dy = pts[i + 1].y - pts[i].y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const r = lengths[i] / d;
      pts[i + 1].x = pts[i].x + dx * r;
      pts[i + 1].y = pts[i].y + dy * r;
    }
  }
  return pts;
}

/**
 * Fixed-timestep Verlet chain for scarves, capes, headbands, ropes.
 * Must be stepped inside the deterministic pre-bake pass.
 */
export class VerletChain {
  constructor(count, segmentLength, { damping = 0.92, gravity = 1.6, windScale = 1.0 } = {}) {
    this.count = count;
    this.segmentLength = segmentLength;
    this.damping = damping;
    this.gravity = gravity;
    this.windScale = windScale;
    this.nodes = [];
    this.initialized = false;
  }

  reset(anchorX, anchorY, dirX = -1, dirY = 0.25) {
    const len = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / len;
    const uy = dirY / len;
    this.nodes = [];
    for (let i = 0; i < this.count; i++) {
      const x = anchorX + ux * i * this.segmentLength;
      const y = anchorY + uy * i * this.segmentLength;
      this.nodes.push({ x, y, px: x, py: y });
    }
    this.initialized = true;
  }

  step(anchorX, anchorY, dt, windX = 0, windY = 0, time = 0) {
    if (!this.initialized) this.reset(anchorX, anchorY);
    const dt2 = dt * dt;

    // Anchor root node
    this.nodes[0].x = anchorX;
    this.nodes[0].y = anchorY;
    this.nodes[0].px = anchorX;
    this.nodes[0].py = anchorY;

    // Verlet integration
    for (let i = 1; i < this.count; i++) {
      const n = this.nodes[i];
      const vx = (n.x - n.px) * this.damping;
      const vy = (n.y - n.py) * this.damping;
      n.px = n.x;
      n.py = n.y;
      const flutter = Math.sin(time * 9.5 + i * 1.15) * 0.55 * this.windScale;
      const ax = (windX * this.windScale) + flutter;
      const ay = this.gravity + windY * this.windScale + Math.cos(time * 7.2 + i * 0.9) * 0.28;
      n.x += vx + ax * dt2;
      n.y += vy + ay * dt2;
    }

    // Distance constraints (multiple relaxation iterations)
    for (let iter = 0; iter < 5; iter++) {
      this.nodes[0].x = anchorX;
      this.nodes[0].y = anchorY;
      for (let i = 0; i < this.count - 1; i++) {
        const a = this.nodes[i];
        const b = this.nodes[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = (d - this.segmentLength) / d;
        if (i === 0) {
          b.x -= dx * diff;
          b.y -= dy * diff;
        } else {
          a.x += dx * diff * 0.5;
          a.y += dy * diff * 0.5;
          b.x -= dx * diff * 0.5;
          b.y -= dy * diff * 0.5;
        }
      }
    }
  }

  snapshot() {
    return this.nodes.map((n) => ({ x: n.x, y: n.y }));
  }
}
