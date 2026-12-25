/**
 * Personal bests, strength trends and weekly muscle sets, computed from logged sets.
 * The stored `summary.prs` was always empty; nothing reads it any more, so past workouts are covered too.
 */
import { getExerciseLoadingProfile } from './exerciseLoadingProfile';
import { getExerciseById } from './engine';
import { estimate1RMEpley } from './progression';
import type { Exercise } from './types';

export type LoggedSet = { setIndex: number; weight: number; reps: number; rpe?: number; completedAt: string };
export type LoggedLift = { sessionId: string; exerciseId: string; startedAt: string; sets: LoggedSet[] };
export type ExerciseLookup = (id: string) => Exercise | null | undefined;

export type PersonalBest = {
  sessionId: string; exerciseId: string; exerciseName: string; date: string;
  /** weight: heaviest ever. reps: more reps at a weight already used. strength: better estimated one-rep max. bodyweight_reps: most reps without load. */
  kind: 'weight' | 'reps' | 'strength' | 'bodyweight_reps';
  weight: number; reps: number;
  previous: { weight: number; reps: number };
};

/** Estimates from long sets are unreliable, so they never decide a best or a trend. */
export const MAX_REPS_FOR_ESTIMATE = 12;
/** An estimate has to move by more than rounding noise. */
const MIN_STRENGTH_GAIN = 1.01;

type Measure = 'load' | 'added' | 'reps' | null;
/** Pull-ups and dips without a belt are bodyweight work; with one, only the added kilograms are known. */
function measureOf(exercise: Exercise, sets: LoggedSet[]): Measure {
  const profile = getExerciseLoadingProfile(exercise);
  if (profile.prescriptionType !== 'reps' || profile.loadDisplayMode === 'assisted_bodyweight') return null;
  if (profile.loadDisplayMode === 'bodyweight') return 'reps';
  if (profile.loadDisplayMode === 'added_bodyweight') return sets.every((set) => set.weight === 0) ? 'reps' : 'added';
  return 'load';
}
export const setStrength = (set: Pick<LoggedSet, 'weight' | 'reps'>) =>
  set.weight > 0 && set.reps > 0 && set.reps <= MAX_REPS_FOR_ESTIMATE ? estimate1RMEpley(set.weight, set.reps) : 0;
const strongest = <T extends LoggedSet>(sets: T[]): T | undefined =>
  sets.reduce<T | undefined>((best, set) => (setStrength(set) > (best ? setStrength(best) : 0) ? set : best), undefined);

/** At most one best per exercise per workout. The first workout of an exercise sets the mark, it is not a best. */
export function personalBests(lifts: LoggedLift[], getExercise: ExerciseLookup): PersonalBest[] {
  const history = new Map<string, LoggedSet[]>();
  const bests: PersonalBest[] = [];
  for (const lift of [...lifts].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const exercise = getExercise(lift.exerciseId);
    if (!exercise || !lift.sets.length) continue;
    const past = history.get(lift.exerciseId);
    history.set(lift.exerciseId, [...(past ?? []), ...lift.sets]);
    if (!past) continue;
    const add = (kind: PersonalBest['kind'], set: LoggedSet, previous: LoggedSet) => bests.push({
      sessionId: lift.sessionId, exerciseId: lift.exerciseId, exerciseName: exercise.name, date: lift.startedAt, kind,
      weight: set.weight, reps: set.reps, previous: { weight: previous.weight, reps: previous.reps } });
    const measure = measureOf(exercise, [...past, ...lift.sets]);
    if (measure === 'reps') {
      const most = (sets: LoggedSet[]) => sets.reduce((a, b) => (b.reps > a.reps ? b : a));
      if (most(lift.sets).reps > most(past).reps) add('bodyweight_reps', most(lift.sets), most(past));
      continue;
    }
    if (!measure) continue;
    const heaviest = (sets: LoggedSet[]) => sets.reduce((a, b) => (b.weight > a.weight || b.weight === a.weight && b.reps > a.reps ? b : a));
    const [top, before] = [heaviest(lift.sets), heaviest(past)];
    if (top.weight > before.weight) { add('weight', top, before); continue; }
    if (measure === 'added') continue; // Bodyweight is unknown, so strength cannot be estimated.
    const [now, then] = [strongest(lift.sets), strongest(past)];
    if (now && then && setStrength(now) > setStrength(then) * MIN_STRENGTH_GAIN) {
      const same = past.filter((set) => set.weight === now.weight);
      add(same.length ? 'reps' : 'strength', now, same.length ? heaviest(same) : then);
    }
  }
  return bests;
}

export function bestsBySession(bests: PersonalBest[]): Map<string, PersonalBest[]> {
  const grouped = new Map<string, PersonalBest[]>();
  for (const best of bests) grouped.set(best.sessionId, [...(grouped.get(best.sessionId) ?? []), best]);
  return grouped;
}

/** Bests set since an instant, for the weekly summary. */
export function countBestsSince(lifts: LoggedLift[] | undefined, sinceMs: number): number {
  return personalBests(lifts ?? [], getExerciseById).filter((best) => Date.parse(best.date) >= sinceMs).length;
}

const kg = (value: number) => `${Number(value.toFixed(2))} kg`;
export function describeBest(best: PersonalBest): string {
  if (best.kind === 'bodyweight_reps') return `${best.reps} reps, up from ${best.previous.reps}`;
  if (best.kind === 'reps') return `${kg(best.weight)} × ${best.reps}, up from ${best.previous.reps} reps`;
  return `${kg(best.weight)} × ${best.reps}, up from ${kg(best.previous.weight)} × ${best.previous.reps}`;
}

export type TrendPoint = { date: string; sessionId: string; value: number; weight: number; reps: number };
export type LiftTrend = { exerciseId: string; exerciseName: string; unit: 'kg' | 'reps'; points: TrendPoint[]; best: TrendPoint; change: number };

/**
 * Best of the latest workouts against best of the first ones. Heavy and light days alternate, so
 * comparing two single workouts would show a loss that is only a lighter day.
 */
const TREND_WINDOW = 3;
/** Share of the best estimate below which a workout is left out of the line. */
const TREND_FLOOR = 0.4;
function trendChange(points: TrendPoint[]): number {
  const window = Math.min(TREND_WINDOW, Math.floor(points.length / 2));
  if (window < 1) return 0;
  const top = (part: TrendPoint[]) => Math.max(...part.map((point) => point.value));
  return Math.round((top(points.slice(-window)) - top(points.slice(0, window))) * 10) / 10;
}

/** One point per workout: the estimated one-rep max of its best set, or the most reps for bodyweight work. */
export function liftTrends(lifts: LoggedLift[], getExercise: ExerciseLookup): LiftTrend[] {
  const setsByExercise = new Map<string, LoggedLift[]>();
  for (const lift of [...lifts].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    setsByExercise.set(lift.exerciseId, [...(setsByExercise.get(lift.exerciseId) ?? []), lift]);
  }
  const byExercise = new Map<string, { measure: Measure; points: TrendPoint[] }>();
  for (const [exerciseId, own] of setsByExercise) {
    const exercise = getExercise(exerciseId);
    const measure = exercise ? measureOf(exercise, own.flatMap((lift) => lift.sets)) : null;
    if (measure !== 'load' && measure !== 'reps') continue;
    const points = own.flatMap((lift): TrendPoint[] => {
      const top = measure === 'reps' ? lift.sets.reduce<LoggedSet | undefined>((a, b) => (!a || b.reps > a.reps ? b : a), undefined) : strongest(lift.sets);
      if (!top) return [];
      return [{ date: lift.startedAt, sessionId: lift.sessionId, value: measure === 'reps' ? top.reps : Math.round(setStrength(top) * 10) / 10, weight: top.weight, reps: top.reps }];
    });
    const top = Math.max(...points.map((point) => point.value));
    // A try-out or warm-up only: it says nothing about strength and would flatten the rest of the line.
    const real = measure === 'load' ? points.filter((point) => point.value >= top * TREND_FLOOR) : points;
    if (real.length) byExercise.set(exerciseId, { measure, points: real });
  }
  return [...byExercise].map(([exerciseId, { measure, points }]): LiftTrend => {
    const exercise = getExercise(exerciseId)!;
    return { exerciseId, exerciseName: exercise.name, unit: measure === 'reps' ? 'reps' : 'kg', points,
      best: points.reduce((a, b) => (b.value > a.value ? b : a)), change: trendChange(points) };
  }).sort((a, b) => b.points.length - a.points.length || a.exerciseName.localeCompare(b.exerciseName));
}
