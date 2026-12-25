/**
 * How each exercise moves. t runs 0 (start) to 1 (end of the working stroke).
 * Every entry is specific to its exercise and its equipment. An exercise without an
 * entry has no animation; it never borrows another exercise's picture.
 */
import {
  add, along, BONE, cosD, fromShoulder, mix, mixV, mul, norm, shoulderOf, sinD, sub,
  type Pose, type Side, type Skeleton, type Torso, type Vec,
} from './rig';
import type { Camera, Prop } from './draw';

export type Motion = {
  camera: Camera;
  pose: (t: number) => Pose;
  props?: (sk: Skeleton, t: number) => Prop[];
  /** 'reps' goes there and back, 'cycle' runs round, 'hold' only breathes. */
  play?: 'reps' | 'cycle' | 'hold';
  /** Length of one round for 'cycle', milliseconds. */
  cycleMs?: number;
  /** True when the first stroke lowers the load (squat, bench): it runs slower. */
  lowersFirst?: boolean;
  /** More steps for a long sequence. */
  steps?: number;
};

const SIDE: Camera = { yaw: 62, pitch: 9 };
const QUARTER: Camera = { yaw: 38, pitch: 8 };
const FRONT: Camera = { yaw: 18, pitch: 6 };
const BACK: Camera = { yaw: 152, pitch: 8 };
const BENCH: Camera = { yaw: 58, pitch: 17 };
/** Slightly behind the lifter: back, hamstrings and triceps face the viewer. */
const REAR: Camera = { yaw: 116, pitch: 10 };
const LOW: Camera = { yaw: 66, pitch: 13 };

const GROUND = 0.085;
const STAND: Pose['foot'] = { at: [0.12, GROUND, 0] };
const STAND_Y = 0.915;

// ---- equipment ------------------------------------------------------------
const X: Vec = [1, 0, 0];
const mid = (a: Vec, b: Vec): Vec => mixV(a, b, 0.5);
const hands = (sk: Skeleton): Vec => mid(sk.arm.R.end, sk.arm.L.end);
const flip = (v: Vec): Vec => [-v[0], v[1], v[2]];

function barbell(at: Vec, plate = 0.2, half = 0.72): Prop[] {
  return [
    { kind: 'rod', a: add(at, [-half, 0, 0]), b: add(at, [half, 0, 0]), r: 0.013 },
    { kind: 'disc', at: add(at, [half - 0.12, 0, 0]), axis: X, r: plate, half: 0.026 },
    { kind: 'disc', at: add(at, [0.12 - half, 0, 0]), axis: X, r: plate, half: 0.026 },
  ];
}
function dumbbell(at: Vec, axis: Vec = X, r = 0.058): Prop[] {
  const a = norm(axis);
  return [
    { kind: 'rod', a: along(at, a, -0.08), b: along(at, a, 0.08), r: 0.014, bias: 0.03 },
    { kind: 'disc', at: along(at, a, 0.095), axis: a, r, half: 0.032, bias: 0.06 },
    { kind: 'disc', at: along(at, a, -0.095), axis: a, r, half: 0.032, bias: 0.04 },
  ];
}
const pairOf = (sk: Skeleton, axis: Vec = X, r?: number): Prop[] => [...dumbbell(sk.arm.R.end, axis, r), ...dumbbell(sk.arm.L.end, flip(axis), r)];
const pad = (a: Vec, b: Vec, width = 0.28, thick = 0.07, bias = -0.12): Prop => ({ kind: 'pad', a, b, width, thick, bias });
const post = (a: Vec, b: Vec, r = 0.018, bias = -0.15): Prop => ({ kind: 'rod', a, b, r, bias });
const line = (a: Vec, b: Vec, bias = 0): Prop => ({ kind: 'line', a, b, bias });

function flatBench(top = 0.42, from = -0.82, to = 0.12): Prop[] {
  return [
    pad([0, top - 0.035, from], [0, top - 0.035, to]),
    post([0, 0.02, from + 0.14], [0, top - 0.07, from + 0.14], 0.022, -0.3), post([0, 0.02, to - 0.12], [0, top - 0.07, to - 0.12], 0.022, -0.3),
    post([-0.18, 0.02, from + 0.14], [0.18, 0.02, from + 0.14], 0.02, -0.3), post([-0.18, 0.02, to - 0.12], [0.18, 0.02, to - 0.12], 0.02, -0.3),
  ];
}
/** Pad behind the trunk, following it, plus a seat. */
function seatAndBack(sk: Skeleton, backLength = 0.72, seat = true): Prop[] {
  const t = sk.torso;
  const o = along(t.pelvis, t.lowFront, -0.145);
  const seatY = t.pelvis[1] - 0.13;
  return [
    pad(along(o, t.lowUp, -0.05), along(o, t.lowUp, backLength), 0.28, 0.06, -0.16),
    ...(seat ? [pad([0, seatY, t.pelvis[2] - 0.1], [0, seatY, t.pelvis[2] + 0.3], 0.3, 0.07, -0.16), post([0, 0.02, t.pelvis[2] + 0.02], [0, seatY - 0.03, t.pelvis[2] + 0.02], 0.026, -0.3), post([-0.2, 0.02, t.pelvis[2] + 0.02], [0.2, 0.02, t.pelvis[2] + 0.02], 0.02, -0.3)] : []),
  ];
}
/** Column with a pulley; the cable runs to `to`. */
function cable(pulley: Vec, to: Vec, column = true, bias = 0): Prop[] {
  const away: Vec = [pulley[0], 0, pulley[2]];
  return [
    line(pulley, to, bias), { kind: 'ball', at: pulley, r: 0.035, tone: 'metal' },
    ...(column ? [post([away[0], 0.02, away[2]], [away[0], Math.max(0.8, pulley[1] + 0.08), away[2]], 0.026, -0.05)] : []),
  ];
}
const straightBar = (at: Vec, half = 0.26, bias = 0): Prop => ({ kind: 'rod', a: add(at, [-half, 0, 0]), b: add(at, [half, 0, 0]), r: 0.014, bias });

// ---- poses ----------------------------------------------------------------
const hang = (z = 0, x = 0.03) => (torso: Torso, s: Side): Vec => fromShoulder(torso, s, [x, -0.572, z]);
/** Bar hanging from straight arms at depth z; never lower than the plates allow. */
const barHang = (x: number, z: number, floor = 0.225) => (torso: Torso, s: Side): Vec => {
  const o = shoulderOf(torso, s);
  const drop = Math.sqrt(Math.max(0.01, 0.583 ** 2 - (x * s - o[0]) ** 2 - (z - o[2]) ** 2));
  return [x * s, Math.max(floor, o[1] - drop), z];
};
/** Upper arm fixed to the trunk; the forearm swings from hanging (0) to folded (150). */
const curlHand = (fold: number, x = 0.02, forward = 0.03) => (torso: Torso, s: Side): Vec =>
  add(fromShoulder(torso, s, [x, -Math.sqrt(BONE.upperArm ** 2 - forward ** 2 - x ** 2), forward]), [0, -BONE.forearm * cosD(fold), BONE.forearm * sinD(fold)]);
const standing = (over: Partial<Pose> & Pick<Pose, 'hand'>): Pose => ({ pelvis: [0, STAND_Y, 0], lean: 2, foot: STAND, ...over });
const seated = (over: Partial<Pose> & Pick<Pose, 'hand'>, y = 0.55): Pose => ({
  pelvis: [0, y, 0], lean: -4, foot: { at: [0.17, GROUND, 0.4], yaw: 14 }, knee: [0.25, 1, 0.4], ...over,
});
const lying = (over: Partial<Pose> & Pick<Pose, 'hand'>, y = 0.525): Pose => ({
  pelvis: [0, y, 0], lean: -90, nod: 4, foot: { at: [0.25, GROUND, 0.36], yaw: 16 }, knee: [0.3, 1, 0.5], ...over,
});
/** Prone support: straight line from the feet, hands on the floor. */
const pushUp = (angle: number, x = 0.27, over: Partial<Pose> = {}, line = 1.33): Pose => {
  const foot: Vec = [0.07, 0.15, -0.86];
  const dir: Vec = [0, sinD(angle), cosD(angle)];
  return {
    pelvis: along([0, foot[1], foot[2]], dir, line - 0.5), lean: 90 - angle, nod: -14,
    foot: { at: foot, pitch: 62, yaw: 0 }, knee: [0.05, -1, 0.2],
    hand: [x, 0.05, 0.4], elbow: [0.7, 0.25, -1], ...over,
  };
};

const squat = (t: number, depth = 0.47, lean = 36, back = 0.27): Pose => ({
  pelvis: [0, mix(STAND_Y, depth, t), mix(0, -back, t)], lean: mix(4, lean, t), nod: mix(0, -lean * 0.6, t),
  foot: { at: [0.18, GROUND, 0.02], yaw: 22 }, knee: [0.45, 0, 1], hand: [0, 0, 0],
});
const barOnBack = (torso: Torso): Vec => add(along(torso.chest, torso.up, 0.035), mul(torso.front, -0.095));
const gripOnBack = (x: number) => (torso: Torso, s: Side): Vec => add(barOnBack(torso), [x * s, 0, 0]);
const hinge = (t: number, lean: number, y: number, back: number): Pose => ({
  pelvis: [0, mix(STAND_Y, y, t), mix(0, -back, t)], lean: mix(2, lean, t), nod: mix(0, -lean * 0.35, t), foot: STAND, hand: [0, 0, 0],
});
const lunge = (t: number, z: number): Pose => ({
  pelvis: [0, mix(0.82, 0.5, t), z], lean: 6, hand: hang(0, 0.05),
  foot: { at: [0.1, mix(0.13, 0.16, t), z - 0.44], pitch: mix(38, 58, t), yaw: 0 }, knee: [0.05, -0.6, 0.8],
  footL: { at: [-0.1, GROUND, z + 0.4], yaw: 4 }, kneeL: [-0.1, 0.4, 1],
});
const row = (t: number, lean: number, y: number, back: number, low: Vec, high: Vec, pole: Vec = [0.5, 0.6, -1]): Pose => ({
  pelvis: [0, y, -back], lean, nod: -lean * 0.35, foot: { at: [0.14, GROUND, 0] }, hand: mixV(low, high, t), elbow: pole,
});
const hangFromBar = (t: number, x: number, low = 1.12, high = 1.47, over: Partial<Pose> = {}): Pose => {
  const y = mix(low, high, t);
  return {
    pelvis: [0, y, mix(-0.02, -0.1, t)], lean: mix(-3, -12, t), nod: mix(-8, -14, t), hand: [x, BAR_Y, 0.02], elbow: [1, -0.7, mix(-0.2, 0.15, t)],
    foot: { at: [0.07, y - 0.74, -0.32], pitch: 65, yaw: 0 }, knee: [0.05, 0, 1], ...over,
  };
};
const BAR_Y = 2.12;
const pullUpBar = (): Prop[] => [
  { kind: 'rod', a: [-0.75, BAR_Y, 0.02], b: [0.75, BAR_Y, 0.02], r: 0.017 },
  post([-0.75, 0.02, 0.02], [-0.75, BAR_Y, 0.02], 0.022, -0.1), post([0.75, 0.02, 0.02], [0.75, BAR_Y, 0.02], 0.022, -0.1),
];
const pulldown = (t: number, x: number, over: Partial<Pose> = {}): Pose => seated({
  lean: mix(0, -16, t), nod: mix(-6, -4, t), hand: [x, mix(1.56, 1.13, t), mix(0.12, 0.17, t)], elbow: [0.9, -1, mix(-0.1, -0.25, t)],
  foot: { at: [0.16, GROUND, 0.42] }, ...over,
});
const pulldownRig = (sk: Skeleton, half: number): Prop[] => {
  const h = hands(sk);
  return [
    { kind: 'rod', a: [-half, h[1] - 0.05, h[2]], b: [-half + 0.14, h[1], h[2]], r: 0.014 }, { kind: 'rod', a: [half, h[1] - 0.05, h[2]], b: [half - 0.14, h[1], h[2]], r: 0.014 },
    straightBar(h, half - 0.14), line(h, [0, 2.1, 0.16]), { kind: 'ball', at: [0, 2.12, 0.16], r: 0.04, tone: 'metal' },
    post([0, 2.12, 0.16], [0, 2.12, 0.72], 0.026), post([0, 0.02, 0.72], [0, 2.12, 0.72], 0.03),
    pad([0, 0.42, -0.14], [0, 0.42, 0.2], 0.32, 0.07, -0.16), post([0, 0.02, 0.03], [0, 0.38, 0.03], 0.026, -0.3),
    { kind: 'rod', a: [-0.24, 0.7, 0.3], b: [0.24, 0.7, 0.3], r: 0.05, tone: 'pad' },
  ];
};
const pushdown = (t: number, over: Partial<Pose> = {}): Pose => standing({ lean: 9, nod: 4, hand: curlHand(mix(100, 8, t), 0, 0.06), elbow: [0.1, -0.2, -1], ...over });
const dip = (t: number): Pose => {
  const y = mix(1.05, 0.76, t);
  const lean = mix(6, 24, t);
  return {
    pelvis: [0, y, -0.02 - 0.12 * t], lean, nod: -8, hand: [0.27, 1.0, 0.03], elbow: [0.3, 0.2, -1],
    foot: { at: [0.07, y - 0.56, -0.5], pitch: 80, yaw: 0 }, knee: [0.05, -0.2, 1],
  };
};
const dipBars = (): Prop[] => ([1, -1] as const).flatMap((s) => [
  { kind: 'rod', a: [0.27 * s, 1.0, -0.34], b: [0.27 * s, 1.0, 0.34], r: 0.018 } as Prop,
  post([0.27 * s, 0.02, -0.3], [0.27 * s, 1.0, -0.3], 0.02, -0.05), post([0.27 * s, 0.02, 0.3], [0.27 * s, 1.0, 0.3], 0.02, -0.05),
]);
const pressStart = (torso: Torso): Vec => add(shoulderOf(torso, 1), [0, 0.03, 0.13]);
const standingPress = (t: number, x = 0.27): Pose => standing({
  lean: mix(-4, 1, t), nod: mix(-6, 2, t), hand: (torso, s) => [x * s, mix(pressStart(torso)[1], 1.955, t), mix(0.12, 0.01, t)], elbow: [0.5, -1, mix(0.6, 0.1, t)],
});
const seatedPress = (t: number): Pose => seated({
  lean: -6, hand: (torso, s) => fromShoulder(torso, s, [mix(0.2, 0.07, t), mix(0.1, 0.57, t), 0.03]), elbow: [1, -0.8, 0.15],
});
const benchHands = (t: number, x: number, top = 1.075, low = 0.68): Vec => [x, mix(top, low, t), mix(-0.46, -0.36, t)];
const inclined = (lean: number, over: Partial<Pose> & Pick<Pose, 'hand'>): Pose => ({
  pelvis: [0, 0.53, 0], lean, nod: 6, foot: { at: [0.24, GROUND, 0.4], yaw: 14 }, knee: [0.3, 1, 0.5], ...over,
});
/** Hands `d` metres from the shoulders along the press line of a leaning bench. */
const pressLine = (t: number, x: number, d0: number, d1: number, drop: number) => (torso: Torso, s: Side): Vec => {
  const o = add(along(torso.chest, torso.front, mix(d0, d1, t)), mul(torso.up, -drop * t));
  return [x * s, o[1], o[2]];
};
const uprightKneel = (over: Partial<Pose> & Pick<Pose, 'hand'>, y = 0.5): Pose => ({
  pelvis: [0, y, 0], lean: 0, foot: { at: [0.1, 0.07, -0.42], pitch: 172, yaw: 0 }, knee: [0.05, -0.7, 0.9], ...over,
});
const carry = (t: number, over: Partial<Pose> = {}): Pose => {
  const step = (p: number): Pose['foot'] => {
    const u = ((p % 1) + 1) % 1;
    const swing = u > 0.5;
    const z = swing ? mix(-0.24, 0.24, (u - 0.5) * 2) : mix(0.24, -0.24, u * 2);
    const lift = swing ? Math.sin((u - 0.5) * 2 * Math.PI) * 0.09 : 0;
    return { at: [0.09, GROUND + lift + (z < -0.12 ? 0.04 : 0), z], pitch: z < -0.1 ? 28 : z > 0.15 ? -14 : 0, yaw: 4 };
  };
  const l = step(t + 0.5);
  return { pelvis: [0, 0.875 + Math.abs(Math.sin(t * 2 * Math.PI)) * 0.02, 0], lean: 3, hand: hang(0, 0.06), foot: step(t), footL: { ...l, at: flip(l.at) }, ...over };
};

export const MOTIONS: Record<string, Motion> = {
  // ---- horizontal press
  barbell_bench_press: { camera: BENCH, lowersFirst: true, pose: (t) => lying({ hand: benchHands(t, 0.36), elbow: [1, -0.7, 0.35] }), props: (sk) => [...flatBench(), ...barbell(hands(sk), 0.18, 0.98)] },
  close_grip_bench_press: { camera: BENCH, lowersFirst: true, pose: (t) => lying({ hand: benchHands(t, 0.19, 1.1, 0.69), elbow: [0.3, -0.7, 0.8] }), props: (sk) => [...flatBench(), ...barbell(hands(sk), 0.18, 0.98)] },
  dumbbell_bench_press: { camera: BENCH, lowersFirst: true, pose: (t) => lying({ hand: [mix(0.2, 0.42, t), mix(1.1, 0.7, t), mix(-0.47, -0.4, t)], elbow: [1, -0.8, 0.3] }), props: (sk) => [...flatBench(), ...pairOf(sk)] },
  incline_bench_press: { camera: BENCH, lowersFirst: true, pose: (t) => inclined(-48, { hand: pressLine(t, 0.35, 0.555, 0.17, 0.07), elbow: [1, -0.8, 0.1] }), props: (sk) => [...seatAndBack(sk), ...barbell(hands(sk), 0.18, 0.98)] },
  decline_bench_press: {
    camera: BENCH, lowersFirst: true,
    pose: (t) => ({ pelvis: [0, 0.66, 0], lean: -108, nod: 6, foot: { at: [0.13, 0.42, 0.42], pitch: 20 }, knee: [0.1, 1, 0.3], hand: pressLine(t, 0.35, 0.555, 0.17, 0.12), elbow: [1, -0.7, 0.4] }),
    props: (sk) => [...seatAndBack(sk, 0.78, false), post([0, 0.02, -0.55], [0, 0.42, -0.55], 0.024, -0.3), post([0, 0.02, 0.1], [0, 0.5, 0.1], 0.024, -0.3), { kind: 'rod', a: [-0.24, 0.52, 0.4], b: [0.24, 0.52, 0.4], r: 0.045, tone: 'pad', bias: 0.05 }, ...barbell(hands(sk), 0.18, 0.98)],
  },
  dumbbell_flyes: {
    camera: { yaw: 40, pitch: 22 }, lowersFirst: true,
    pose: (t) => lying({ hand: (T, s) => fromShoulder(T, s, [0.56 * sinD(mix(-6, 80, t)), 0.56 * cosD(mix(-6, 80, t)), 0.04]), elbow: [1, -0.8, 0] }),
    props: (sk) => [...flatBench(), ...pairOf(sk, [0, 0, 1])],
  },
  push_ups: { camera: LOW, lowersFirst: true, pose: (t) => pushUp(mix(19.5, 4.5, t)) },
  diamond_push_ups: { camera: LOW, lowersFirst: true, pose: (t) => pushUp(mix(19.5, 5.5, t), 0.06, { hand: [0.055, 0.05, 0.36], elbow: [0.45, 0.3, -1] }) },
  chest_press_machine: {
    camera: SIDE, pose: (t) => seated({ lean: -8, hand: [0.27, mix(0.97, 1.0, t), mix(0.12, 0.5, t)], elbow: [1, -0.25, -0.5] }),
    props: (sk) => [...seatAndBack(sk), ...(['R', 'L'] as const).flatMap((k): Prop[] => { const h = sk.arm[k].end; return [{ kind: 'rod', a: add(h, [0, -0.07, 0]), b: add(h, [0, 0.07, 0]), r: 0.017, bias: 0.04 }, post(add(h, [Math.sign(h[0]) * 0.02, 0.07, 0]), [h[0] * 1.35, 1.62, -0.28], 0.018, 0)]; }), post([-0.38, 1.62, -0.28], [0.38, 1.62, -0.28], 0.022), post([0, 0.02, -0.28], [0, 1.62, -0.28], 0.03)],
  },
  cable_chest_flyes: {
    camera: { yaw: 24, pitch: 8 },
    pose: (t) => standing({ lean: 12, hand: (T, s) => fromShoulder(T, s, [0.56 * sinD(mix(78, -14, t)), mix(-0.02, -0.16, t), 0.54 * cosD(mix(78, -14, t))]), elbow: [1, 0.1, -0.7], foot: { at: [0.1, GROUND, -0.22], pitch: 18 }, footL: { at: [-0.1, GROUND, 0.2] } }),
    props: (sk) => [...cable([0.92, 1.62, -0.3], sk.arm.R.end), ...cable([-0.92, 1.62, -0.3], sk.arm.L.end)],
  },
  // ---- vertical press
  overhead_press: { camera: QUARTER, pose: (t) => standingPress(t), props: (sk) => barbell(hands(sk)) },
  bradford_press: { camera: QUARTER, play: 'cycle', cycleMs: 3600, pose: (t) => standing({ hand: [0.33, 1.52 + 0.14 * Math.sin(Math.PI * ((t * 2) % 1)), t < 0.5 ? mix(0.14, -0.13, t * 2) : mix(-0.13, 0.14, t * 2 - 1)], elbow: [1, -1, 0] }), props: (sk) => barbell(hands(sk)) },
  dumbbell_shoulder_press: { camera: FRONT, pose: seatedPress, props: (sk) => [...seatAndBack(sk), ...pairOf(sk)] },
  arnold_press: {
    camera: QUARTER,
    pose: (t) => seated({ lean: -6, hand: (T, s) => fromShoulder(T, s, [mix(-0.06, 0.07, t) + 0.12 * Math.sin(Math.PI * t), mix(0.02, 0.57, t), mix(0.24, 0.03, t)]), elbow: [mix(0.1, 1, t), -1, mix(0.8, 0.1, t)] }),
    props: (sk) => [...seatAndBack(sk), ...pairOf(sk)],
  },
  pike_push_ups: { camera: LOW, lowersFirst: true, pose: (t) => ({ pelvis: [0, 0.91, -0.3 + 0.05 * t], lean: mix(140, 147, t), nod: 6, foot: { at: [0.09, 0.13, -0.52], pitch: 48 }, hand: [0.24, 0.05, 0.16], elbow: [0.8, 0.2, -0.8] }) },
  handstand_push_ups: {
    camera: { yaw: 60, pitch: 8 }, lowersFirst: true,
    pose: (t) => { const y = mix(1.12, 0.86, t); return { pelvis: [0, y, 0], lean: 180, nod: 8, hand: [0.26, 0.05, 0.03], elbow: [0.7, 0, 1], foot: { at: [0.06, y + 0.84, -0.06], pitch: -120, yaw: 0 }, knee: [0, 0, -1] }; },
    props: () => [{ kind: 'pad', a: [0, 0, -0.28], b: [0, 2.05, -0.28], width: 0.9, thick: 0.03, bias: -0.5 }],
  },
  front_raises: { camera: { yaw: 50, pitch: 8 }, pose: (t) => standing({ hand: (T, s) => fromShoulder(T, s, [0, -0.57 * cosD(mix(8, 92, t)), 0.57 * sinD(mix(8, 92, t))]), elbow: [1, 0, -0.4] }), props: (sk) => pairOf(sk) },
  landmine_press: {
    camera: SIDE, pose: (t) => standing({ lean: 8, foot: { at: [0.14, GROUND, -0.16] }, hand: [0.02, mix(1.28, 1.72, t), mix(0.24, 0.5, t)], elbow: [0.8, -1, 0] }),
    props: (sk) => { const h = hands(sk); const dir = norm(sub(h, [0, 0.04, 1.75])); return [{ kind: 'rod', a: [0, 0.04, 1.75], b: along(h, dir, 0.1), r: 0.015 }, { kind: 'disc', at: along(h, dir, -0.2), axis: dir, r: 0.17, half: 0.025 }]; },
  },
  // ---- shoulders
  lateral_raises: { camera: FRONT, pose: (t) => standing({ lean: 5, hand: (T, s) => fromShoulder(T, s, [0.565 * sinD(mix(8, 88, t)), -0.565 * cosD(mix(8, 88, t)), 0.09]), elbow: [0.2, 0.6, -1] }), props: (sk) => pairOf(sk, [0, 0, 1]) },
  rear_delt_flyes: {
    camera: { yaw: 22, pitch: 10 },
    pose: (t) => ({ ...hinge(1, 72, 0.84, 0.3), nod: -28, hand: (T, s) => fromShoulder(T, s, [0.55 * sinD(mix(4, 82, t)), -0.55 * cosD(mix(4, 82, t)), 0.03]), elbow: [0.4, 1, -0.3] }),
    props: (sk) => pairOf(sk, [0, 0, 1]),
  },
  face_pulls: {
    camera: { yaw: 130, pitch: 8 },
    pose: (t) => standing({ lean: -5, foot: { at: [0.14, GROUND, 0] }, hand: [mix(0.06, 0.25, t), mix(1.5, 1.58, t), mix(0.5, 0.12, t)], elbow: [1, mix(-0.4, 0.05, t), -0.6] }),
    props: (sk) => { const k: Vec = [0, 1.62, Math.max(0.3, hands(sk)[2] + 0.12)]; return [line(sk.arm.R.end, k), line(sk.arm.L.end, k), ...cable([0, 1.72, 0.95], k)]; },
  },
  shrugs: { camera: { yaw: 140, pitch: 8 }, pose: (t) => standing({ shrug: 0.065 * t, hand: (T, s) => fromShoulder(T, s, [0.06, -0.572, 0.09], 0.065 * t) }), props: (sk) => barbell(hands(sk)) },
  upright_row: { camera: FRONT, pose: (t) => standing({ shrug: 0.03 * t, hand: [0.14, mix(0.84, 1.3, t), mix(0.11, 0.13, t)], elbow: [1, mix(-0.4, 0.8, t), 0.1] }), props: (sk) => barbell(hands(sk), 0.17) },
  // ---- rows
  barbell_row: { camera: REAR, pose: (t) => ({ ...row(t, 58, 0.8, 0.27, [0, 0, 0], [0, 0, 0]), hand: (T, s) => mixV(barHang(0.25, 0.13)(T, s), [0.25 * s, 0.78, -0.02], t) }), props: (sk) => barbell(hands(sk)) },
  pendlay_row: { camera: REAR, pose: (t) => row(t, 80, 0.7, 0.36, [0.28, 0.225, 0.12], [0.28, 0.62, 0.02], [0.8, 0.6, -0.8]), props: (sk) => barbell(hands(sk)) },
  t_bar_row: {
    camera: REAR, pose: (t) => row(t, 55, 0.78, 0.28, [0.05, 0.5, 0.15], [0.05, 0.75, 0.05], [0.4, 0.5, -1]),
    props: (sk) => { const h = hands(sk); const o: Vec = [0, 0.05, -1.25]; const dir = norm(sub(add(h, [0, -0.05, 0]), o)); const end = along(o, dir, 1.72); return [{ kind: 'rod', a: o, b: end, r: 0.016 }, { kind: 'rod', a: add(h, [-0.09, 0, 0]), b: add(h, [0.09, 0, 0]), r: 0.014 }, { kind: 'disc', at: along(end, dir, -0.1), axis: dir, r: 0.17, half: 0.05, bias: 0.05 }]; },
  },
  chest_supported_t_bar_row: {
    camera: REAR, pose: (t) => ({ pelvis: [0, 0.72, -0.2], lean: 52, nod: -18, foot: { at: [0.14, 0.12, -0.42], pitch: 15 }, hand: mixV([0.2, 0.5, 0.33], [0.2, 0.82, 0.1], t), elbow: [0.5, 0.6, -1] }),
    props: (sk) => { const h = hands(sk); const T = sk.torso; return [pad(add(along(T.pelvis, T.up, 0.16), mul(T.front, 0.155)), add(along(T.pelvis, T.up, 0.55), mul(T.front, 0.155)), 0.24, 0.06, 0), post([0, 0.02, 0.2], add(along(T.pelvis, T.up, 0.3), mul(T.front, 0.19)), 0.026, -0.1), straightBar(h, 0.24), { kind: 'rod', a: h, b: [0, h[1] - 0.12, h[2] + 0.32], r: 0.016 }, { kind: 'disc', at: [0, h[1] - 0.12, h[2] + 0.32], axis: [0, -0.35, 0.94], r: 0.16, half: 0.05 }]; },
  },
  chest_supported_row: {
    camera: REAR, pose: (t) => ({ pelvis: [0, 0.66, -0.12], lean: 48, nod: -14, foot: { at: [0.16, 0.14, -0.42], pitch: 35 }, knee: [0.2, -0.4, 1], hand: mixV([0.21, 0.43, 0.29], [0.24, 0.8, 0.02], t), elbow: [0.4, 0.6, -1] }),
    props: (sk) => { const T = sk.torso; const o = add(T.pelvis, mul(T.front, 0.15)); return [pad(along(o, T.up, -0.02), along(o, T.up, 0.62), 0.26, 0.06, 0), post([0, 0.02, 0.24], add(along(o, T.up, 0.32), mul(T.front, 0.03)), 0.026, -0.1), post([-0.2, 0.02, 0.24], [0.2, 0.02, 0.24], 0.02, -0.1), ...pairOf(sk, [0.2, 0, 1])]; },
  },
  one_arm_row: {
    camera: { yaw: -112, pitch: 12 },
    pose: (t) => ({ pelvis: [0, 0.78, -0.3], lean: 72, nod: -20, twist: mix(-6, 8, t), foot: { at: [0.17, GROUND, -0.22] }, footL: { at: [-0.16, 0.49, -0.62], pitch: 80, yaw: 0 }, kneeL: [0, -0.6, 1], hand: (T, s) => (s === 1 ? add(shoulderOf(T, 1), mixV([0.03, -0.57, 0.04], [0.02, -0.19, -0.26], t)) : [-0.17, 0.47, 0.18]), handL: [-0.17, 0.47, 0.18], elbow: [0.3, 0.6, -1], elbowL: [-0.3, 0, -1] }),
    props: (sk) => [pad([-0.16, 0.4, -0.75], [-0.16, 0.4, 0.4], 0.28, 0.07, -0.1), post([-0.16, 0.02, -0.6], [-0.16, 0.37, -0.6], 0.022, -0.2), post([-0.16, 0.02, 0.25], [-0.16, 0.37, 0.25], 0.022, -0.2), ...dumbbell(sk.arm.R.end, [0, 0, 1], 0.07)],
  },
  meadows_row: {
    camera: { yaw: -112, pitch: 12 },
    pose: (t) => ({ pelvis: [0, 0.74, -0.24], lean: 66, nod: -18, foot: { at: [0.13, GROUND, -0.42], pitch: 12 }, footL: { at: [-0.13, GROUND, 0.22] }, hand: (T) => add(shoulderOf(T, 1), mixV([0.06, -0.56, 0.02], [0.12, -0.2, -0.24], t)), handL: [-0.17, 0.56, 0.2], elbow: [0.7, 0.6, -0.8], elbowL: [-0.6, 0.2, -1] }),
    props: (sk) => { const h = sk.arm.R.end; const o: Vec = [h[0] + 1.3, 0.04, h[2] + 0.2]; const dir = norm(sub(h, o)); return [{ kind: 'rod', a: o, b: along(h, dir, 0.06), r: 0.015 }, { kind: 'disc', at: along(h, dir, -0.22), axis: dir, r: 0.17, half: 0.03 }]; },
  },
  cable_row: {
    camera: REAR, pose: (t) => ({ pelvis: [0, 0.42, 0], lean: mix(16, -8, t), foot: { at: [0.13, 0.4, 0.76], pitch: -65, yaw: 0 }, knee: [0.15, 1, 0], hand: [0.05, mix(0.78, 0.72, t), mix(0.63, 0.17, t)], elbow: [0.35, -0.5, -1] }),
    props: (sk) => [pad([0, 0.29, -0.28], [0, 0.29, 0.3], 0.3, 0.07, -0.16), post([0, 0.02, 0], [0, 0.26, 0], 0.03, -0.3), { kind: 'pad', a: [0, 0.22, 0.83], b: [0, 0.55, 0.92], width: 0.42, thick: 0.03, bias: -0.05 }, straightBar(hands(sk), 0.07, 0.03), ...cable([0, 0.72, 1.12], hands(sk))],
  },
  inverted_row: {
    camera: LOW,
    pose: (t) => { const a = mix(14, 32, t); const d: Vec = [0, sinD(a), -cosD(a)]; const heel: Vec = [0, 0.09, 0.95]; return { pelvis: along(heel, d, 0.84), lean: -(90 - a), nod: 8, foot: { at: [0.08, 0.09, 0.95], pitch: -80, yaw: 0 }, knee: [0, 1, 0], hand: [0.28, 0.98, -0.24], elbow: [0.6, -1, 0.3] }; },
    props: () => [{ kind: 'rod', a: [-0.7, 0.98, -0.24], b: [0.7, 0.98, -0.24], r: 0.018 }, post([-0.7, 0.02, -0.24], [-0.7, 1.2, -0.24], 0.024), post([0.7, 0.02, -0.24], [0.7, 1.2, -0.24], 0.024)],
  },
  // ---- vertical pull
  pull_ups: { camera: BACK, pose: (t) => hangFromBar(t, 0.33), props: pullUpBar },
  chin_ups: { camera: BACK, pose: (t) => hangFromBar(t, 0.17, 1.12, 1.47, { elbow: [0.2, -0.6, 1] }), props: pullUpBar },
  weighted_pull_ups: { camera: BACK, pose: (t) => hangFromBar(t, 0.33), props: (sk) => { const p = sk.torso.pelvis; const d: Vec = [0, p[1] - 0.42, p[2] + 0.02]; return [...pullUpBar(), line(add(p, [0.1, 0, 0]), d), line(add(p, [-0.1, 0, 0]), d), { kind: 'disc', at: add(d, [0, -0.1, 0]), axis: [0, 0, 1], r: 0.14, half: 0.022 }]; } },
  assisted_pull_ups: { camera: BACK, pose: (t) => hangFromBar(t, 0.33, 1.12, 1.47, { foot: { at: [0.05, mix(1.12, 1.47, t) - 0.79, -0.08], pitch: 30, yaw: 0 } }), props: (sk) => { const f = mid(sk.leg.R.toe, sk.leg.L.toe); return [...pullUpBar(), { kind: 'rod', a: [0.02, BAR_Y, 0.02], b: add(f, [0.05, -0.02, 0]), r: 0.009, tone: 'primary' }, { kind: 'rod', a: [-0.02, BAR_Y, 0.02], b: add(f, [-0.05, -0.02, 0]), r: 0.009, tone: 'primary' }]; } },
  archer_pull_ups: { camera: BACK, pose: (t) => ({ ...hangFromBar(t, 0.46, 1.17, 1.44), pelvis: [0.19 * t, mix(1.17, 1.47, t), -0.06], roll: -4 * t, handL: [-0.46, BAR_Y, 0.02] }), props: pullUpBar },
  lat_pulldown: { camera: BACK, pose: (t) => pulldown(t, 0.38), props: (sk) => pulldownRig(sk, 0.56) },
  cable_pulldown_wide: { camera: BACK, pose: (t) => pulldown(t, 0.5, { hand: [0.5, mix(1.5, 1.14, t), mix(0.12, 0.17, t)] }), props: (sk) => pulldownRig(sk, 0.68) },
  close_grip_pulldown: { camera: { yaw: 130, pitch: 8 }, pose: (t) => pulldown(t, 0.07, { elbow: [0.4, -1, 0.5] }), props: (sk) => pulldownRig(sk, 0.24) },
  neutral_grip_pulldown: { camera: { yaw: 130, pitch: 8 }, pose: (t) => pulldown(t, 0.2, { elbow: [0.4, -1, 0.4] }), props: (sk) => [...pulldownRig(sk, 0.36), ...(['R', 'L'] as const).map((k): Prop => ({ kind: 'rod', a: add(sk.arm[k].end, [0, 0, -0.06]), b: add(sk.arm[k].end, [0, 0, 0.06]), r: 0.014, bias: 0.04 }))] },
  straight_arm_pulldown: {
    camera: REAR, pose: (t) => standing({ lean: 18, hand: (T, s) => fromShoulder(T, s, [0, 0.565 * sinD(mix(38, -78, t)), 0.565 * cosD(mix(38, -78, t))]), elbow: [1, 0.3, -0.4] }),
    props: (sk) => [straightBar(hands(sk), 0.27), ...cable([0, 2.0, 0.95], hands(sk))],
  },
  // ---- squat pattern
  squat: { camera: { yaw: 48, pitch: 9 }, lowersFirst: true, pose: (t) => ({ ...squat(t), hand: gripOnBack(0.33), elbow: [0.5, -1, -0.5] }), props: (sk) => barbell(barOnBack(sk.torso)) },
  front_squat: { camera: { yaw: 48, pitch: 9 }, lowersFirst: true, pose: (t) => ({ ...squat(t, 0.45, 20, 0.2), hand: (T, s) => add(frontRack(T), [0.2 * s, 0, 0]), elbow: [0.2, -0.1, 1] }), props: (sk) => barbell(frontRack(sk.torso)) },
  overhead_squat: { camera: { yaw: 42, pitch: 8 }, lowersFirst: true, pose: (t) => ({ ...squat(t, 0.46, 24, 0.22), hand: (T, s) => [0.42 * s, T.chest[1] + 0.52, T.chest[2] - 0.03], elbow: [1, -0.4, -0.6] }), props: (sk) => barbell(hands(sk)) },
  zercher_squat: { camera: { yaw: 48, pitch: 9 }, lowersFirst: true, pose: (t) => ({ ...squat(t, 0.46, 24, 0.22), hand: (T, s) => add(T.chest, [0.1 * s, -0.02, 0.3]), elbow: [0.4, -1, 0.1] }), props: (sk) => barbell(add(mid(sk.arm.R.joint, sk.arm.L.joint), [0, 0.03, 0.07])) },
  goblet_squat: { camera: QUARTER, lowersFirst: true, pose: (t) => ({ ...squat(t, 0.45, 20, 0.2), hand: (T, s) => add(T.chest, [0.045 * s, -0.08, 0.21]), elbow: [0.6, -1, 0.2] }), props: (sk) => dumbbell(add(hands(sk), [0, -0.05, 0.02]), [0, 1, 0], 0.075) },
  hack_squat: {
    camera: SIDE, lowersFirst: true,
    pose: (t) => { const d: Vec = [0, cosD(28), -sinD(28)]; return { pelvis: along([0, 0.52, 0.02], d, mix(0.4, 0.02, t)), lean: -28, nod: 14, foot: { at: [0.17, 0.2, 0.36], pitch: -28, yaw: 12 }, knee: [0.3, 0.6, 1], hand: (T, s) => add(T.chest, [0.25 * s, 0.05, 0.1]), elbow: [0.7, -1, 0.3] }; },
    props: (sk) => { const T = sk.torso; const o = along(T.pelvis, T.front, -0.14); const rail: Vec = [0, cosD(28), -sinD(28)]; return [pad(along(o, T.up, -0.08), along(o, T.up, 0.62), 0.34, 0.06), ...([1, -1] as const).flatMap((s): Prop[] => [post(along([0.25 * s, 0.1, 0.12], rail, 0), along([0.25 * s, 0.1, 0.12], rail, 1.75), 0.02, -0.3), pad(add(T.chest, [0.14 * s, 0.075, 0.02]), add(T.chest, [0.14 * s, 0.09, 0.12]), 0.1, 0.05, 0.05), { kind: 'disc', at: along(add(o, [0.36 * s, 0, 0]), T.up, 0.3), axis: X, r: 0.17, half: 0.03, bias: s * 0.05 }]), { kind: 'pad', a: [0, 0.05, 0.24], b: [0, 0.26, 0.58], width: 0.62, thick: 0.03, bias: -0.2 }]; },
  },
  leg_press: {
    camera: SIDE, lowersFirst: true,
    pose: (t) => { const at = along([0, 0.36, 0], [0, 0.72, 0.694], mix(0.8, 0.44, t)); return { pelvis: [0, 0.36, 0], lean: -42, nod: 18, foot: { at: [0.15, at[1], at[2]], pitch: -46, yaw: 8 }, knee: [0.35, 1, -0.6], hand: [0.27, 0.36, 0.1], elbow: [0.6, 0, -1] }; },
    props: (sk) => { const n: Vec = [0, 0.72, 0.694]; const u: Vec = [0, 0.694, -0.72]; const f = along(mid(sk.leg.R.end, sk.leg.L.end), n, 0.065); return [...seatAndBack(sk, 0.75, false), pad([0, 0.23, -0.1], [0, 0.2, 0.22], 0.34, 0.07), { kind: 'pad', a: along(f, u, -0.2), b: along(f, u, 0.24), width: 0.6, thick: 0.035, bias: 0.02 }, ...([1, -1] as const).flatMap((s): Prop[] => [post([0.34 * s, 0.05, 0.25], along([0.34 * s, 0.05, 0.25], n, 1.35), 0.02, -0.2), { kind: 'rod', a: along(f, n, 0.05), b: add(along(f, n, 0.05), [0.44 * s, 0, 0]), r: 0.018 }, { kind: 'disc', at: add(along(f, n, 0.05), [0.42 * s, 0, 0]), axis: X, r: 0.18, half: 0.04 }])]; },
  },
  leg_extensions: {
    camera: SIDE, pose: (t) => seated({ lean: -12, hand: [0.24, 0.55, 0.02], elbow: [0.4, 0, -1], foot: shank(0.55, mix(8, 82, t), 1), knee: [0.05, 1, 0.3] }, 0.62),
    props: (sk) => { const a = mid(sk.leg.R.end, sk.leg.L.end); const k = mid(sk.leg.R.joint, sk.leg.L.joint); const n = sub(a, k); const front: Vec = norm([0, -n[2], n[1]]); const roll = add(along(k, norm(n), 0.36), mul(front, front[1] > 0 || front[2] > 0 ? 0.075 : -0.075)); return [...seatAndBack(sk), { kind: 'rod', a: add(roll, [-0.2, 0, 0]), b: add(roll, [0.2, 0, 0]), r: 0.045, tone: 'pad', bias: 0.05 }, post(add(k, [0.26, -0.05, 0]), add(roll, [0.26, 0, 0]), 0.018, 0), post(add(k, [-0.26, -0.05, 0]), add(roll, [-0.26, 0, 0]), 0.018, 0)]; },
  },
  leg_curls: {
    camera: { yaw: 112, pitch: 13 },
    pose: (t) => { const k: Vec = [0.095, 0.57, -0.43]; const a = mix(6, 112, t); return { pelvis: [0, 0.59, 0], lean: 88, nod: -18, hand: [0.2, 0.42, 0.62], elbow: [0.8, -0.6, 0], foot: { at: add(k, [0, BONE.shank * sinD(a), -BONE.shank * cosD(a)]), pitch: 90 - a * 1.0 + 40, yaw: 0 }, knee: [0, -1, -0.2] }; },
    props: (sk) => { const a = mid(sk.leg.R.end, sk.leg.L.end); const k = mid(sk.leg.R.joint, sk.leg.L.joint); const n = norm(sub(a, k)); const behind: Vec = [0, n[2] * -1, n[1]]; const roll = add(along(k, n, 0.36), mul(behind, 0.08)); return [pad([0, 0.455, -0.42], [0, 0.455, 0.62], 0.32, 0.07, -0.16), post([0, 0.02, -0.25], [0, 0.42, -0.25], 0.026, -0.3), post([0, 0.02, 0.45], [0, 0.42, 0.45], 0.026, -0.3), { kind: 'rod', a: add(roll, [-0.18, 0, 0]), b: add(roll, [0.18, 0, 0]), r: 0.042, tone: 'pad' }, post(add(k, [0.24, -0.04, 0]), add(roll, [0.24, 0, 0]), 0.016, 0), post(add(k, [-0.24, -0.04, 0]), add(roll, [-0.24, 0, 0]), 0.016, 0)]; },
  },
  lunges: { camera: SIDE, lowersFirst: true, pose: (t) => lunge(t, 0), props: (sk) => pairOf(sk, [0, 0, 1]) },
  reverse_lunges: {
    camera: SIDE, lowersFirst: true,
    pose: (t) => ({ ...lunge(t, 0), pelvis: [0, mix(STAND_Y, 0.5, t), mix(0.36, 0, t)], footL: { at: [-0.1, GROUND, 0.4], yaw: 4 }, foot: { at: [0.1, mix(GROUND, 0.16, Math.min(1, t * 1.25)) + 0.06 * Math.sin(Math.PI * Math.min(1, t * 1.25)), mix(0.4, -0.44, Math.min(1, t * 1.25))], pitch: mix(0, 58, Math.min(1, t * 1.25)), yaw: 0 } }),
    props: (sk) => pairOf(sk, [0, 0, 1]),
  },
  bulgarian_split_squat: {
    camera: SIDE, lowersFirst: true,
    pose: (t) => ({ ...lunge(t, 0), pelvis: [0, mix(0.86, 0.55, t), mix(0.1, 0.02, t)], lean: mix(6, 14, t), foot: { at: [0.1, 0.5, -0.56], pitch: 95, yaw: 0 }, knee: [0.05, -1, 0.6], footL: { at: [-0.1, GROUND, 0.3] } }),
    props: (sk) => [pad([0, 0.4, -0.78], [0, 0.4, -0.45], 0.7, 0.08, -0.25), post([0.25, 0.02, -0.62], [0.25, 0.36, -0.62], 0.022, -0.3), post([-0.25, 0.02, -0.62], [-0.25, 0.36, -0.62], 0.022, -0.3), ...pairOf(sk, [0, 0, 1])],
  },
  step_ups: {
    camera: SIDE,
    pose: (t) => { const u = Math.max(0, (t - 0.15) / 0.85); return { pelvis: [0, mix(0.87, 1.31, t), mix(-0.12, 0.34, t)], lean: mix(18, 3, t), hand: hang(0, 0.05), footL: { at: [-0.1, 0.485, 0.34] }, kneeL: [-0.1, 0.3, 1], foot: { at: [0.1, mix(GROUND + 0.02, 0.485, u) + 0.1 * Math.sin(Math.PI * u), mix(-0.2, 0.34, u)], pitch: mix(20, 0, u) } }; },
    props: (sk) => [{ kind: 'pad', a: [0, 0.2, 0.18], b: [0, 0.2, 0.66], width: 0.62, thick: 0.4, bias: -0.5 }, ...pairOf(sk, [0, 0, 1])],
  },
  pistol_squat: { camera: SIDE, lowersFirst: true, pose: (t) => ({ ...squat(t, 0.4, 34, 0.24), foot: { at: [0.05, GROUND, 0] }, footL: { at: [-0.1, mix(0.24, 0.34, t), mix(0.3, 0.58, t)], pitch: -35 }, kneeL: [0, 1, 0.4], hand: (T, s) => fromShoulder(T, s, [-0.08, mix(-0.4, 0.02, t), mix(0.4, 0.57, t)]) }) },
  cossack_squat: { camera: FRONT, lowersFirst: true, pose: (t) => ({ pelvis: [0.34 * t, mix(0.8, 0.42, t), -0.14 * t], lean: mix(4, 26, t), nod: -10, foot: { at: [0.46, GROUND, 0], yaw: 25 }, knee: [0.5, 0, 1], footL: { at: [-0.46, GROUND, 0], yaw: 10, pitch: -30 * t }, kneeL: [0, 0.2, 1], hand: (T, s) => add(T.chest, [0.04 * s, -0.1, 0.24]), elbow: [0.7, -1, 0] }) },
  calf_raises: { camera: { yaw: 122, pitch: 8 }, pose: (t) => standing({ pelvis: [0, 0.99 + 0.085 * t, 0.02], foot: { at: [0.1, 0.17 + 0.085 * t, 0], pitch: mix(-14, 36, t), yaw: 4 }, hand: hang(0, 0.05) }), props: (sk) => [{ kind: 'pad', a: [0, 0.05, 0.02], b: [0, 0.05, 0.26], width: 0.6, thick: 0.1, bias: -0.4 }, ...pairOf(sk, [0, 0, 1])] },
  seated_calf_raise: {
    camera: SIDE, pose: (t) => seated({ lean: 4, foot: { at: [0.12, 0.15 + 0.08 * t, 0.42], pitch: mix(-14, 32, t), yaw: 2 }, hand: (T, s) => [0.14 * s, 0.75 + 0.07 * t, 0.36], elbow: [1, -0.5, -0.4] }, 0.56),
    props: (sk) => { const k = mid(sk.leg.R.joint, sk.leg.L.joint); return [pad([0, 0.43, -0.16], [0, 0.43, 0.18], 0.32, 0.07, -0.16), post([0, 0.02, 0], [0, 0.4, 0], 0.026, -0.3), { kind: 'pad', a: add(k, [0, 0.085, -0.09]), b: add(k, [0, 0.085, 0.05]), width: 0.42, thick: 0.06, bias: 0.05 }, post(add(k, [0, 0.1, 0]), [0, k[1] + 0.02, 0.86], 0.02, 0), { kind: 'disc', at: [0, k[1] + 0.02, 0.84], axis: X, r: 0.15, half: 0.05 }, { kind: 'pad', a: [0, 0.05, 0.47], b: [0, 0.05, 0.66], width: 0.5, thick: 0.08, bias: -0.3 }]; },
  },
  // ---- hinge pattern
  deadlift: { camera: REAR, pose: (t) => ({ ...hinge(1 - t, 56, 0.55, 0.3), foot: STAND, hand: barHang(0.24, 0.11) }), props: (sk) => barbell(hands(sk)) },
  sumo_deadlift: { camera: QUARTER, pose: (t) => ({ pelvis: [0, mix(0.5, 0.84, t), mix(-0.2, 0, t)], lean: mix(44, 2, t), nod: mix(-14, 0, t), foot: { at: [0.42, GROUND, 0], yaw: 38 }, knee: [0.85, 0.1, 0.6], hand: barHang(0.14, 0.12) }), props: (sk) => barbell(hands(sk)) },
  trap_bar_deadlift: {
    camera: REAR, pose: (t) => ({ ...hinge(1 - t, 42, 0.52, 0.26), hand: barHang(0.3, 0.02, 0.3) }),
    props: (sk) => { const h = hands(sk); const y = h[1]; const z = h[2]; const seg = (a: Vec, b: Vec): Prop => ({ kind: 'rod', a, b, r: 0.013 }); return [seg([-0.3, y, z - 0.2], [-0.3, y, z + 0.2]), seg([0.3, y, z - 0.2], [0.3, y, z + 0.2]), seg([-0.3, y, z + 0.2], [-0.14, y, z + 0.36]), seg([0.3, y, z + 0.2], [0.14, y, z + 0.36]), seg([-0.14, y, z + 0.36], [0.14, y, z + 0.36]), seg([-0.3, y, z - 0.2], [-0.14, y, z - 0.36]), seg([0.3, y, z - 0.2], [0.14, y, z - 0.36]), seg([-0.14, y, z - 0.36], [0.14, y, z - 0.36]), seg([0.3, y, z], [0.7, y, z]), seg([-0.3, y, z], [-0.7, y, z]), { kind: 'disc', at: [0.58, y, z], axis: X, r: 0.2, half: 0.03 }, { kind: 'disc', at: [-0.58, y, z], axis: X, r: 0.2, half: 0.03 }]; },
  },
  romanian_deadlift: { camera: REAR, lowersFirst: true, pose: (t) => ({ ...hinge(t, 68, 0.84, 0.3), hand: barHang(0.23, 0.11) }), props: (sk) => barbell(hands(sk)) },
  good_mornings: { camera: REAR, lowersFirst: true, pose: (t) => ({ ...hinge(t, 66, 0.86, 0.3), hand: gripOnBack(0.34), elbow: [0.5, -1, -0.4] }), props: (sk) => barbell(barOnBack(sk.torso)) },
  single_leg_rdl: {
    camera: REAR, lowersFirst: true,
    pose: (t) => ({ ...hinge(t, 74, 0.86, 0.12), foot: { at: [0.07, GROUND, 0] }, footL: { at: [-0.1, mix(0.14, 0.86, t), mix(-0.12, -0.92, t)], pitch: mix(20, 80, t), yaw: 0 }, kneeL: [0, -1, 0.4], hand: (T, s) => fromShoulder(T, s, [0, -0.572, 0.02]) }),
    props: (sk) => pairOf(sk, [0, 0, 1]),
  },
  hip_thrust: {
    camera: SIDE,
    pose: (t) => { const chest: Vec = [0, 0.51, -0.5]; const a = mix(-52, -90, t); return { pelvis: add(chest, [0, -0.5 * cosD(a), -0.5 * sinD(a)]), lean: a, nod: mix(26, 40, t), foot: { at: [0.16, GROUND, 0.42], yaw: 10 }, knee: [0.2, 1, 0.3], hand: (T, s) => [0.3 * s, T.pelvis[1] + 0.12, T.pelvis[2] + 0.03], elbow: [1, -0.4, 0] }; },
    props: (sk) => [{ kind: 'pad', a: [0, 0.2, -0.78], b: [0, 0.2, -0.42], width: 0.95, thick: 0.4, bias: -0.3 }, ...barbell(add(sk.torso.pelvis, [0, 0.13, 0.03]))],
  },
  kettlebell_swing: {
    camera: REAR, pose: (t) => ({ ...hinge(1 - t, 56, 0.76, 0.3), foot: { at: [0.2, GROUND, 0], yaw: 14 }, hand: (T, s) => fromShoulder(T, s, [-0.15, 0.55 * sinD(mix(-128, 2, t)), 0.55 * cosD(mix(-128, 2, t))]), elbow: [1, 0, -0.4] }),
    props: (sk) => { const h = hands(sk); const dir = norm(sub(h, sk.torso.chest)); return [{ kind: 'rod', a: add(h, [-0.05, 0, 0]), b: add(h, [0.05, 0, 0]), r: 0.014, bias: 0.05 }, { kind: 'ball', at: along(h, dir, 0.13), r: 0.095, bias: 0.05 }]; },
  },
  glute_ham_raise: { camera: SIDE, lowersFirst: true, pose: (t) => { const a = mix(2, 84, t); return { pelvis: [0, 0.72 + 0.43 * cosD(a), 0.43 * sinD(a)], lean: a, foot: { at: [0.1, 0.72, -0.42], pitch: 0, yaw: 0 }, knee: [0, -0.3, 1], hand: (T, s) => add(T.chest, add([0.07 * s, 0, 0], add(mul(T.front, 0.13), mul(T.up, -0.03)))), elbow: [0.8, -1, 0] }; }, props: () => [{ kind: 'rod', a: [-0.2, 0.62, 0.05], b: [0.2, 0.62, 0.05], r: 0.09, tone: 'pad' }, { kind: 'rod', a: [-0.2, 0.82, -0.4], b: [0.2, 0.82, -0.4], r: 0.045, tone: 'pad' }, { kind: 'pad', a: [0, 0.6, -0.51], b: [0, 0.92, -0.51], width: 0.4, thick: 0.03, bias: -0.1 }, post([0, 0.02, -0.5], [0, 0.6, -0.5], 0.028), post([0, 0.02, 0.05], [0, 0.55, 0.05], 0.028), post([0, 0.03, -0.55], [0, 0.03, 0.3], 0.024)] },
  nordic_curls: { camera: SIDE, lowersFirst: true, pose: (t) => { const a = mix(4, 62, t); return { pelvis: [0, 0.09 + 0.43 * cosD(a), 0.43 * sinD(a)], lean: a, foot: { at: [0.1, 0.1, -0.42], pitch: 172, yaw: 0 }, knee: [0, -0.4, 1], hand: (T, s) => add(T.chest, add([0.17 * s, 0, 0], add(mul(T.front, mix(0.16, 0.24, t)), mul(T.up, -0.02)))), elbow: [0.5, -1, -0.2] }; }, props: () => [{ kind: 'pad', a: [0, 0.02, -0.15], b: [0, 0.02, 0.18], width: 0.42, thick: 0.05, bias: -0.3 }, { kind: 'rod', a: [-0.22, 0.17, -0.4], b: [0.22, 0.17, -0.4], r: 0.045, tone: 'pad' }, post([-0.28, 0.02, -0.4], [-0.28, 0.3, -0.4], 0.02), post([0.28, 0.02, -0.4], [0.28, 0.3, -0.4], 0.02)] },
  hip_abduction: { camera: { yaw: 14, pitch: 14 }, pose: (t) => hipMachine(t), props: (sk) => hipPads(sk, 1) },
  hip_adduction: { camera: { yaw: 14, pitch: 14 }, pose: (t) => hipMachine(1 - t), props: (sk) => hipPads(sk, -1) },
  // ---- triceps
  tricep_pushdown: { camera: REAR, pose: (t) => pushdown(t), props: (sk) => [straightBar(hands(sk), 0.24), ...cable([0, 1.95, 0.55], hands(sk))] },
  rope_tricep_pushdown: { camera: REAR, pose: (t) => pushdown(t, { hand: (T, s) => add(curlHand(mix(100, 10, t), 0, 0.06)(T, s), [mix(-0.13, 0.02, t) * s, 0, 0]) }), props: (sk) => { const h = hands(sk); const k = add(h, [0, 0.17, 0.05]); return [line(sk.arm.R.end, k), line(sk.arm.L.end, k), ...cable([0, 1.95, 0.55], k)]; } },
  overhead_tricep_extension: { camera: SIDE, pose: (t) => standing({ lean: 0, hand: (T, s) => overhead(T, s, t), elbow: [0.35, 0.2, 1] }), props: (sk) => dumbbell(add(hands(sk), [0, -0.02, 0]), [0, 1, 0.2], 0.07) },
  cable_overhead_extension: {
    camera: SIDE, pose: (t) => standing({ lean: 22, foot: { at: [0.12, GROUND, -0.22], pitch: 14 }, footL: { at: [-0.12, GROUND, 0.26] }, hand: (T, s) => { const e = add(shoulderOf(T, s), mul(norm(add(T.up, mul(T.front, 0.25))), BONE.upperArm)); const a = mix(-118, 8, t); return add(add(e, [-0.12 * s, 0, 0]), add(mul(T.up, 0.28 * cosD(a)), mul(T.front, 0.28 * sinD(a)))); }, elbow: [0.35, 0.3, 1] }),
    props: (sk) => { const h = hands(sk); const o: Vec = [0, 1.6, -0.85]; const k = along(h, norm(sub(o, h)), 0.13); return [line(sk.arm.R.end, k), line(sk.arm.L.end, k), ...cable(o, k)]; },
  },
  skull_crushers: {
    camera: BENCH, lowersFirst: true,
    pose: (t) => lying({ hand: (T, s) => { const e = fromShoulder(T, s, [-0.03, 0.283, -0.05]); const a = mix(4, 116, t); return add(e, [0, 0.3 * cosD(a), -0.3 * sinD(a)]); }, elbow: [0.2, 1, 0.4] }),
    props: (sk) => [...flatBench(), ...barbell(hands(sk), 0.12, 0.5)],
  },
  tricep_dips: { camera: { yaw: 118, pitch: 9 }, lowersFirst: true, pose: dip, props: dipBars },
  dips_assisted: { camera: { yaw: 118, pitch: 9 }, lowersFirst: true, pose: (t) => ({ ...dip(t), foot: { at: [0.06, mix(1.05, 0.76, t) - 0.45, -0.42], pitch: 75, yaw: 0 }, knee: [0, -0.6, 1] }), props: (sk) => { const k = mid(sk.leg.R.joint, sk.leg.L.joint); return [...dipBars(), { kind: 'rod', a: [0.27, 1.0, 0.03], b: add(k, [0.06, -0.06, 0]), r: 0.01, tone: 'primary' }, { kind: 'rod', a: [-0.27, 1.0, 0.03], b: add(k, [-0.06, -0.06, 0]), r: 0.01, tone: 'primary' }, { kind: 'rod', a: add(k, [0.06, -0.06, 0]), b: add(k, [-0.06, -0.06, 0]), r: 0.01, tone: 'primary' }]; } },
  weighted_dips: { camera: { yaw: 118, pitch: 9 }, lowersFirst: true, pose: dip, props: (sk) => { const p = sk.torso.pelvis; const d: Vec = [0, p[1] - 0.36, p[2] + 0.2]; return [...dipBars(), line(add(p, [0.1, 0.02, 0.06]), d), line(add(p, [-0.1, 0.02, 0.06]), d), { kind: 'disc', at: add(d, [0, -0.1, 0]), axis: [0.3, 0, 1], r: 0.14, half: 0.022 }]; } },
  bench_dips: { camera: SIDE, lowersFirst: true, pose: (t) => ({ pelvis: [0, mix(0.55, 0.27, t), 0.05], lean: mix(-4, 4, t), hand: [0.2, 0.47, -0.12], elbow: [0.2, 0.3, -1], foot: { at: [0.1, 0.09, 0.74], pitch: -60, yaw: 4 }, knee: [0, 1, 0.2] }), props: () => [{ kind: 'pad', a: [0, 0.395, -0.42], b: [0, 0.395, -0.1], width: 0.95, thick: 0.08, bias: -0.2 }, post([0.36, 0.02, -0.26], [0.36, 0.36, -0.26], 0.024, -0.3), post([-0.36, 0.02, -0.26], [-0.36, 0.36, -0.26], 0.024, -0.3)] },
  // ---- biceps
  barbell_curl: { camera: QUARTER, pose: (t) => standing({ hand: curlHand(mix(12, 138, t)), elbow: [0.1, -0.2, -1] }), props: (sk) => barbell(hands(sk), 0.15, 0.6) },
  '21s': { camera: QUARTER, play: 'cycle', cycleMs: 14000, steps: 120, pose: (t) => standing({ hand: curlHand(partials(t)), elbow: [0.1, -0.2, -1] }), props: (sk) => barbell(hands(sk), 0.15, 0.6) },
  dumbbell_curl: { camera: QUARTER, pose: (t) => standing({ hand: curlHand(mix(8, 140, t), 0.05), elbow: [0.2, -0.2, -1] }), props: (sk, t) => pairOf(sk, norm([1, 0, mix(0.8, 0, Math.min(1, t * 2))])) },
  hammer_curl: { camera: QUARTER, pose: (t) => standing({ hand: curlHand(mix(8, 138, t), 0.04), elbow: [0.2, -0.2, -1] }), props: (sk, t) => { const a = mix(8, 138, t); return pairOf(sk, [0, sinD(a), cosD(a)]); } },
  cable_curl: { camera: QUARTER, pose: (t) => standing({ lean: -2, hand: curlHand(mix(14, 134, t)), elbow: [0.1, -0.2, -1] }), props: (sk) => [straightBar(hands(sk), 0.27), ...cable([0, 0.12, 0.72], hands(sk))] },
  cable_hammer_curl: { camera: { yaw: 50, pitch: 8 }, pose: (t) => standing({ lean: -2, hand: (T, s) => add(curlHand(mix(14, 134, t))(T, s), [-0.12 * s, 0, 0]), elbow: [0.3, -0.2, -1] }), props: (sk) => { const h = hands(sk); const o: Vec = [0, 0.12, 0.72]; const k = along(h, norm(sub(o, h)), 0.13); return [line(sk.arm.R.end, k, 0.05), line(sk.arm.L.end, k, 0.05), ...cable(o, k)]; } },
  preacher_curl: {
    camera: { yaw: 54, pitch: 11 }, pose: (t) => seated({ lean: 16, hand: (T, s) => preacher(T, s, mix(4, 118, t)), elbow: [0.15, -1, 0.2] }),
    props: (sk) => { const e = mid(sk.arm.R.joint, sk.arm.L.joint); const sh = mid(sk.arm.R.root, sk.arm.L.root); const d = norm(sub(e, sh)); const n: Vec = norm([0, d[2], -d[1]]); const off = mul(n, -0.09); return [pad(add(along(sh, d, 0.1), off), add(along(e, d, 0.12), off), 0.52, 0.06, -0.2), post([0, 0.02, 0.5], add(along(e, d, -0.02), mul(n, -0.12)), 0.026, -0.1), pad([0, 0.42, -0.16], [0, 0.42, 0.18], 0.3, 0.07, -0.16), post([0, 0.02, 0], [0, 0.39, 0], 0.026, -0.3), ...barbell(hands(sk), 0.12, 0.5)]; },
  },
  spider_curl: {
    camera: SIDE, pose: (t) => ({ pelvis: [0, 0.7, -0.14], lean: 46, nod: -8, foot: { at: [0.15, 0.14, -0.46], pitch: 35 }, hand: curlHand(mix(4, 128, t), 0, 0), elbow: [0.1, -0.3, -1] }),
    props: (sk) => { const T = sk.torso; const o = add(T.pelvis, mul(T.front, 0.15)); return [pad(along(o, T.up, -0.02), along(o, T.up, 0.52), 0.24, 0.06, 0), post([0, 0.02, 0.18], add(along(o, T.up, 0.24), mul(T.front, 0.03)), 0.026, -0.1), post([-0.2, 0.02, 0.18], [0.2, 0.02, 0.18], 0.02, -0.1), ...barbell(hands(sk), 0.12, 0.5)]; },
  },
  concentration_curl: {
    camera: { yaw: -34, pitch: 10 },
    pose: (t) => seated({ lean: 38, nod: 14, foot: { at: [0.3, GROUND, 0.36], yaw: 26 }, knee: [0.7, 1, 0.4], hand: () => { const e: Vec = [0.17, 0.64, 0.29]; const a = mix(6, 128, t); return add(e, [-0.3 * sinD(a) * 0.75, -0.3 * cosD(a), 0.3 * sinD(a) * 0.5]); }, handL: [-0.3, 0.66, 0.3], elbow: [0.6, -1, 0.4], elbowL: [-1, 0, -0.4] }, 0.55),
    props: (sk) => [...flatBench(0.44, -0.4, 0.14), ...dumbbell(sk.arm.R.end, [0.6, 0, 1])],
  },
  // ---- trunk
  plank: { camera: { yaw: 66, pitch: 3 }, play: 'hold', pose: (t) => pushUp(7.2 + 0.25 * t, 0.17, { hand: [0.12, 0.05, 0.72], elbow: [0.2, -1, -0.3], nod: -8 }) },
  side_plank: {
    camera: { yaw: 8, pitch: 10 }, play: 'hold',
    pose: (t) => ({ pelvis: [0, 0.36 + 0.008 * t, 0], lean: 0, roll: -73, hand: [0.5, 0.05, 0.27], handL: (T) => along(T.pelvis, T.up, 0.1), elbow: [-0.2, -1, -0.6], elbowL: [0, 1, 0.3], foot: { at: [-0.8, 0.09, 0], pitch: 10, yaw: 0 }, footL: { at: [-0.79, 0.17, 0.02], pitch: 10, yaw: 0 }, knee: [0, 0, 1], kneeL: [0, 0, 1] }),
  },
  dead_bug: { camera: LOW, play: 'cycle', cycleMs: 4200, pose: (t) => { const a = Math.max(0, Math.sin(t * 2 * Math.PI)); const b = Math.max(0, -Math.sin(t * 2 * Math.PI)); const leg = (u: number, s: number): Pose['foot'] => ({ at: [0.1 * s, mix(0.52, 0.2, u), mix(0.44, 0.84, u)], pitch: -20, yaw: 0 }); const arm = (u: number) => (T: Torso, s: Side): Vec => fromShoulder(T, s, [0, 0.57 * cosD(80 * u), -0.57 * sinD(80 * u)]); return { pelvis: [0, 0.11, 0], lean: -90, nod: 6, foot: leg(a, 1), footL: leg(b, -1), knee: [0.05, 1, -0.2], kneeL: [-0.05, 1, -0.2], hand: arm(b), handL: arm(a), elbow: [1, 0, 0.2] }; } },
  bird_dog: { camera: LOW, pose: (t) => ({ pelvis: [0, 0.5, -0.2], lean: 84, nod: -10, foot: { at: [0.1, 0.09, -0.6], pitch: 172, yaw: 0 }, knee: [0, -1, 0.3], footL: { at: [-0.1, mix(0.09, 0.56, t), mix(-0.6, -1.03, t)], pitch: mix(172, 100, t), yaw: 0 }, kneeL: [0, -1, 0.3], hand: (T, s) => fromShoulder(T, s, [0, -0.54 * cosD(86 * t), 0.57 * sinD(86 * t)]), handL: (T, s) => fromShoulder(T, s, [0, -0.51, 0.02]), elbow: [0.5, 0, -1] }) },
  russian_twist: { camera: { yaw: 58, pitch: 14 }, play: 'cycle', cycleMs: 2400, pose: (t) => { const a = 42 * Math.sin(t * 2 * Math.PI); return { pelvis: [0, 0.13, 0], lean: -38, nod: 26, twist: a, foot: { at: [0.09, 0.26, 0.56], pitch: -20, yaw: 0 }, knee: [0.05, 1, -0.1], hand: (T, s) => add(add(T.chest, mul(T.front, 0.36)), add(mul(T.right, 0.045 * s), mul(T.up, -0.2))), handL: (T, s) => add(add(T.chest, mul(T.front, 0.36)), add(mul(T.right, 0.045 * s), mul(T.up, -0.2))), elbow: [1, -1, 0] }; }, props: (sk) => [{ kind: 'ball', at: hands(sk), r: 0.075, bias: 0.05 }] },
  pallof_press: {
    camera: { yaw: 30, pitch: 8 }, pose: (t) => standing({ lean: 5, foot: { at: [0.17, GROUND, 0], yaw: 10 }, pelvis: [0, 0.89, 0], hand: (T, s) => [0.028 * s, T.chest[1] - 0.1, mix(0.2, 0.58, t)], elbow: [1, -0.6, -0.1] }),
    props: (sk) => cable([0.85, 1.27, 0.35], hands(sk)),
  },
  ab_wheel_rollout: {
    camera: { yaw: 66, pitch: 3 }, pose: (t) => { const a = mix(18, 62, t); const p: Vec = [0, 0.08 + 0.43 * cosD(a), -0.36 + 0.43 * sinD(a)]; const lean = mix(76, 84, t); return { pelvis: p, lean, nod: -6, foot: { at: [0.1, 0.1, -0.78], pitch: 172, yaw: 0 }, knee: [0, -1, 0.5], hand: (T, s) => { const S = shoulderOf(T, s); const dy = S[1] - 0.09; return [0.11 * s, 0.09, S[2] + Math.sqrt(Math.max(0, 0.575 ** 2 - dy ** 2))]; }, elbow: [0.6, 1, 0] }; },
    props: (sk) => { const h = hands(sk); return [{ kind: 'rod', a: add(h, [-0.16, 0, 0]), b: add(h, [0.16, 0, 0]), r: 0.014 }, { kind: 'disc', at: h, axis: X, r: 0.09, half: 0.025 }]; },
  },
  hanging_leg_raise: { camera: SIDE, pose: (t) => hangLegs(t, 92, false), props: pullUpBar },
  knee_raises: { camera: SIDE, pose: (t) => hangLegs(t, 100, true), props: pullUpBar },
  cable_crunch: {
    camera: SIDE, pose: (t) => uprightKneel({ pelvis: [0, 0.5, mix(-0.02, -0.12, t)], lean: mix(12, 34, t), curl: mix(4, 62, t), nod: mix(6, 24, t), hand: (T, s) => add(T.head, add([0.1 * s, 0, 0], add(mul(T.front, 0.08), mul(T.up, 0.02)))), elbow: [0.35, -0.5, 1] }),
    props: (sk) => { const h = hands(sk); const o: Vec = [0, 2.0, 0.72]; const k = along(h, norm(sub(o, h)), 0.12); return [line(sk.arm.R.end, k), line(sk.arm.L.end, k), ...cable(o, k)]; },
  },
  reverse_crunch: { camera: LOW, pose: (t) => { const a = mix(0, 38, t); return { pelvis: [0, 0.11 + 0.16 * t, 0.02 - 0.1 * t], lean: -90 - a, curl: a, nod: 6, hand: [0.24, 0.05, -0.02], elbow: [1, 0, 0], foot: { at: [0.08, mix(0.5, 0.78, t), mix(0.42, -0.1, t)], pitch: -10, yaw: 0 }, knee: [0.05, 1, -1] }; } },
  mountain_climbers: { camera: { yaw: 66, pitch: 3 }, play: 'cycle', cycleMs: 1000, pose: (t) => { const u = (1 - Math.cos(t * 2 * Math.PI)) / 2; const f = (k: number, s: number): Pose['foot'] => ({ at: [0.08 * s, mix(0.15, 0.24, k), mix(-0.86, -0.18, k)], pitch: mix(62, 50, k), yaw: 0 }); return pushUp(18.5, 0.2, { foot: f(u, 1), footL: f(1 - u, -1), knee: [0.05, -0.8, 1], kneeL: [-0.05, -0.8, 1] }); } },
  // ---- carries
  farmer_walk: { camera: SIDE, play: 'cycle', cycleMs: 1250, pose: (t) => carry(t), props: (sk) => pairOf(sk, [0, 0, 1], 0.08) },
  suitcase_carry: { camera: { yaw: -48, pitch: 8 }, play: 'cycle', cycleMs: 1250, pose: (t) => carry(t), props: (sk) => dumbbell(sk.arm.R.end, [0, 0, 1], 0.08) },
  waiters_walk: { camera: { yaw: -48, pitch: 8 }, play: 'cycle', cycleMs: 1350, pose: (t) => carry(t, { hand: (T, s) => (s === 1 ? add(shoulderOf(T, 1), [0.03, 0.572, 0.01]) : hang(0, 0.06)(T, s)), handL: hang(0, 0.06), elbow: [1, 0, 0.3] }), props: (sk) => [{ kind: 'rod', a: add(sk.arm.R.end, [0, 0, -0.05]), b: add(sk.arm.R.end, [0, 0, 0.05]), r: 0.014, bias: 0.04 }, { kind: 'ball', at: add(sk.arm.R.end, [0.03, 0.13, 0]), r: 0.09 }] },
  // ---- compound conditioning
  thruster: {
    camera: QUARTER,
    pose: (t) => { const up = Math.min(1, t / 0.6); const press = Math.max(0, (t - 0.5) / 0.5); return { ...squat(1 - up, 0.46, 20, 0.2), hand: (T, s) => mixV(add(frontRack(T), [0.21 * s, 0, 0]), [0.25 * s, T.chest[1] + 0.565, T.chest[2]], press), elbow: [0.3, mix(-0.3, -1, press), 1] }; },
    props: (sk) => barbell(hands(sk)),
  },
  wall_balls: {
    camera: { yaw: 54, pitch: 8 },
    pose: (t) => { const up = Math.min(1, t / 0.6); const press = Math.max(0, (t - 0.5) / 0.5); return { ...squat(1 - up, 0.46, 20, 0.2), hand: (T, s) => mixV(add(T.chest, [0.11 * s, -0.03, 0.25]), add(T.chest, [0.11 * s, 0.52, 0.18]), press), elbow: [0.7, -1, 0.2] }; },
    props: (sk) => [{ kind: 'ball', at: add(hands(sk), [0, 0.02, 0.03]), r: 0.13, bias: 0.02 }, { kind: 'pad', a: [0, 0, 0.95], b: [0, 2.2, 0.95], width: 0.9, thick: 0.03, bias: -0.6 }],
  },
};

/** 21s: two bottom halves, two top halves, one full rep. */
function partials(t: number): number {
  const stops = [12, 90, 12, 90, 12, 138, 90, 138, 90, 138, 12];
  const u = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  return mix(stops[i], stops[i + 1], (1 - Math.cos(Math.PI * (u - i))) / 2);
}
function frontRack(T: Torso): Vec {
  return add(along(T.chest, T.up, 0.045), mul(T.front, 0.125));
}
/** Foot at the end of a shank swinging from a fixed knee, seated. */
function shank(kneeY: number, angle: number, dir: number): Pose['foot'] {
  return { at: [0.105, kneeY + 0.05 - BONE.shank * cosD(angle), 0.425 * dir + BONE.shank * sinD(angle)], pitch: -angle * 0.9, yaw: 0 };
}
function overhead(T: Torso, s: Side, t: number): Vec {
  const e = add(shoulderOf(T, s), [-0.03 * s, 0.284, 0.04]);
  const a = mix(-128, -2, t);
  return add(e, [-0.12 * s, 0.27 * cosD(a), 0.27 * sinD(a)]);
}
function preacher(T: Torso, s: Side, fold: number): Vec {
  // Upper arm down the pad at 45 degrees; the forearm folds back up from it.
  const e = add(shoulderOf(T, s), [0, -0.2, 0.21]);
  const a = 45 + fold;
  return add(e, [0, -0.3 * cosD(a), 0.3 * sinD(a)]);
}
function hipMachine(t: number): Pose {
  const x = mix(0.13, 0.42, t);
  return seated({ lean: -14, foot: { at: [x, 0.13, 0.42], yaw: mix(2, 24, t) }, knee: [mix(0.02, 1.1, t), 1, 0.4], hand: [0.25, 0.52, 0.02], elbow: [0.6, 0, -1] }, 0.56);
}
function hipPads(sk: Skeleton, outside: 1 | -1): Prop[] {
  return [...seatAndBack(sk), ...(['R', 'L'] as const).flatMap((k): Prop[] => {
    const s = k === 'R' ? 1 : -1;
    const j = sk.leg[k].joint;
    const o = add(j, [0.085 * s * outside, 0.0, -0.03]);
    return [{ kind: 'rod', a: add(o, [0, -0.07, -0.05]), b: add(o, [0, 0.07, 0.02]), r: 0.045, tone: 'pad', bias: outside * 0.06 }, post(add(o, [0, -0.08, 0]), [0.12 * s, 0.3, 0.16], 0.018, -0.1)];
  })];
}
function hangLegs(t: number, angle: number, bent: boolean): Pose {
  const a = mix(3, angle, t);
  const p: Vec = [0, 1.075 + 0.03 * t, mix(0, -0.08, t)];
  const hip: Vec = [0.095, p[1], p[2]];
  const foot = bent
    ? add(add(hip, [0, -0.43 * cosD(a), 0.43 * sinD(a)]), [0, -0.415 * cosD(a * 0.05), -0.05 * t])
    : add(hip, [0, -0.843 * cosD(a), 0.843 * sinD(a)]);
  return { pelvis: p, lean: mix(-1, -14, t), curl: 10 * t, hand: [0.25, BAR_Y, 0.02], elbow: [1, 0, -0.3], foot: { at: foot, pitch: bent ? 40 : mix(55, -45, t), yaw: 0 }, knee: [0.02, 0.6, 1] };
}
