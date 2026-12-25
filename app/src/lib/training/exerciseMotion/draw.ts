/**
 * Exercise figure: turns a solved skeleton and its equipment into flat, depth-sorted
 * paths (SVG path strings). Skia draws them in the app; tests and previews can read the
 * same strings. No React, Skia or Expo imports.
 */
import { add, along, cross, dot, len, mix, mixV, mul, norm, rad, sub, type Limb, type Side, type Skeleton, type Vec } from './rig';

export type Region =
  | 'chest' | 'delts' | 'triceps' | 'biceps' | 'forearms' | 'lats' | 'upperBack' | 'traps'
  | 'abs' | 'obliques' | 'lowerBack' | 'glutes' | 'abductors' | 'quads' | 'hams' | 'calves' | 'adductors';

export type Tone = 'body' | 'bodyFar' | 'light' | 'shorts' | 'primary' | 'secondary' | 'metal' | 'metalLight' | 'plate' | 'plateFace' | 'pad' | 'padTop' | 'cable' | 'floor' | 'outline';
export type Palette = Record<Tone, string>;
export type Op = { d: string; tone: Tone; opacity?: number; /** Stroke width; filled when absent. */ stroke?: number };

export type Prop =
  | { kind: 'rod'; a: Vec; b: Vec; r: number; tone?: Tone; bias?: number }
  | { kind: 'disc'; at: Vec; axis: Vec; r: number; half: number; tone?: Tone; face?: Tone; bias?: number }
  | { kind: 'pad'; a: Vec; b: Vec; width: number; thick: number; bias?: number; tone?: Tone; top?: Tone }
  | { kind: 'line'; a: Vec; b: Vec; bias?: number }
  | { kind: 'ball'; at: Vec; r: number; tone?: Tone; bias?: number };

export type Camera = { yaw: number; pitch: number };
type P2 = readonly [number, number];
type Circle = { x: number; y: number; r: number };
type Part = { depth: number; ops: Op[]; pts: Circle[] };
export type View = { scale: number; dx: number; dy: number };

export function projector(camera: Camera) {
  const cy = Math.cos(rad(camera.yaw));
  const sy = Math.sin(rad(camera.yaw));
  const cp = Math.cos(rad(camera.pitch));
  const sp = Math.sin(rad(camera.pitch));
  /** Unit vector from the scene towards the viewer. */
  const eye: Vec = [-sy * cp, sp, cy * cp];
  return {
    eye,
    xy: (v: Vec): P2 => [v[0] * cy + v[2] * sy, -(v[1] * cp - (-v[0] * sy + v[2] * cy) * sp)],
    depth: (v: Vec): number => dot(v, eye),
  };
}
type Projector = ReturnType<typeof projector>;

const f = (n: number): string => (Math.round(n * 10) / 10).toString();

/** Outline around two circles of different size. */
function capsule(a: Circle, b: Circle): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d <= Math.abs(a.r - b.r) + 0.01) {
    const c = a.r > b.r ? a : b;
    return circle(c);
  }
  const base = Math.atan2(dy, dx);
  const off = Math.acos((a.r - b.r) / d);
  const pt = (c: Circle, ang: number): string => `${f(c.x + c.r * Math.cos(ang))} ${f(c.y + c.r * Math.sin(ang))}`;
  const bigA = off < Math.PI / 2 ? 1 : 0;
  return `M${pt(a, base + off)}A${f(a.r)} ${f(a.r)} 0 ${bigA} 1 ${pt(a, base - off)}L${pt(b, base - off)}A${f(b.r)} ${f(b.r)} 0 ${1 - bigA} 1 ${pt(b, base + off)}Z`;
}
const circle = (c: Circle): string =>
  `M${f(c.x - c.r)} ${f(c.y)}A${f(c.r)} ${f(c.r)} 0 1 1 ${f(c.x + c.r)} ${f(c.y)}A${f(c.r)} ${f(c.r)} 0 1 1 ${f(c.x - c.r)} ${f(c.y)}Z`;

/** Flat-ended strip, so pieces of one rod join without a seam. */
function bar(a: Circle, b: Circle, k: number, shift: number): string {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / d;
  const uy = (b.y - a.y) / d;
  const flipN = ux < 0 ? -1 : 1;
  const nx = -uy * flipN;
  const ny = ux * flipN;
  const q = (c: Circle, end: number, s: number): P2 => [c.x + ux * end + nx * c.r * (shift + s * k), c.y + uy * end + ny * c.r * (shift + s * k)];
  return poly([q(a, -0.6, -1), q(b, 0.6, -1), q(b, 0.6, 1), q(a, -0.6, 1)]);
}

function hull(points: P2[]): P2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: P2[]): P2[] => {
    const out: P2[] = [];
    for (const q of list) {
      while (out.length > 1) {
        const o = out[out.length - 2];
        const a = out[out.length - 1];
        if ((a[0] - o[0]) * (q[1] - o[1]) - (a[1] - o[1]) * (q[0] - o[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}
const poly = (pts: P2[]): string => `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z`;
/** Smooth outline around several circles. */
function blob(circles: Circle[]): string {
  const pts: P2[] = [];
  for (const c of circles) for (let i = 0; i < 18; i += 1) pts.push([c.x + c.r * Math.cos((i * Math.PI) / 9), c.y + c.r * Math.sin((i * Math.PI) / 9)]);
  return poly(hull(pts));
}

export type Muscles = { primary: ReadonlySet<Region>; secondary: ReadonlySet<Region> };

export function drawFrame(sk: Skeleton, props: Prop[], muscles: Muscles, camera: Camera, view: View): { ops: Op[]; bounds: [number, number, number, number]; } {
  const P: Projector = projector(camera);
  const S = view.scale;
  const c2 = (v: Vec, r: number): Circle => {
    const [x, y] = P.xy(v);
    return { x: x * S + view.dx, y: y * S + view.dy, r: r * S };
  };
  const parts: Part[] = [];
  const edge = Math.max(1, 0.012 * S);
  const solid = (shapes: string[], tone: Tone): Op[] => {
    const d = shapes.join('');
    return [{ d, tone: 'outline', stroke: edge * 2 }, { d, tone }];
  };
  const toneOf = (region: Region): Tone | null => muscles.primary.has(region) ? 'primary' : muscles.secondary.has(region) ? 'secondary' : null;

  /** Muscle on a bone, offset towards `dir`; hidden when it faces away. */
  const belly = (region: Region, a: Vec, b: Vec, dir: Vec, r: number, from = 0.14, to = 0.86): Op[] => {
    const tone = toneOf(region);
    const facing = dot(dir, P.eye);
    if (!tone || facing < -0.5) return [];
    const pt = (t: number, k: number): Circle => c2(along(mixV(a, b, t), dir, r * 0.5), r * k);
    const d = capsule(pt(from, 0.34), pt((from + to) / 2, 0.62)) + capsule(pt((from + to) / 2, 0.62), pt(to, 0.3));
    return [{ d, tone, opacity: facing < 0 ? 1 + facing * 1.2 : 1 }];
  };
  /** Soft light along the upper-left side of a limb. */
  const shine = (a: Circle, b: Circle): Op => {
    const l = (c: Circle): Circle => ({ x: c.x - c.r * 0.28, y: c.y - c.r * 0.28, r: c.r * 0.3 });
    return { d: capsule(l(a), l(b)), tone: 'light', opacity: 0.35 };
  };

  const limb = (l: Limb, side: Side, kind: 'arm' | 'leg'): void => {
    const near = side * P.eye[0] >= -0.05;
    const tone: Tone = near ? 'body' : 'bodyFar';
    const upperDir = norm(sub(l.joint, l.root));
    const lowerDir = norm(sub(l.end, l.joint));
    // Perpendicular to each bone, on the outside of the joint.
    const out = (dir: Vec): Vec => norm(sub(l.bend, mul(dir, dot(l.bend, dir))));
    const oUp = out(upperDir);
    const oLow = out(lowerDir);
    const arm = kind === 'arm';
    const R = arm ? { a: 0.061, m: 0.056, b: 0.044, c: 0.047, d: 0.032 } : { a: 0.092, m: 0.083, b: 0.058, c: 0.06, d: 0.038 };
    const rootC = c2(l.root, R.a);
    const midC = c2(mixV(l.root, l.joint, 0.45), R.m);
    const jC = c2(l.joint, R.b);
    const lowC = c2(along(mixV(l.joint, l.end, 0.28), oLow, arm ? 0 : -0.012), R.c);
    const endV = arm ? mixV(l.joint, l.end, 0.86) : l.end;
    const endC = c2(endV, R.d);
    const upper: Op[] = [...solid([capsule(rootC, midC), capsule(midC, jC)], tone)];
    const lower: Op[] = [...solid([capsule(jC, lowC), capsule(lowC, endC)], tone)];
    if (near) { upper.push(shine(rootC, jC)); lower.push(shine(jC, endC)); }
    if (arm) {
      upper.push(...belly('triceps', l.root, l.joint, oUp, 0.056), ...belly('biceps', l.root, l.joint, mul(oUp, -1), 0.054, 0.2, 0.92));
      const fore = toneOf('forearms');
      if (fore) lower.push({ d: capsule(c2(mixV(l.joint, l.end, 0.12), 0.03), c2(mixV(l.joint, l.end, 0.6), 0.024)), tone: fore });
      const delt = toneOf('delts');
      if (delt) upper.push({ d: capsule(c2(l.root, 0.053), c2(mixV(l.root, l.joint, 0.3), 0.03)), tone: delt });
      parts.push({ depth: P.depth(l.end) + 0.05, pts: [c2(l.end, 0.042)], ops: solid([capsule(c2(mixV(l.joint, l.end, 0.9), 0.031), c2(l.end, 0.039))], tone) });
    } else {
      // Shorts to mid-thigh, then the working muscle over both.
      upper.push({ d: capsule(rootC, { ...midC, r: midC.r * 1.03 }), tone: 'shorts' });
      upper.push(...belly('quads', l.root, l.joint, oUp, 0.085, 0.12, 0.88), ...belly('hams', l.root, l.joint, mul(oUp, -1), 0.08, 0.2, 0.9));
      if (toneOf('abductors')) {
        const dir: Vec = norm(sub([side, 0, 0], mul(upperDir, side * upperDir[0])));
        upper.push(...belly('abductors', l.root, l.joint, add(mul(dir, 0.7), mul(P.eye, 0.3)), 0.09, -0.05, 0.6));
      }
      const inner = toneOf('adductors');
      if (inner) {
        const dir: Vec = norm(sub([-side, 0, 0], mul(upperDir, -side * upperDir[0])));
        if (dot(dir, P.eye) > -0.5) upper.push(...belly('adductors', l.root, l.joint, dir, 0.075, 0.12, 0.7));
      }
      lower.push(...belly('calves', l.joint, l.end, mul(oLow, -1), 0.062, 0.08, 0.62));
    }
    parts.push({ depth: P.depth(mixV(l.root, l.joint, 0.5)), ops: upper, pts: [rootC, jC] });
    parts.push({ depth: P.depth(mixV(l.joint, l.end, 0.5)) + 0.01, ops: lower, pts: [jC, endC] });
  };

  // Trunk and head
  const t = sk.torso;
  const hipR = norm(sub(sk.leg.R.root, sk.leg.L.root));
  const at = (o: Vec, r: number, rx: Vec, front: Vec, z: number, s: Side | 0): Vec => add(along(o, rx, s * r), mul(front, z));
  const pair = (o: Vec, rx: Vec, x: number, r: number): Circle[] => [c2(along(o, rx, x), r), c2(along(o, rx, -x), r)];
  const upperT = [...pair(along(t.chest, t.up, -0.03), t.right, 0.13, 0.062), ...pair(along(t.chest, t.up, -0.13), t.right, 0.075, 0.105), ...pair(t.mid, t.right, 0.045, 0.092)];
  const lowerT = [...pair(t.mid, t.right, 0.045, 0.092), ...pair(along(t.pelvis, t.lowUp, 0.03), hipR, 0.062, 0.098)];
  const trunk: Op[] = solid([blob(upperT), blob(lowerT)], 'body');
  trunk.push({ d: blob([...pair(along(t.pelvis, t.lowUp, 0.065), hipR, 0.06, 0.094), ...pair(along(t.pelvis, t.lowUp, -0.02), hipR, 0.07, 0.092)]), tone: 'shorts' });
  const patch = (region: Region, circles: Circle[], normal: Vec): void => {
    const tone = toneOf(region);
    const facing = dot(normal, P.eye);
    if (!tone || facing < -0.25) return;
    trunk.push({ d: blob(circles), tone, opacity: facing < 0.1 ? Math.max(0.15, (facing + 0.25) / 0.35) : 1 });
  };
  const back = mul(t.front, -1);
  const lowBack = mul(t.lowFront, -1);
  for (const s of [1, -1] as const) {
    const sideN = (n: Vec): Vec => norm(add(n, mul(t.right, s * 0.5)));
    patch('lats', [c2(at(along(t.chest, t.up, -0.12), 0.115, t.right, back, 0.05, s), 0.045), c2(at(along(t.chest, t.up, -0.2), 0.085, t.right, back, 0.055, s), 0.04), c2(at(t.mid, 0.045, t.right, back, 0.06, s), 0.022)], sideN(back));
    patch('upperBack', [c2(at(along(t.chest, t.up, -0.05), 0.07, t.right, back, 0.07, s), 0.036), c2(at(along(t.chest, t.up, -0.14), 0.035, t.right, back, 0.075, s), 0.022)], back);
    patch('chest', [c2(at(along(t.chest, t.up, -0.085), 0.045, t.right, t.front, 0.075, s), 0.042), c2(at(along(t.chest, t.up, -0.075), 0.105, t.right, t.front, 0.055, s), 0.04)], sideN(t.front));
    patch('obliques', [c2(at(along(t.mid, t.up, 0.05), 0.09, t.right, t.front, 0.04, s), 0.026), c2(at(along(t.mid, t.up, -0.07), 0.085, t.right, t.front, 0.045, s), 0.026)], sideN(t.front));
    patch('glutes', [c2(at(along(t.pelvis, t.lowUp, 0.03), 0.06, hipR, lowBack, 0.055, s), 0.062), c2(at(along(t.pelvis, t.lowUp, -0.035), 0.075, hipR, lowBack, 0.045, s), 0.058)], norm(add(lowBack, mul(hipR, s * 0.5))));
  }
  patch('traps', [c2(along(along(t.neck, t.up, 0.01), back, 0.03), 0.03), c2(at(t.chest, 0.09, t.right, back, 0.04, 1), 0.026), c2(at(t.chest, 0.09, t.right, back, 0.04, -1), 0.026), c2(along(along(t.chest, t.up, -0.12), back, 0.08), 0.014)], norm(add(back, mul(t.up, 0.5))));
  patch('abs', [c2(add(along(t.mid, t.up, 0.09), mul(t.front, 0.075)), 0.04), c2(along(t.mid, t.front, 0.075), 0.046), c2(add(along(t.pelvis, t.lowUp, 0.1), mul(t.lowFront, 0.07)), 0.036)], t.front);
  patch('lowerBack', [c2(add(along(t.mid, t.up, 0.05), mul(back, 0.07)), 0.03), c2(add(along(t.pelvis, t.lowUp, 0.11), mul(lowBack, 0.07)), 0.04)], back);
  parts.push({ depth: P.depth(mixV(t.pelvis, t.chest, 0.55)), ops: trunk, pts: [...upperT, ...lowerT] });

  const headUp = norm(sub(t.head, t.neck));
  const face = norm(sub(t.front, mul(headUp, dot(t.front, headUp))));
  const skull = [c2(along(t.head, headUp, 0.022), 0.098), c2(add(along(t.head, headUp, -0.058), mul(face, 0.03)), 0.06)];
  parts.push({ depth: P.depth(t.head), pts: skull, ops: [...solid([capsule(c2(t.chest, 0.058), c2(along(t.neck, headUp, 0.04), 0.05)), blob(skull)], 'body'), { d: circle(c2(add(along(t.head, headUp, 0.05), mul([0, 1, 0], 0.01)), 0.035)), tone: 'light', opacity: 0.25 }] });

  for (const [k, s] of [['R', 1], ['L', -1]] as const) {
    limb(sk.arm[k], s, 'arm');
    const l = sk.leg[k];
    limb(l, s, 'leg');
    parts.push({ depth: P.depth(l.end) + 0.02, pts: [c2(l.heel, 0.034), c2(l.toe, 0.026)], ops: solid([blob([c2(l.heel, 0.036), c2(l.end, 0.036), c2(l.toe, 0.024)])], 'shorts') });
  }

  // Equipment
  for (const p of props) {
    const bias = p.bias ?? 0;
    if (p.kind === 'line') {
      const a = c2(p.a, 0.005);
      const b = c2(p.b, 0.005);
      parts.push({ depth: P.depth(mixV(p.a, p.b, 0.5)) + bias, pts: [a, b], ops: [{ d: `M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`, tone: 'cable', stroke: Math.max(1.2, 0.011 * S) }] });
    } else if (p.kind === 'ball') {
      const c = c2(p.at, p.r);
      parts.push({ depth: P.depth(p.at) + bias, pts: [c], ops: [...solid([circle(c)], p.tone ?? 'plate'), { d: circle({ x: c.x - c.r * 0.3, y: c.y - c.r * 0.3, r: c.r * 0.35 }), tone: 'light', opacity: 0.2 }] });
    } else if (p.kind === 'rod') {
      // Short pieces sort correctly against the arms and trunk.
      const n = Math.max(1, Math.round(len(sub(p.b, p.a)) / 0.18));
      for (let i = 0; i < n; i += 1) {
        const a = mixV(p.a, p.b, i / n);
        const b = mixV(p.a, p.b, (i + 1) / n);
        const ca = c2(a, p.r);
        const cb = c2(b, p.r);
        parts.push({ depth: P.depth(mixV(a, b, 0.5)) + bias, pts: [ca, cb], ops: [{ d: bar(ca, cb, 1, 0), tone: p.tone ?? 'metal' }, { d: bar(ca, cb, 0.3, -0.35), tone: p.tone ? 'light' : 'metalLight', opacity: p.tone ? 0.16 : 1 }] });
      }
    } else if (p.kind === 'disc') {
      const ax = norm(p.axis);
      const u = norm(cross(ax, Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const v = cross(ax, u);
      const ring = (o: Vec, r: number): P2[] => Array.from({ length: 28 }, (_, i) => {
        const g = (i * Math.PI) / 14;
        const c = c2(add(o, add(mul(u, r * Math.cos(g)), mul(v, r * Math.sin(g)))), 0);
        return [c.x, c.y] as const;
      });
      const s = dot(ax, P.eye) >= 0 ? 1 : -1;
      const faceAt = along(p.at, ax, s * p.half);
      const all = [...ring(faceAt, p.r), ...ring(along(p.at, ax, -s * p.half), p.r)];
      parts.push({
        depth: P.depth(p.at) + bias, pts: all.map(([x, y]) => ({ x, y, r: 0 })),
        ops: [...solid([poly(hull(all))], p.tone ?? 'plate'), { d: poly(ring(faceAt, p.r * 0.94)), tone: p.face ?? 'plateFace' }, { d: poly(ring(faceAt, p.r * 0.2)), tone: 'metal' }],
      });
    } else {
      const dir = norm(sub(p.b, p.a));
      const side: Vec = Math.abs(dir[0]) > 0.9 ? [0, 0, 1] : [1, 0, 0];
      const nrm = norm(cross(side, dir));
      const up = nrm[1] < 0 ? mul(nrm, -1) : nrm;
      const corner = (o: Vec, s: number, n: number): P2 => {
        const c = c2(add(add(o, mul(side, (s * p.width) / 2)), mul(up, (n * p.thick) / 2)), 0);
        return [c.x, c.y];
      };
      const box = [p.a, p.b].flatMap((o) => [corner(o, 1, 1), corner(o, 1, -1), corner(o, -1, 1), corner(o, -1, -1)]);
      const n = dot(up, P.eye) >= 0 ? 1 : -1;
      parts.push({
        depth: P.depth(mixV(p.a, p.b, 0.5)) + bias, pts: box.map(([x, y]) => ({ x, y, r: 0 })),
        ops: [...solid([poly(hull(box))], p.tone ?? 'pad'), { d: poly([corner(p.a, 1, n), corner(p.b, 1, n), corner(p.b, -1, n), corner(p.a, -1, n)]), tone: p.top ?? 'padTop' }],
      });
    }
  }

  parts.sort((a, b) => a.depth - b.depth);
  const all = parts.flatMap((p) => p.pts);
  return {
    ops: parts.flatMap((p) => p.ops),
    bounds: [Math.min(...all.map((c) => c.x - c.r)), Math.min(...all.map((c) => c.y - c.r)), Math.max(...all.map((c) => c.x + c.r)), Math.max(...all.map((c) => c.y + c.r))],
  };
}

/** `limit` keeps the shadow inside the picture. */
export function floorShadow(sk: Skeleton, camera: Camera, view: View, limit = Infinity): Op {
  const P = projector(camera);
  const feet = [sk.leg.R.end, sk.leg.L.end, sk.torso.pelvis, sk.torso.chest].map((v): Vec => [v[0], 0, v[2]]);
  const mid = mul(feet.reduce((a, b) => add(a, b), [0, 0, 0] as Vec), 1 / feet.length);
  const spread = Math.max(...feet.map((v) => len(sub(v, mid))));
  const [x, y] = P.xy(mid);
  const cx = x * view.scale + view.dx;
  const rx = Math.max(10, Math.min((0.3 + spread * 0.75) * view.scale, limit - cx - 3, cx - 3));
  const ry = rx * mix(0.16, 0.3, Math.min(1, camera.pitch / 25));
  const cy = y * view.scale + view.dy;
  return { d: `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 1 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 1 ${f(cx - rx)} ${f(cy)}Z`, tone: 'floor' };
}
