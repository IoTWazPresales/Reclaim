/**
 * Exercise figure: 3D joint rig. Pure maths, no React, Skia or Expo imports.
 *
 * Axes in metres: x = the lifter's side to side, y = up, z = the way the lifter faces.
 * A motion says where the pelvis, hands and feet are; two-bone IK places the elbows and
 * knees, so a hand on a bar stays on the bar in every frame.
 */
export type Vec = readonly [number, number, number];
export type Side = 1 | -1;

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec): number => Math.sqrt(dot(a, a));
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec): Vec => {
  const l = len(a);
  return l < 1e-9 ? [0, 1, 0] : mul(a, 1 / l);
};
export const along = (a: Vec, dir: Vec, k: number): Vec => add(a, mul(dir, k));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const mixV = (a: Vec, b: Vec, t: number): Vec => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const rad = (deg: number): number => (deg * Math.PI) / 180;
export const sinD = (deg: number): number => Math.sin(rad(deg));
export const cosD = (deg: number): number => Math.cos(rad(deg));

/** Segment lengths, metres. Forearm runs to the centre of the grip. */
export const BONE = {
  spineLow: 0.24,
  spineHigh: 0.26,
  shoulderHalf: 0.185,
  hipHalf: 0.095,
  upperArm: 0.29,
  forearm: 0.3,
  thigh: 0.43,
  shank: 0.42,
} as const;
export const ARM = BONE.upperArm + BONE.forearm;
export const LEG = BONE.thigh + BONE.shank;

export type Torso = {
  pelvis: Vec;
  mid: Vec;
  chest: Vec;
  /** Up the trunk, out of the chest, and to the side (+x when upright). */
  up: Vec;
  front: Vec;
  right: Vec;
  lowUp: Vec;
  lowFront: Vec;
  head: Vec;
  neck: Vec;
};

type Point = Vec | ((torso: Torso, side: Side) => Vec);
export type Foot = { at: Vec; pitch?: number; yaw?: number };

export type Pose = {
  pelvis: Vec;
  /** Degrees from upright; positive leans forward, -90 lies on the back, 90 face down. */
  lean?: number;
  /** Extra forward bend of the upper trunk (crunches). */
  curl?: number;
  /** Extra forward bend of the head. */
  nod?: number;
  /** Whole-body roll about the facing axis (side plank) and trunk rotation (twists). */
  roll?: number;
  twist?: number;
  /** Shoulder lift, metres. */
  shrug?: number;
  /** Right-side values; mirrored for the other side unless a function handles both. */
  hand: Point;
  handL?: Point;
  elbow?: Point;
  elbowL?: Point;
  foot: Foot;
  footL?: Foot;
  knee?: Vec;
  kneeL?: Vec;
};

export type Limb = { root: Vec; joint: Vec; end: Vec; /** Unit vector from the limb line to the joint. */ bend: Vec; stretch: number };
export type Skeleton = {
  torso: Torso;
  arm: Record<'R' | 'L', Limb>;
  leg: Record<'R' | 'L', Limb & { heel: Vec; toe: Vec }>;
};

const rotZ = (v: Vec, deg: number): Vec => {
  const c = cosD(deg);
  const s = sinD(deg);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
};
const rotAxis = (v: Vec, axis: Vec, deg: number): Vec => {
  const c = cosD(deg);
  return add(add(mul(v, c), mul(cross(axis, v), sinD(deg))), mul(axis, dot(axis, v) * (1 - c)));
};

export function solveTorso(pose: Pose): Torso {
  const lean = pose.lean ?? 0;
  const roll = pose.roll ?? 0;
  const basis = (deg: number): { up: Vec; front: Vec } => ({
    up: rotZ([0, cosD(deg), sinD(deg)], roll),
    front: rotZ([0, -sinD(deg), cosD(deg)], roll),
  });
  const low = basis(lean);
  const high = basis(lean + (pose.curl ?? 0));
  const twist = pose.twist ?? 0;
  const right = rotAxis(rotZ([1, 0, 0], roll), high.up, twist);
  const front = rotAxis(high.front, high.up, twist);
  const mid = along(pose.pelvis, low.up, BONE.spineLow);
  const chest = along(mid, high.up, BONE.spineHigh);
  const headUp = basis(lean + (pose.curl ?? 0) + (pose.nod ?? 0)).up;
  const neck = along(chest, high.up, 0.045);
  return {
    pelvis: pose.pelvis, mid, chest, up: high.up, front, right,
    lowUp: low.up, lowFront: low.front, neck, head: along(neck, headUp, 0.14),
  };
}

/** Two-bone IK. `pole` is the side the joint bends towards. */
export function solveLimb(root: Vec, target: Vec, a: number, b: number, pole: Vec): Limb {
  const reach = sub(target, root);
  const raw = len(reach);
  const d = Math.min(Math.max(raw, Math.abs(a - b) + 1e-4), a + b - 1e-4);
  const dir = norm(reach);
  let bend = sub(pole, mul(dir, dot(pole, dir)));
  if (len(bend) < 1e-6) bend = sub([0, 0, 1], mul(dir, dir[2]));
  const n = norm(bend);
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  return { root, joint: add(along(root, dir, x), mul(n, h)), end: along(root, dir, d), bend: n, stretch: raw / (a + b) };
}

const flip = (v: Vec): Vec => [-v[0], v[1], v[2]];

export function shoulderOf(torso: Torso, side: Side, shrug = 0): Vec {
  return add(along(torso.chest, torso.right, side * BONE.shoulderHalf), mul(torso.up, shrug - 0.015));
}

export function solveSkeleton(pose: Pose): Skeleton {
  const torso = solveTorso(pose);
  const point = (p: Point, side: Side, mirrored: boolean): Vec =>
    typeof p === 'function' ? p(torso, side) : side === -1 && mirrored ? flip(p) : p;
  const arm = (side: Side): Limb => {
    const own = side === -1 && pose.handL !== undefined;
    const ownPole = side === -1 && pose.elbowL !== undefined;
    return solveLimb(
      shoulderOf(torso, side, pose.shrug),
      point(own ? pose.handL! : pose.hand, side, !own),
      BONE.upperArm, BONE.forearm,
      point(ownPole ? pose.elbowL! : pose.elbow ?? [0.35, -0.4, -1], side, !ownPole),
    );
  };
  const hipRight = rotZ([1, 0, 0], pose.roll ?? 0);
  const leg = (side: Side): Skeleton['leg']['R'] => {
    const own = side === -1 && pose.footL !== undefined;
    const foot = own ? pose.footL! : pose.foot;
    const at = side === -1 && !own ? flip(foot.at) : foot.at;
    const pole = side === -1 ? pose.kneeL ?? flip(pose.knee ?? [0.15, 0, 1]) : pose.knee ?? [0.15, 0, 1];
    const limb = solveLimb(along(pose.pelvis, hipRight, side * BONE.hipHalf), at, BONE.thigh, BONE.shank, pole);
    const yaw = (foot.yaw ?? 8) * side;
    const pitch = foot.pitch ?? 0;
    const fwd: Vec = [sinD(yaw) * cosD(pitch), -sinD(pitch), cosD(yaw) * cosD(pitch)];
    const down: Vec = [-sinD(yaw) * sinD(pitch), -cosD(pitch), -cosD(yaw) * sinD(pitch)];
    const sole = along(limb.end, down, 0.045);
    // Toes bend on the floor instead of going through it.
    const onFloor = (v: Vec): Vec => [v[0], Math.max(0.025, v[1]), v[2]];
    return { ...limb, heel: onFloor(along(sole, fwd, -0.045)), toe: onFloor(along(sole, fwd, 0.16)) };
  };
  return { torso, arm: { R: arm(1), L: arm(-1) }, leg: { R: leg(1), L: leg(-1) } };
}

/** Straight-ish arm reaching from the shoulder in a direction. */
export const fromShoulder = (torso: Torso, side: Side, v: Vec, shrug = 0): Vec =>
  add(shoulderOf(torso, side, shrug), [v[0] * side, v[1], v[2]]);
