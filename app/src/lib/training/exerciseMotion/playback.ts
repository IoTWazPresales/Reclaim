/** Rep timing. Runs on the UI thread, so every function here is a worklet. */
export type Playback = { count: number; play: 'reps' | 'cycle' | 'hold'; lowersFirst: boolean; cycleMs: number };

const LIFT_MS = 1100;
const LOWER_MS = 1700;
const TURN_MS = 300;
const REST_MS = 500;

export function loopMs(p: Playback): number {
  'worklet';
  if (p.play === 'cycle') return p.cycleMs;
  if (p.play === 'hold') return 3600;
  return LIFT_MS + LOWER_MS + TURN_MS + REST_MS;
}

/** Step to show at `phase` (0 to 1) of the loop. Lowering is always the slower half. */
export function stepAt(phase: number, p: Playback): number {
  'worklet';
  const u = phase - Math.floor(phase);
  if (p.play === 'cycle') return Math.min(p.count - 1, Math.floor(u * p.count));
  const last = p.count - 1;
  const ease = (x: number): number => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x)))) / 2;
  if (p.play === 'hold') return Math.round(ease(u < 0.5 ? u * 2 : 2 - u * 2) * last);
  const out = p.lowersFirst ? LOWER_MS : LIFT_MS;
  const back = p.lowersFirst ? LIFT_MS : LOWER_MS;
  const ms = u * (out + back + TURN_MS + REST_MS);
  if (ms < out) return Math.round(ease(ms / out) * last);
  if (ms < out + TURN_MS) return last;
  return Math.round((1 - ease((ms - out - TURN_MS) / back)) * last);
}
