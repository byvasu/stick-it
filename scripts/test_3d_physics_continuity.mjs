// Automated unit tests for stick-it v2.0 3D physics, C0 contact chains, 180° rule & NLE edit cuts.
// Run: node scripts/test_3d_physics_continuity.mjs

import assert from 'node:assert/strict';
import {
  Spring3D,
  VerletChain3D,
  buildArcLengthTable3D,
  compileTrajectoryChain,
  dist3,
  focalLengthToFovDeg,
  sampleBallistic3D,
  sampleSplineConstSpeed3D,
  sampleTrajectoryChain,
  solveBallistic3D,
  solveBallisticFixedTime3D,
} from '../packages/engine-3d/physics3d.js';
import {
  auditContacts,
  cameraSideOfAxis,
  check180Rule,
  extractAudioCuts,
  resolveEditShot,
} from '../packages/engine-3d/continuity.js';
import {
  auditFrustum,
  evalShotTransition,
  flattenActsToEdit,
  solveDollyZoomFovDeg,
} from '../packages/engine-3d/sequencer.js';

// 1. Exact 3D ballistic arc hits target dead-center
const s3 = solveBallistic3D({ x: 0, y: 1, z: 0 }, { x: 12, y: 2, z: -18 }, 6, 9.81);
const hit3 = sampleBallistic3D(s3, s3.flightTime);
assert.ok(dist3(hit3, { x: 12, y: 2, z: -18 }) < 1e-4, '3D ballistic miss');

// 2. Fixed-time 3D ballistic solver hits exact target at exact durationSec
const ft = solveBallisticFixedTime3D({ x: 0, y: 2.2, z: 8.9 }, { x: 0, y: 0.14, z: -4.4 }, 0.55, 9.81);
const ftHit = sampleBallistic3D(ft, 0.55);
assert.ok(dist3(ftHit, { x: 0, y: 0.14, z: -4.4 }) < 1e-4, 'Fixed-time ballistic miss');

// 3. C0-continuous multi-segment trajectory chain (zero teleporting!)
const chain = compileTrajectoryChain([
  { id: 'a', kind: 'ballistic', t0: 0, t1: 0.6, start: [0, 2, 10], end: [0, 0.14, -4] },
  { id: 'b', kind: 'ballistic', t0: 0.6, t1: 1.1, end: [0, 0.9, -8] },
  { id: 'c', kind: 'ballistic_apex', t0: 1.1, t1: 4.0, end: [16, 0.2, -24], apexAbove: 10 },
]);
const beforeB = sampleTrajectoryChain(chain, 0.5999);
const atB = sampleTrajectoryChain(chain, 0.6001);
assert.ok(dist3(beforeB, atB) < 0.05, `Chain discontinuity at bounce: ${dist3(beforeB, atB)}`);
assert.ok(dist3(sampleTrajectoryChain(chain, 1.1), { x: 0, y: 0.9, z: -8 }) < 1e-3);

// 4. 3D Catmull-Rom spline + constant-speed table
const tbl = buildArcLengthTable3D([[0, 0, 0], [5, 2, -5], [10, 4, -12]], 60);
assert.ok(tbl.totalLength > 10 && Number.isFinite(sampleSplineConstSpeed3D(tbl, 0.5).x));

// 5. 3D Spring & Verlet chain stay finite & preserve segment length
const sp = new Spring3D({ x: 0, y: 0, z: 0 }, { omega: 14, zeta: 0.9 });
for (let i = 0; i < 120; i++) sp.step({ x: 5, y: 3, z: -2 }, 1 / 60);
assert.ok(dist3(sp.p, { x: 5, y: 3, z: -2 }) < 0.05);

const vc = new VerletChain3D(6, 0.2);
for (let i = 0; i < 60; i++) vc.step({ x: 0, y: 2, z: 0 }, 1 / 60);
const vSnap = vc.snapshot();
assert.ok(Math.abs(dist3(vSnap[0], vSnap[1]) - 0.2) < 0.01);

// 6. Blender full-frame lens focal length converter
assert.ok(focalLengthToFovDeg(24) > focalLengthToFovDeg(50));
assert.ok(focalLengthToFovDeg(50) > focalLengthToFovDeg(85));

// 7. 180-degree rule checker catches illegal flip & permits neutral/same-side cuts
const a = { x: 0, y: 0, z: -9 }, b = { x: 0, y: 0, z: 9 };
const cams = {
  right1: { pos: [10, 3, 0] },
  right2: { pos: [6, 2, -5] },
  left_bad: { pos: [-10, 3, 0] },
  neutral: { pos: [0, 8, 18] },
};
assert.equal(cameraSideOfAxis(a, b, { x: 10, y: 3, z: 0 }), -cameraSideOfAxis(a, b, { x: -10, y: 3, z: 0 }));
assert.equal(check180Rule([{ id: '1', camera: 'right1' }, { id: '2', camera: 'right2' }], cams, a, b).ok, true);
assert.equal(check180Rule([{ id: '1', camera: 'right1' }, { id: '2', camera: 'left_bad' }], cams, a, b).ok, false);
assert.equal(check180Rule([{ id: '1', camera: 'right1' }, { id: '2', camera: 'neutral' }, { id: '3', camera: 'left_bad' }], cams, a, b).ok, true);

// 8. Contact audit catches gap > tolerance
const goodAudit = auditContacts([{ id: 'ok', time: 1, a: 'p', b: 'q', tolerance: 0.2 }], (r) => ({ x: 0, y: 0, z: r === 'p' ? 0 : 0.1 }));
const badAudit = auditContacts([{ id: 'bad', time: 1, a: 'p', b: 'q', tolerance: 0.2 }], (r) => ({ x: 0, y: 0, z: r === 'p' ? 0 : 1.5 }));
assert.equal(goodAudit.ok, true);
assert.equal(badAudit.ok, false);

// 9. NLE edit resolution & J-cut audio lead extraction
const ed = [
  { id: 's1', camera: 'c1', startSec: 0, durationSec: 3 },
  { id: 's2', camera: 'c2', startSec: 3, durationSec: 2, blendInSec: 0.5, audioCue: 'roar', audioLeadSec: 0.4 },
];
assert.equal(resolveEditShot(ed, 3.25).blendFrac, 0.5);
const cuts = extractAudioCuts(ed);
assert.equal(cuts[0].time, 2.6);

// 10. Hitchcock dolly-zoom preserves subject apparent height
const fovClose = solveDollyZoomFovDeg({ x: 0, y: 0, z: 6 }, { x: 0, y: 0, z: 0 }, 12, 30);
const fovFar = solveDollyZoomFovDeg({ x: 0, y: 0, z: 24 }, { x: 0, y: 0, z: 0 }, 12, 30);
assert.ok(fovClose > 30 && fovFar < 30);

// 11. Multi-act timeline flattener & transitions
const flat = flattenActsToEdit([
  { id: 'act1', shots: [{ id: 'a1', camera: 'c1', startSec: 0, durationSec: 2.5 }] },
  { id: 'act2', shots: [{ id: 'a2', camera: 'c2', startSec: 0, durationSec: 3.0 }] },
]);
assert.equal(flat[1].startSec, 2.5);
assert.equal(evalShotTransition({ transitionIn: { type: 'dip_black', durationSec: 0.4 } }, 0.2, 3.0).alpha, 0.5);

// 12. Automated frustum QA flags offscreen focus actors
const fBad = auditFrustum([{ id: 's', focusActor: 'hero', startSec: 0, durationSec: 2 }], () => ({ inView: false, headClipped: false }));
assert.equal(fBad.ok, false);

console.log('OK: All 12 3D physics, C0 contact, 180° rule, dolly-zoom, multi-act & frustum QA tests passed!');
