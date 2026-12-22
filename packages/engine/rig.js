// Canonical 15-joint humanoid rig (matches dump/rig/humanoid-15joint.json).
// Units are normalized character height (1.0 H = crown to sole).
// Coordinate system: +X = forward/right, +Y = down. Origin (0,0) = ground point directly under actor.

import { DEG2RAD, clamp, lerp, lerpVec, rotateVec, solveTwoBoneIK } from './math.js';

export const RIG_PROPORTIONS = {
  headRadius: 0.095,
  neckLength: 0.042,
  torsoUpper: 0.165,
  torsoLower: 0.155,
  upperArm: 0.168,
  forearm: 0.158,
  upperLeg: 0.215,
  lowerLeg: 0.215,
  footLength: 0.068,
  strokeTorso: 0.048,
  strokeLimbUpper: 0.040,
  strokeLimbLower: 0.034,
  strokeNeck: 0.036,
};

export const PROPORTION_PRESETS = {
  standard: RIG_PROPORTIONS,
  heroic_broad: {
    ...RIG_PROPORTIONS,
    headRadius: 0.088, neckLength: 0.040, torsoUpper: 0.180, torsoLower: 0.160,
    upperArm: 0.180, forearm: 0.168, upperLeg: 0.220, lowerLeg: 0.220,
    strokeTorso: 0.064, strokeLimbUpper: 0.048, strokeLimbLower: 0.040,
  },
  compact_cute: {
    ...RIG_PROPORTIONS,
    headRadius: 0.145, neckLength: 0.028, torsoUpper: 0.135, torsoLower: 0.125,
    upperArm: 0.140, forearm: 0.130, upperLeg: 0.175, lowerLeg: 0.175,
    strokeTorso: 0.056, strokeLimbUpper: 0.042, strokeLimbLower: 0.038,
  },
  tall_slender: {
    ...RIG_PROPORTIONS,
    headRadius: 0.080, neckLength: 0.050, torsoUpper: 0.180, torsoLower: 0.170,
    upperArm: 0.185, forearm: 0.175, upperLeg: 0.240, lowerLeg: 0.240,
    strokeTorso: 0.036, strokeLimbUpper: 0.028, strokeLimbLower: 0.024,
  },
};

export function resolveProportions(actor) {
  const base = PROPORTION_PRESETS[actor?.proportions] || RIG_PROPORTIONS;
  if (actor?.proportionOverrides) return { ...base, ...actor.proportionOverrides };
  return base;
}

/**
 * Universal named socket transform resolver (Spine / DragonBones slot pattern).
 * Returns world { x, y, angleDeg, facing, scale } so ANY primitive asset/cloth/chain
 * attaches cleanly to ANY socket on ANY rig.
 */
export function getSocketTransform(rig, socketId, groundY = null) {
  const j = rig.joints;
  const hPx = rig.heightPx;
  const facing = rig.facing;
  const boneAng = (a, b) => (a && b ? (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI : 0);

  switch (socketId) {
    case 'head':
    case 'face':
      return { x: j.head.x, y: j.head.y, angleDeg: boneAng(j.neck, j.head) + 90, facing, hPx };
    case 'neck':
      return { x: j.neck.x, y: j.neck.y, angleDeg: boneAng(j.chest, j.neck) + 90, facing, hPx };
    case 'chest':
    case 'back':
      return { x: j.chest.x, y: j.chest.y, angleDeg: boneAng(j.spine, j.chest) + 90, facing, hPx };
    case 'pelvis':
      return { x: j.pelvis.x, y: j.pelvis.y, angleDeg: boneAng(j.pelvis, j.spine) + 90, facing, hPx };
    case 'hand_l':
      return { x: j.hand_l.x, y: j.hand_l.y, angleDeg: boneAng(j.elbow_l, j.hand_l), facing, hPx };
    case 'hand_r':
      return { x: j.hand_r.x, y: j.hand_r.y, angleDeg: boneAng(j.elbow_r, j.hand_r), facing, hPx };
    case 'foot_l':
      return { x: j.foot_l.x, y: j.foot_l.y, angleDeg: 0, facing, hPx };
    case 'foot_r':
      return { x: j.foot_r.x, y: j.foot_r.y, angleDeg: 0, facing, hPx };
    case 'ground_under':
      return { x: j.pelvis.x, y: groundY ?? j.foot_r.y, angleDeg: 0, facing, hPx };
    default:
      return { x: j.chest.x, y: j.chest.y, angleDeg: 0, facing, hPx };
  }
}

/**
 * High-level local pose descriptor (in normalized H, facing +X):
 *   pelvis: { x, y }         (relative to ground anchor (0,0), typical standing y ~ -0.43)
 *   torsoLeanDeg: number     (positive tilts forward toward +X)
 *   spineCurveDeg: number    (extra chest bend for C-curve / line of action)
 *   headTiltDeg: number      (relative to neck)
 *   handL, handR: { x, y }   (IK target relative to ground anchor)
 *   footL, footR: { x, y }   (IK target relative to ground anchor; y=0 is floor!)
 *   squash: [sx, sy]         (volume-preserving around ground anchor)
 *   rotationDeg: number      (optional full-body roll around pelvis, e.g. parkour roll)
 *   expression: string       (optional: 'focus', 'shock', 'happy', 'none')
 *   smear: object|null       (optional smear metadata)
 *   weaponAngleDeg: number|null (optional override for held weapon orientation)
 */
export function neutralPose() {
  return {
    pelvis: { x: 0, y: -0.43 },
    torsoLeanDeg: 4,
    spineCurveDeg: 2,
    headTiltDeg: 0,
    handL: { x: -0.09, y: -0.44 },
    handR: { x: 0.11, y: -0.43 },
    footL: { x: -0.08, y: 0 },
    footR: { x: 0.09, y: 0 },
    squash: [1, 1],
    rotationDeg: 0,
    expression: 'none',
    smear: null,
    weaponAngleDeg: null,
  };
}

export function clonePose(p) {
  return {
    pelvis: { x: p.pelvis.x, y: p.pelvis.y },
    torsoLeanDeg: p.torsoLeanDeg,
    spineCurveDeg: p.spineCurveDeg || 0,
    headTiltDeg: p.headTiltDeg || 0,
    handL: { x: p.handL.x, y: p.handL.y },
    handR: { x: p.handR.x, y: p.handR.y },
    footL: { x: p.footL.x, y: p.footL.y },
    footR: { x: p.footR.x, y: p.footR.y },
    squash: p.squash ? [p.squash[0], p.squash[1]] : [1, 1],
    rotationDeg: p.rotationDeg || 0,
    expression: p.expression || 'none',
    smear: p.smear || null,
    weaponAngleDeg: p.weaponAngleDeg ?? null,
  };
}

export function blendPoses(a, b, t) {
  const s = clamp(t, 0, 1);
  return {
    pelvis: lerpVec(a.pelvis, b.pelvis, s),
    torsoLeanDeg: lerp(a.torsoLeanDeg, b.torsoLeanDeg, s),
    spineCurveDeg: lerp(a.spineCurveDeg || 0, b.spineCurveDeg || 0, s),
    headTiltDeg: lerp(a.headTiltDeg || 0, b.headTiltDeg || 0, s),
    handL: lerpVec(a.handL, b.handL, s),
    handR: lerpVec(a.handR, b.handR, s),
    footL: lerpVec(a.footL, b.footL, s),
    footR: lerpVec(a.footR, b.footR, s),
    squash: [
      lerp(a.squash?.[0] ?? 1, b.squash?.[0] ?? 1, s),
      lerp(a.squash?.[1] ?? 1, b.squash?.[1] ?? 1, s),
    ],
    rotationDeg: lerp(a.rotationDeg || 0, b.rotationDeg || 0, s),
    expression: s > 0.5 ? b.expression || 'none' : a.expression || 'none',
    smear: s > 0.5 ? b.smear || null : a.smear || null,
    weaponAngleDeg:
      a.weaponAngleDeg != null && b.weaponAngleDeg != null
        ? lerp(a.weaponAngleDeg, b.weaponAngleDeg, s)
        : s > 0.5 ? b.weaponAngleDeg ?? null : a.weaponAngleDeg ?? null,
  };
}

/**
 * Solve local pose descriptor into exact 2D world-space joint coordinates.
 * Applies facing flip (+1 right, -1 left), squash/stretch, optional roll, and exact 2-bone IK.
 */
export function solveRigWorld(pose, worldX, worldY, heightPx, facing = 1, props = RIG_PROPORTIONS) {
  // If direct joint coordinates already exist (e.g. from BVH mocap import), transform directly!
  if (pose.directJoints) {
    const out = {};
    for (const [id, pt] of Object.entries(pose.directJoints)) {
      out[id] = {
        x: worldX + pt.x * facing * heightPx,
        y: worldY + pt.y * heightPx,
      };
    }
    return {
      joints: out,
      heightPx,
      facing,
      expression: pose.expression || 'none',
      smear: pose.smear || null,
      weaponAngleDeg: pose.weaponAngleDeg ?? null,
      props,
    };
  }

  const [sx, sy] = pose.squash || [1, 1];
  const pelvis = { x: pose.pelvis.x, y: pose.pelvis.y };

  // Spine chain angles (-90 deg = straight up; +torsoLeanDeg leans toward +X)
  const lowerAngle = (-90 + pose.torsoLeanDeg) * DEG2RAD;
  const upperAngle = (-90 + pose.torsoLeanDeg + (pose.spineCurveDeg || 0)) * DEG2RAD;
  const neckAngle = (-90 + pose.torsoLeanDeg + (pose.spineCurveDeg || 0) * 0.6 + (pose.headTiltDeg || 0) * 0.5) * DEG2RAD;
  const headAngle = (-90 + pose.torsoLeanDeg * 0.5 + (pose.headTiltDeg || 0)) * DEG2RAD;

  const spine = {
    x: pelvis.x + Math.cos(lowerAngle) * props.torsoLower,
    y: pelvis.y + Math.sin(lowerAngle) * props.torsoLower,
  };
  const chest = {
    x: spine.x + Math.cos(upperAngle) * props.torsoUpper,
    y: spine.y + Math.sin(upperAngle) * props.torsoUpper,
  };
  const neck = {
    x: chest.x + Math.cos(neckAngle) * props.neckLength,
    y: chest.y + Math.sin(neckAngle) * props.neckLength,
  };
  const head = {
    x: neck.x + Math.cos(headAngle) * (props.headRadius * 0.92),
    y: neck.y + Math.sin(headAngle) * (props.headRadius * 0.92),
  };

  // Slight shoulder & hip offsets for natural silhouette separation
  const shoulderL = { x: chest.x - 0.015, y: chest.y + 0.01 };
  const shoulderR = { x: chest.x + 0.015, y: chest.y + 0.01 };
  const hipL = { x: pelvis.x - 0.012, y: pelvis.y };
  const hipR = { x: pelvis.x + 0.012, y: pelvis.y };

  // Solve 2-bone analytical IK for limbs
  // Screen coords (+Y down, +X right):
  //   Arm bends elbow BACK (bendSign = +1 bends toward +Y/-X when reaching down-forward)
  //   Leg bends knee FORWARD (bendSign = -1 bends knee toward +X when reaching down)
  const armL = solveTwoBoneIK(shoulderL, pose.handL, props.upperArm, props.forearm, 1);
  const armR = solveTwoBoneIK(shoulderR, pose.handR, props.upperArm, props.forearm, 1);
  const legL = solveTwoBoneIK(hipL, pose.footL, props.upperLeg, props.lowerLeg, -1);
  const legR = solveTwoBoneIK(hipR, pose.footR, props.upperLeg, props.lowerLeg, -1);

  const localJoints = {
    pelvis,
    spine,
    chest,
    neck,
    head,
    shoulder_l: shoulderL,
    elbow_l: armL.mid,
    hand_l: armL.end,
    shoulder_r: shoulderR,
    elbow_r: armR.mid,
    hand_r: armR.end,
    hip_l: hipL,
    knee_l: legL.mid,
    foot_l: legL.end,
    hip_r: hipR,
    knee_r: legR.mid,
    foot_r: legR.end,
  };

  // Optional full-body rotation (e.g. parkour roll / flip) around pelvis
  const rollRad = (pose.rotationDeg || 0) * DEG2RAD;
  const worldJoints = {};
  for (const [id, pt] of Object.entries(localJoints)) {
    let lx = pt.x;
    let ly = pt.y;
    if (rollRad !== 0) {
      const r = rotateVec(lx - pelvis.x, ly - pelvis.y, rollRad);
      lx = pelvis.x + r.x;
      ly = pelvis.y + r.y;
    }
    // Apply volume-preserving squash/stretch around ground contact (y=0)
    lx *= sx;
    ly *= sy;
    worldJoints[id] = {
      x: worldX + lx * facing * heightPx,
      y: worldY + ly * heightPx,
    };
  }

  return {
    joints: worldJoints,
    heightPx,
    facing,
    expression: pose.expression || 'none',
    smear: pose.smear || null,
    weaponAngleDeg: pose.weaponAngleDeg ?? null,
    props,
  };
}
