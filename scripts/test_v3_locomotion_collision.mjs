// Unit tests for stick-it v3.0 zero-slide IK locomotion, single-owner props & hard collision/occlusion QA.
// Run: node scripts/test_v3_locomotion_collision.mjs

import assert from 'node:assert/strict';
import {
  prebakeFootLockedGait3D,
  resolvePropOwnerAt,
  sampleGait3D,
  solveLegAnglesLocal,
  solveTwoBoneIK3D,
} from '../packages/engine-3d/locomotion3d.js';
import {
  auditCameraOcclusion,
  auditFootSlide,
  auditGroundContact,
  auditInterpenetration,
  capsuleVsAABBOverlap,
  capsuleVsCapsuleOverlap,
  makeAABB,
  rayVsAABB,
} from '../packages/engine-3d/collision3d.js';
import {
  aabbOverlap2D,
  auditFootSlide2D,
  prebakeFootLockedGait2D,
  solveTwoBoneIK2D,
} from '../packages/engine/locomotion2d.js';

// 1. 3D 2-bone analytical IK preserves exact limb lengths when reachable
const ik = solveTwoBoneIK3D({ x: 0, y: 1, z: 0 }, { x: 0, y: 0.25, z: 0.3 }, 0.5, 0.5, { x: 0, y: 0, z: 1 });
const l1 = Math.hypot(ik.mid.x - ik.root.x, ik.mid.y - ik.root.y, ik.mid.z - ik.root.z);
const l2 = Math.hypot(ik.end.x - ik.mid.x, ik.end.y - ik.mid.y, ik.end.z - ik.mid.z);
assert.ok(Math.abs(l1 - 0.5) < 1e-4 && Math.abs(l2 - 0.5) < 1e-4, `IK bone stretch: ${l1}, ${l2}`);

// 2. Zero-slide 3D root-motion walk cycle passes HARD footSlide audit!
const bakedWalk = prebakeFootLockedGait3D({ startPos: [-3, 0, 0], endPos: [3, 0, 0], durationSec: 4.0, ease: 'sine_in_out' }, 24);
const fsRes = auditFootSlide([{ actorId: 'alex', frames: bakedWalk.frames }], 0.01);
assert.equal(fsRes.ok, true, `3D foot slide detected: ${JSON.stringify(fsRes)}`);
assert.ok(bakedWalk.frames.length >= 90);
const midSample = sampleGait3D(bakedWalk, 2.0);
assert.ok(Math.abs(midSample.rootPos.x) < 0.05 && Number.isFinite(midSample.legL.hipRotX));

// 3. Leg IK local angle solver yields positive backward knee bend
const la = solveLegAnglesLocal({ x: 0, y: 0.88, z: 0 }, { x: 0, y: 0.0, z: 0.1 }, 0, 0.44, 0.44);
assert.ok(la.kneeRotX >= 0 && Number.isFinite(la.hipRotX));

// 4. Hard footSlide audit CATCHES deliberate moonwalking/sliding feet!
const badGait = [{
  actorId: 'slider',
  frames: [
    { t: 0.0, leftPlanted: true, rightPlanted: true, leftFoot: { x: 0, y: 0, z: 0 }, rightFoot: { x: 0, y: 0, z: 0 } },
    { t: 0.04, leftPlanted: true, rightPlanted: true, leftFoot: { x: 0.25, y: 0, z: 0 }, rightFoot: { x: 0, y: 0, z: 0 } },
  ],
}];
assert.equal(auditFootSlide(badGait, 0.035).ok, false);

// 5. Capsule vs AABB catches actor standing inside a car or closed door
const carBox = makeAABB([0, 0.8, 0], [4.2, 1.6, 1.85], true);
assert.ok(capsuleVsAABBOverlap({ x: 0, y: 0, z: 0 }, 0.22, 1.78, carBox) > 0.5);
assert.equal(capsuleVsAABBOverlap({ x: 3.0, y: 0, z: 0 }, 0.22, 1.78, carBox), 0);

// 6. Capsule vs Capsule catches two actors overlapping
assert.ok(capsuleVsCapsuleOverlap({ x: 0, y: 0, z: 0 }, 0.22, 1.78, { x: 0.1, y: 0, z: 0 }, 0.22, 1.78) > 0.3);
assert.equal(capsuleVsCapsuleOverlap({ x: 0, y: 0, z: 0 }, 0.22, 1.78, { x: 1.0, y: 0, z: 0 }, 0.22, 1.78), 0);

// 7. Interpenetration QA fails on clipping, passes when clear
const penBad = auditInterpenetration([{ t: 1.0, actors: [{ id: 'a', pos: { x: 0, y: 0, z: 0 } }] }], [{ id: 'car', ...carBox }]);
const penGood = auditInterpenetration([{ t: 1.0, actors: [{ id: 'a', pos: { x: 3.2, y: 0, z: 1.5 } }] }], [{ id: 'car', ...carBox }]);
assert.equal(penBad.ok, false);
assert.equal(penGood.ok, true);

// 8. Ray vs AABB camera occlusion catches wall/head between lens and target!
const wallBox = makeAABB([0, 1.5, 3], [6, 3, 0.4], true);
assert.ok(rayVsAABB({ x: 0, y: 1.5, z: 6 }, { x: 0, y: 0, z: -1 }, 6, wallBox) !== null);
assert.equal(rayVsAABB({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 0, z: -1 }, 2, wallBox), null);
assert.equal(auditCameraOcclusion([{ shotId: 's1', t: 1, pos: { x: 0, y: 1.5, z: 6 }, look: { x: 0, y: 1.5, z: 0 } }], [{ id: 'wall', ...wallBox }]).ok, false);

// 9. Ground contact catches floating/sunk actor
assert.equal(auditGroundContact([{ t: 0, actors: [{ id: 'a', pos: { x: 0, y: 0.4, z: 0 } }] }], () => 0, 0.04).ok, false);
assert.equal(auditGroundContact([{ t: 0, actors: [{ id: 'a', pos: { x: 0, y: 0.0, z: 0 } }] }], () => 0, 0.04).ok, true);

// 10. Single-owner prop handoff switches cleanly at exact timestamp
const ownership = [
  { startSec: 0, owner: 'world', pos: [0, 1, 0] },
  { startSec: 2.0, owner: 'hero.hand_r' },
  { startSec: 4.5, owner: 'cust.hand_r' },
];
assert.equal(resolvePropOwnerAt(ownership, 1.0).owner, 'world');
assert.equal(resolvePropOwnerAt(ownership, 2.5).owner, 'hero.hand_r');
assert.equal(resolvePropOwnerAt(ownership, 5.0).owner, 'cust.hand_r');

// 11. 2D zero-slide foot-locked walk + 2D IK + 2D AABB overlap
const ik2 = solveTwoBoneIK2D({ x: 0, y: 0 }, { x: 40, y: 60 }, 50, 50, 1);
assert.ok(Math.abs(Math.hypot(ik2.mid.x - ik2.root.x, ik2.mid.y - ik2.root.y) - 50) < 1e-3);
const g2 = prebakeFootLockedGait2D({ x0: 100, x1: 500, groundY: 600, durationSec: 3.0, fps: 24 });
assert.equal(auditFootSlide2D(g2.frames, 1.0).ok, true);
assert.ok(aabbOverlap2D({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }) !== null);
assert.equal(aabbOverlap2D({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }), null);

// 12. Foreground non-focus actor blocking speaker face is CAUGHT by cameraOcclusion; clean OTS passes!
const blockerActor = [{ id: 'zed', min: { x: -0.2, y: 1.0, z: -0.2 }, max: { x: 0.2, y: 1.85, z: 0.2 } }];
const blockedOts = auditCameraOcclusion(
  [{ shotId: 'ots_bad', t: 4.5, focusActor: 'lin', focusHead: { x: 0, y: 1.5, z: -1.5 }, pos: { x: 0, y: 1.5, z: 1.5 }, look: { x: 0, y: 1.5, z: -1.5 } }],
  [],
  () => blockerActor,
);
assert.equal(blockedOts.ok, false, 'Foreground actor blocking speaker must fail cameraOcclusion');
assert.equal(blockedOts.warnings[0].kind, 'actor_blocker');

const cleanOts = auditCameraOcclusion(
  [{ shotId: 'ots_good', t: 4.5, focusActor: 'lin', focusHead: { x: 0.65, y: 1.5, z: -1.5 }, pos: { x: 0.45, y: 1.5, z: 1.5 }, look: { x: 0.65, y: 1.5, z: -1.5 } }],
  [],
  () => blockerActor,
);
assert.equal(cleanOts.ok, true, 'Clear over-the-shoulder framing must pass cameraOcclusion');

console.log('OK: All 12 v3.1 zero-slide IK, single-owner prop, collision, actor+prop occlusion & ground-contact QA tests passed!');
