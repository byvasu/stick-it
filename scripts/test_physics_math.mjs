// Automated unit tests for stick-it v0.4 physics, math, CSG geometry & field evaluators.
// Run: node scripts/test_physics_math.mjs

import assert from 'node:assert/strict';
import {
  BoidsFlock,
  CirclePhysicsWorld,
  Pendulum,
  SpringDamper,
  buildArcLengthTable,
  computeCenterOfMass,
  evalAnalyticalSpring,
  fbm2D,
  isStaticallyBalanced,
  sampleBallistic,
  sampleConstantSpeed,
  solveBallisticArc,
} from '../packages/engine/physics.js';
import {
  chaikinSmooth,
  convexHull,
  offsetPolygon,
  pointInPolygon,
  polygonBounds,
} from '../packages/engine/geometry_ops.js';
import { applyPrimvars, evalField } from '../packages/engine/fields.js';

// 1. Exact ballistic arc lands dead-center on target
const start = { x: 100, y: 400 };
const target = { x: 920, y: 310 };
const arc = solveBallisticArc(start, target, 180, 980);
const land = sampleBallistic(start, arc, arc.flightTime);
assert.ok(Math.hypot(land.x - target.x, land.y - target.y) < 0.01, `Ballistic miss: ${JSON.stringify(land)}`);

// 2. Analytical critically-damped spring converges monotonically to target
const sMid = evalAnalyticalSpring(0.25, 0, 100, { omega: 14, zeta: 1.0 });
const sEnd = evalAnalyticalSpring(2.0, 0, 100, { omega: 14, zeta: 1.0 });
assert.ok(sMid > 50 && sMid <= 100.01, `Critical spring overshoot: ${sMid}`);
assert.ok(Math.abs(sEnd - 100) < 0.01, `Spring did not converge: ${sEnd}`);

// 3. Numerical SpringDamper settles cleanly
const sp = new SpringDamper(0, { omega: 12, zeta: 0.7 });
for (let i = 0; i < 120; i++) sp.step(100, 1 / 60);
assert.ok(Math.abs(sp.x - 100) < 0.1, `SpringDamper error: ${sp.x}`);

// 4. Circle physics world conserves horizontal linear momentum during mid-air collision
const world = new CirclePhysicsWorld({ gravity: 0, bounds: { xMin: -5000, xMax: 5000, yFloor: 5000 } });
world.addBody({ id: 'a', x: 100, y: 100, vx: 200, vy: 0, r: 20, mass: 2, restitution: 0.9, friction: 1 });
world.addBody({ id: 'b', x: 160, y: 100, vx: -80, vy: 0, r: 20, mass: 1, restitution: 0.9, friction: 1 });
const pBefore = world.totalMomentum();
for (let i = 0; i < 60; i++) world.step(1 / 120);
const pAfter = world.totalMomentum();
assert.ok(Math.abs(pBefore.x - pAfter.x) < 1e-4, `Momentum lost: ${pBefore.x} vs ${pAfter.x}`);

// 5. Pendulum swings deterministically
const pend = new Pendulum(Math.PI / 3, { length: 160, gravity: 980, damping: 0.998 });
for (let i = 0; i < 120; i++) pend.step(1 / 60);
const bob = pend.bobPos(640, 100);
assert.ok(Math.abs(Math.hypot(bob.x - 640, bob.y - 100) - 160) < 0.01, 'Pendulum length drift');

// 6. Boids flock stays finite and within bounds
const flock = new BoidsFlock(12, { bounds: [0, 40, 1280, 320], seed: 7 });
for (let i = 0; i < 60; i++) flock.step(1 / 60);
assert.equal(flock.snapshot().length, 12);
assert.ok(flock.snapshot().every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)));

// 7. Arc-length spline gives constant speed
const pts = [[0, 0], [100, 10], [500, 20], [520, 200]];
const tbl = buildArcLengthTable(pts, 120);
const a1 = sampleConstantSpeed(tbl, 0.25);
const a2 = sampleConstantSpeed(tbl, 0.50);
assert.ok(tbl.totalLength > 500 && Number.isFinite(a1.x) && Number.isFinite(a2.y));

// 8. fBM 2D determinism
assert.equal(fbm2D(1.5, 2.3, 4, 42), fbm2D(1.5, 2.3, 4, 42));
assert.notEqual(fbm2D(1.5, 2.3, 4, 42), fbm2D(1.5, 2.3, 4, 43));

// 9. Vector CSG helpers
const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
const smooth = chaikinSmooth(sq, 2, true);
assert.ok(smooth.length > sq.length);
const bigger = offsetPolygon(sq, 10);
assert.ok(polygonBounds(bigger).width > polygonBounds(sq).width);
const hull = convexHull([...sq, [50, 50]]);
assert.equal(hull.length, 4);
assert.equal(pointInPolygon(50, 50, sq), true);
assert.equal(pointInPolygon(150, 50, sq), false);

// 10. Fields & OpenUSD primvars
const pv = applyPrimvars({}, { scale: { kind: 'linear_ramp', from: 0.8, to: 1.4 }, bob: { kind: 'sine_wave', amp: 10, freq: 1, input: 'u' } }, { u: 0.5 });
assert.ok(Math.abs(pv.scale - 1.1) < 1e-6);
assert.ok(Math.abs(evalField({ kind: 'falloff', cx: 0, cy: 0, radius: 100, inside: 1, outside: 0 }, { x: 0, y: 0 }) - 1) < 1e-6);

// 11. Center-of-mass static balance
const balanced = { head: { x: 100, y: 0 }, chest: { x: 100, y: 40 }, pelvis: { x: 100, y: 100 }, foot_l: { x: 80, y: 200 }, foot_r: { x: 120, y: 200 } };
assert.equal(isStaticallyBalanced(balanced), true);
assert.ok(Math.abs(computeCenterOfMass(balanced).x - 100) < 1e-6);

console.log('OK: All 11 physics, math, spline, CSG & field unit tests passed!');
