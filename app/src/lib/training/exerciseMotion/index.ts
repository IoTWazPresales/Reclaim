/** Exercise animation frames. Pure: the Skia component and the tests both read this. */
import { drawFrame, floorShadow, type Muscles, type Op, type Region, type View } from './draw';
import { MOTIONS, type Motion } from './motions';
import { solveSkeleton } from './rig';

export type { Op, Palette, Tone } from './draw';

/** Catalogue muscle names to drawn regions. Whole-body tags draw nothing. */
const REGION: Record<string, Region[]> = {
  pectorals: ['chest'], upper_pectorals: ['chest'], lower_pectorals: ['chest'],
  anterior_deltoids: ['delts'], lateral_deltoids: ['delts'], rear_deltoids: ['delts'], shoulders: ['delts'],
  triceps: ['triceps'], biceps: ['biceps'], brachialis: ['biceps'], forearms: ['forearms'],
  lats: ['lats'], rhomboids: ['upperBack'], middle_traps: ['upperBack'], upper_back: ['upperBack'],
  traps: ['traps'], upper_traps: ['traps'], erector_spinae: ['lowerBack'],
  core: ['abs'], rectus_abdominis: ['abs'], transverse_abdominis: ['abs'], obliques: ['obliques'], hip_flexors: ['quads'],
  glutes: ['glutes'], hip_abductors: ['abductors'], quadriceps: ['quads'], quads: ['quads'], hamstrings: ['hams'], calves: ['calves'],
  adductors: ['adductors'], hip_adductors: ['adductors'], legs: ['quads', 'hams', 'calves'],
};

export const FRAME_SIZE = 320;
/** Steps of one stroke. Playback eases across them, so a rep there and back uses each twice. */
export const FRAME_COUNT = 36;

export function motionFor(exerciseId: string): Motion | null {
  return Object.prototype.hasOwnProperty.call(MOTIONS, exerciseId) ? MOTIONS[exerciseId] : null;
}
export function animatedExerciseIds(): string[] {
  return Object.keys(MOTIONS);
}

function musclesOf(primary: string[], secondary: string[]): Muscles {
  const p = new Set(primary.flatMap((m) => REGION[m] ?? []));
  return { primary: p, secondary: new Set(secondary.flatMap((m) => REGION[m] ?? []).filter((r) => !p.has(r))) };
}

export type ExerciseFrames = {
  count: number;
  play: NonNullable<Motion['play']>;
  lowersFirst: boolean;
  cycleMs: number;
  /** Draw list of one step. Cheap enough to build a few per screen refresh. */
  frame: (index: number) => Op[];
};

/** One fixed framing for the whole rep, so the picture never shifts or zooms. */
export function exerciseFrames(exerciseId: string, primary: string[], secondary: string[], steps?: number): ExerciseFrames | null {
  const motion = motionFor(exerciseId);
  if (!motion) return null;
  const count = steps ?? motion.steps ?? FRAME_COUNT;
  const play = motion.play ?? 'reps';
  const muscles = musclesOf(primary, secondary);
  const draw = (t: number, view: View) => {
    const sk = solveSkeleton(motion.pose(t));
    return { sk, ...drawFrame(sk, motion.props?.(sk, t) ?? [], muscles, motion.camera, view) };
  };
  const samples = play === 'hold' ? 2 : 12;
  const box = Array.from({ length: samples + 1 }, (_, i) => draw(i / samples, { scale: 100, dx: 0, dy: 0 }).bounds);
  const x0 = Math.min(...box.map((b) => b[0]));
  const y0 = Math.min(...box.map((b) => b[1]));
  const x1 = Math.max(...box.map((b) => b[2]));
  const y1 = Math.max(...box.map((b) => b[3]));
  const margin = 14;
  const k = Math.min((FRAME_SIZE - margin * 2) / (x1 - x0), (FRAME_SIZE - margin * 2) / (y1 - y0));
  const view: View = {
    scale: 100 * k,
    dx: FRAME_SIZE / 2 - ((x0 + x1) / 2) * k,
    dy: FRAME_SIZE / 2 - ((y0 + y1) / 2) * k,
  };
  return {
    count,
    play,
    lowersFirst: motion.lowersFirst === true,
    cycleMs: motion.cycleMs ?? 3000,
    frame: (index) => {
      const i = Math.max(0, Math.min(count - 1, index));
      const t = play === 'cycle' ? i / count : count === 1 ? 1 : i / (count - 1);
      const { sk, ops } = draw(t, view);
      return [floorShadow(sk, motion.camera, view, FRAME_SIZE), ...ops];
    },
  };
}
