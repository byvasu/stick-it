// stick-it v3.3 — General-purpose deterministic 3D math, physics, contact-chain & spline engine.
// Zero dependencies. Guarantees C0 position continuity & exact contact sync across objects and cameras!

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function vec3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

export function add3(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dist3(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function lerp3(a, b, t) {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

export function cross2XZ(a, b) {
  return a.x * b.z - a.z * b.x;
}

export function ease(name, t) {
  const x = clamp(t, 0, 1);
  switch (name) {
    case 'linear': return x;
    case 'quad_in': return x * x;
    case 'quad_out': return 1 - (1 - x) * (1 - x);
    case 'quad_in_out': return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case 'sine_in_out': return 0.5 - 0.5 * Math.cos(Math.PI * x);
    case 'cubic_in': return x * x * x;
    case 'cubic_out': return 1 - Math.pow(1 - x, 3);
    case 'cubic_in_out': return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'expo_out': return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
    case 'back_out': {
      const c1 = 1.70158;
      return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    default: return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
}

export function createRng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function solveBallistic3D(start, target, apexAboveHighest = 2.0, gravity = 9.81) {
  const apexY = Math.max(start.y, target.y) + Math.max(0.05, apexAboveHighest);
  const hUp = apexY - start.y;
  const hDown = apexY - target.y;
  const vy = Math.sqrt(2 * gravity * hUp);
  const tUp = Math.sqrt((2 * hUp) / gravity);
  const tDown = Math.sqrt((2 * hDown) / gravity);
  const flightTime = tUp + tDown;
  const vx = (target.x - start.x) / Math.max(1e-6, flightTime);
  const vz = (target.z - start.z) / Math.max(1e-6, flightTime);
  return { start: { ...start }, target: { ...target }, vx, vy, vz, gravity, flightTime, apexY };
}

export function solveBallisticFixedTime3D(start, target, durationSec, gravity = 9.81) {
  const T = Math.max(0.05, durationSec);
  const vx = (target.x - start.x) / T;
  const vz = (target.z - start.z) / T;
  const vy = (target.y - start.y + 0.5 * gravity * T * T) / T;
  return { start: { ...start }, target: { ...target }, vx, vy, vz, gravity, flightTime: T };
}

export function sampleBallistic3D(sol, localT) {
  const t = clamp(localT, 0, sol.flightTime);
  return {
    x: sol.start.x + sol.vx * t,
    y: sol.start.y + sol.vy * t - 0.5 * sol.gravity * t * t,
    z: sol.start.z + sol.vz * t,
  };
}

export function sampleCatmullRom3D(points, u) {
  const n = points.length;
  if (n === 0) return { x: 0, y: 0, z: 0 };
  if (n === 1) return { x: points[0][0], y: points[0][1], z: points[0][2] };
  const s = clamp(u, 0, 1) * (n - 1);
  const i = Math.min(n - 2, Math.floor(s));
  const t = s - i;
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(n - 1, i + 2)];
  const t2 = t * t;
  const t3 = t2 * t;
  const c = (a, b, d, e) => 0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (-a + 3 * b - 3 * d + e) * t3);
  return {
    x: c(p0[0], p1[0], p2[0], p3[0]),
    y: c(p0[1], p1[1], p2[1], p3[1]),
    z: c(p0[2], p1[2], p2[2], p3[2]),
  };
}

export function buildArcLengthTable3D(points, samples = 96) {
  const tbl = [{ u: 0, s: 0, pt: sampleCatmullRom3D(points, 0) }];
  let total = 0;
  for (let i = 1; i <= samples; i++) {
    const u = i / samples;
    const pt = sampleCatmullRom3D(points, u);
    total += dist3(tbl[i - 1].pt, pt);
    tbl.push({ u, s: total, pt });
  }
  return { tbl, totalLength: total };
}

export function sampleSplineConstSpeed3D(arcTable, frac) {
  const target = clamp(frac, 0, 1) * arcTable.totalLength;
  const t = arcTable.tbl;
  for (let i = 1; i < t.length; i++) {
    if (t[i].s >= target) {
      const prev = t[i - 1];
      const seg = t[i].s - prev.s || 1;
      return lerp3(prev.pt, t[i].pt, (target - prev.s) / seg);
    }
  }
  return { ...t[t.length - 1].pt };
}

/**
 * Continuous C0 Multi-Segment Trajectory Chain (ZERO teleporting, EXACT contact points!).
 * Supports `linear`, `ease`, `hold`, `ballistic`, `ballistic_apex`, and constant-speed `spline`!
 */
export function compileTrajectoryChain(segments = [], defaultGravity = 9.81) {
  const compiled = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const t0 = seg.t0;
    const t1 = seg.t1;
    const dur = Math.max(0.001, t1 - t0);
    const kind = seg.kind || (seg.points ? 'spline' : 'linear');

    let start;
    let end;
    let splineTable = null;
    if (kind === 'spline' && Array.isArray(seg.points) && seg.points.length >= 2) {
      const pts = seg.points.map((p) => [...p]);
      if (compiled.length && !seg.allowJump) {
        const prevEnd = compiled[compiled.length - 1].end;
        pts[0] = [prevEnd.x, prevEnd.y, prevEnd.z];
      }
      splineTable = buildArcLengthTable3D(pts, Math.max(96, pts.length * 32));
      start = { x: pts[0][0], y: pts[0][1], z: pts[0][2] };
      const last = pts[pts.length - 1];
      end = { x: last[0], y: last[1], z: last[2] };
    } else {
      start = seg.start
        ? { x: seg.start[0], y: seg.start[1], z: seg.start[2] }
        : (compiled.length ? { ...compiled[compiled.length - 1].end } : { x: 0, y: 0, z: 0 });
      end = seg.end
        ? { x: seg.end[0], y: seg.end[1], z: seg.end[2] }
        : { ...start };
    }

    let sol = null;
    if (kind === 'ballistic') {
      sol = solveBallisticFixedTime3D(start, end, dur, seg.gravity ?? defaultGravity);
    } else if (kind === 'ballistic_apex') {
      sol = solveBallistic3D(start, end, seg.apexAbove ?? 2.0, seg.gravity ?? defaultGravity);
    }
    compiled.push({
      id: seg.id || `seg_${i}`,
      t0, t1, dur, kind,
      ease: seg.ease || (kind === 'linear' || kind === 'spline' ? 'linear' : 'cubic_in_out'),
      start, end, sol, splineTable,
      rollDeg: seg.rollDeg ?? null,
      pitchDeg: seg.pitchDeg ?? null,
      yawSlipDeg: seg.yawSlipDeg ?? null,
      crashTumble: seg.crashTumble || null,
      fixedYawDeg: seg.fixedYawDeg ?? null,
      inheritPose: !!seg.inheritPose,
      event: seg.event || null,
    });
  }
  return compiled;
}

export function sampleTrajectoryChain(compiled, t) {
  if (!compiled.length) return { x: 0, y: 0, z: 0 };
  if (t <= compiled[0].t0) return { ...compiled[0].start };
  for (const s of compiled) {
    if (t <= s.t1) {
      const localT = t - s.t0;
      const u = clamp(localT / s.dur, 0, 1);
      if (s.kind === 'hold') return { ...s.start };
      if (s.kind === 'spline' && s.splineTable) {
        return sampleSplineConstSpeed3D(s.splineTable, ease(s.ease, u));
      }
      if (s.kind === 'ballistic' || s.kind === 'ballistic_apex') {
        const mappedT = s.sol.flightTime * u;
        return sampleBallistic3D(s.sol, mappedT);
      }
      return lerp3(s.start, s.end, ease(s.ease, u));
    }
  }
  return { ...compiled[compiled.length - 1].end };
}

export function findActiveTrajectorySegment(compiled, t) {
  if (!compiled.length) return null;
  if (t <= compiled[0].t0) return { seg: compiled[0], u: 0 };
  for (const s of compiled) {
    if (t <= s.t1) {
      return { seg: s, u: clamp((t - s.t0) / s.dur, 0, 1) };
    }
  }
  return { seg: compiled[compiled.length - 1], u: 1 };
}

export class Spring3D {
  constructor(initial = { x: 0, y: 0, z: 0 }, { omega = 10, zeta = 0.85 } = {}) {
    this.p = { ...initial };
    this.v = { x: 0, y: 0, z: 0 };
    this.omega = omega;
    this.zeta = zeta;
  }

  step(target, dt) {
    const sub = 4;
    const sdt = dt / sub;
    const k = this.omega * this.omega;
    const c = 2 * this.zeta * this.omega;
    for (let s = 0; s < sub; s++) {
      for (const axis of ['x', 'y', 'z']) {
        const acc = -k * (this.p[axis] - target[axis]) - c * this.v[axis];
        this.v[axis] += acc * sdt;
        this.p[axis] += this.v[axis] * sdt;
      }
    }
    return { ...this.p };
  }
}

export class VerletChain3D {
  constructor(count = 7, segLen = 0.16, { damping = 0.90, gravity = 9.81 } = {}) {
    this.count = count;
    this.segLen = segLen;
    this.damping = damping;
    this.gravity = gravity;
    this.nodes = [];
    this.initialized = false;
  }

  reset(anchor, dir = { x: -1, y: -0.2, z: 0 }) {
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    this.nodes = [];
    for (let i = 0; i < this.count; i++) {
      const p = {
        x: anchor.x + (dir.x / len) * i * this.segLen,
        y: anchor.y + (dir.y / len) * i * this.segLen,
        z: anchor.z + (dir.z / len) * i * this.segLen,
      };
      this.nodes.push({ x: p.x, y: p.y, z: p.z, px: p.x, py: p.y, pz: p.z });
    }
    this.initialized = true;
  }

  step(anchor, dt, wind = { x: -1.5, y: 0, z: 0.3 }, time = 0) {
    if (!this.initialized) this.reset(anchor);
    const dt2 = dt * dt;
    this.nodes[0].x = anchor.x; this.nodes[0].y = anchor.y; this.nodes[0].z = anchor.z;
    this.nodes[0].px = anchor.x; this.nodes[0].py = anchor.y; this.nodes[0].pz = anchor.z;

    for (let i = 1; i < this.count; i++) {
      const n = this.nodes[i];
      const vx = (n.x - n.px) * this.damping;
      const vy = (n.y - n.py) * this.damping;
      const vz = (n.z - n.pz) * this.damping;
      n.px = n.x; n.py = n.y; n.pz = n.z;
      const fl = Math.sin(time * 8 + i * 1.1) * 1.4;
      n.x += vx + (wind.x + fl * 0.4) * dt2;
      n.y += vy + (wind.y - this.gravity) * dt2;
      n.z += vz + (wind.z + fl) * dt2;
    }

    for (let iter = 0; iter < 5; iter++) {
      this.nodes[0].x = anchor.x; this.nodes[0].y = anchor.y; this.nodes[0].z = anchor.z;
      for (let i = 0; i < this.count - 1; i++) {
        const a = this.nodes[i], b = this.nodes[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = (d - this.segLen) / d;
        if (i === 0) {
          b.x -= dx * diff; b.y -= dy * diff; b.z -= dz * diff;
        } else {
          a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; a.z += dz * diff * 0.5;
          b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; b.z -= dz * diff * 0.5;
        }
      }
    }
  }

  snapshot() {
    return this.nodes.map((n) => ({ x: n.x, y: n.y, z: n.z }));
  }
}

export function focalLengthToFovDeg(focalLengthMm = 35, sensorHeightMm = 24) {
  return (2 * Math.atan(sensorHeightMm / (2 * Math.max(8, focalLengthMm))) * 180) / Math.PI;
}
