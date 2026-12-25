/**
 * Missed-session suggestions (ROUTINE_AUDIT.md, "Missed sessions N-0085").
 *
 * Pure and offer-only: nothing here writes, and started sessions are never inputs to change.
 * A missed session belongs to its own calendar week; last week's is not carried forward because
 * the new week already trains the same muscles.
 */
import { estimateSessionMinutes } from './sessionDurationEstimate';
import type { PlannedExercise, SessionPlan } from './types';

/** Hard sets of one muscle that make a session need a rest day before that muscle is trained hard again. */
export const HARD_SETS_PER_MUSCLE = 4;
/** Existing per-session limit for one muscle (V5-2). */
export const MAX_SETS_PER_MUSCLE = 10;
/** Product limits for added work: a session stays a session. */
export const MAX_ADDED_LIFTS_PER_SESSION = 2;
export const MAX_SETS_WITH_ADDED_WORK = 28;
export const MIN_ADDED_SETS = 2;

export type CatchUpDay = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  label: string;
  /** Started or finished: never moved or changed. */
  done: boolean;
  /** Proposal for the day; null when it cannot be planned. */
  plan: SessionPlan | null;
};
export type DateMove = { dayId: string; label: string; from: string; to: string };
export type SpreadLift = { exerciseId: string; name: string; sets: number; dayId: string; date: string };
export type CatchUpSuggestion = {
  missed: { id: string; date: string; label: string };
  /** Date changes in the order they must be saved (one session per date). Null when no day leaves enough recovery. */
  reschedule: { kind: 'move' | 'swap'; moves: DateMove[] } | null;
  /** Main lifts added to sessions still to come. Null when none fit. */
  spread: SpreadLift[] | null;
};

const MUSCLE_GROUP: Record<string, string> = {
  upper_pectorals: 'chest', lower_pectorals: 'chest', pectorals: 'chest',
  lats: 'back', rhomboids: 'back', middle_traps: 'back',
  anterior_deltoids: 'shoulders', lateral_deltoids: 'shoulders', rear_deltoids: 'shoulders',
  quadriceps: 'quads', hamstrings: 'hamstrings', glutes: 'hamstrings', erector_spinae: 'hamstrings',
};
const muscleOf = (item: PlannedExercise): string => {
  const lead = item.exercise.musclesPrimary[0] ?? item.exerciseId;
  return MUSCLE_GROUP[lead] ?? lead;
};

function muscleSets(plan: SessionPlan | null): Map<string, number> {
  const totals = new Map<string, number>();
  for (const item of plan?.exercises ?? []) totals.set(muscleOf(item), (totals.get(muscleOf(item)) ?? 0) + item.plannedSets.length);
  return totals;
}
const hardMuscles = (plan: SessionPlan | null): Set<string> =>
  new Set([...muscleSets(plan)].filter(([, sets]) => sets >= HARD_SETS_PER_MUSCLE).map(([muscle]) => muscle));

const DAY_MS = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const addDaysYMD = (date: string, days: number) => new Date(at(date) + days * DAY_MS).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) => Math.abs(at(a) - at(b)) / DAY_MS;

/** True when every moved session keeps a rest day from sessions that train the same muscles hard. */
function recovers(days: CatchUpDay[], dates: Map<string, string>): boolean {
  const dateOf = (day: CatchUpDay) => dates.get(day.id) ?? day.date;
  return days.filter((day) => dates.has(day.id)).every((moved) => {
    const hard = hardMuscles(moved.plan);
    return days.every((other) => other.id === moved.id || daysApart(dateOf(moved), dateOf(other)) > 1 ||
      ![...hardMuscles(other.plan)].some((muscle) => hard.has(muscle)));
  });
}

function rescheduleOption(missed: CatchUpDay, days: CatchUpDay[], today: string, weekEnd: string): CatchUpSuggestion['reschedule'] {
  // Other missed sessions keep their past dates and must not block a recovery check.
  const relevant = days.filter((day) => day.id === missed.id || day.done || day.date >= today);
  const taken = new Set(days.map((day) => day.date));
  const free: string[] = [];
  for (let date = today; date <= weekEnd; date = addDaysYMD(date, 1)) if (!taken.has(date)) free.push(date);

  const move = free.find((date) => recovers(relevant, new Map([[missed.id, date]])));
  if (move) return { kind: 'move', moves: [{ dayId: missed.id, label: missed.label, from: missed.date, to: move }] };

  const current = days.find((day) => day.date === today && !day.done);
  if (!current) return null;
  const later = free.find((date) => recovers(relevant, new Map([[missed.id, today], [current.id, date]])));
  if (!later) return null;
  return { kind: 'swap', moves: [
    { dayId: current.id, label: current.label, from: today, to: later },
    { dayId: missed.id, label: missed.label, from: missed.date, to: today },
  ] };
}

function spreadOption(missed: CatchUpDay, days: CatchUpDay[], today: string, weekEnd: string): SpreadLift[] | null {
  const targets = days.filter((day) => !day.done && day.date >= today && day.date <= weekEnd && (day.plan?.exercises.length ?? 0) > 0);
  const lifts = (missed.plan?.exercises ?? []).filter((item) => item.priority === 'primary');
  if (!targets.length || !lifts.length) return null;
  // The muscle with the least work left this week is placed first.
  const active = days.filter((day) => day.done || targets.includes(day));
  const weekly = (item: PlannedExercise) => active.reduce((sum, day) => sum + (muscleSets(day.plan).get(muscleOf(item)) ?? 0), 0);
  const ordered = [...lifts].sort((a, b) => weekly(a) - weekly(b) || a.orderIndex - b.orderIndex);

  const added = new Map<string, SpreadLift[]>(targets.map((day) => [day.id, []]));
  const addedSets = (dayId: string, muscle?: string) => added.get(dayId)!.reduce((sum, lift) => {
    const item = lifts.find((candidate) => candidate.exerciseId === lift.exerciseId)!;
    return muscle === undefined || muscleOf(item) === muscle ? sum + lift.sets : sum;
  }, 0);
  for (const item of ordered) {
    const muscle = muscleOf(item);
    const options = targets.flatMap((day) => {
      const plan = day.plan!;
      if (added.get(day.id)!.length >= MAX_ADDED_LIFTS_PER_SESSION || plan.exercises.some((other) => other.exerciseId === item.exerciseId)) return [];
      const total = plan.exercises.reduce((sum, other) => sum + other.plannedSets.length, 0) + addedSets(day.id);
      const own = (muscleSets(plan).get(muscle) ?? 0) + addedSets(day.id, muscle);
      const sets = Math.min(item.plannedSets.length, MAX_SETS_PER_MUSCLE - own, MAX_SETS_WITH_ADDED_WORK - total);
      if (sets < MIN_ADDED_SETS) return [];
      // A muscle this session already trains hard adds no new recovery clash; otherwise its neighbours must not.
      const trainsAlready = hardMuscles(plan).has(muscle);
      const clash = !trainsAlready && days.some((other) => other.id !== day.id && other.id !== missed.id && (other.done || other.date >= today) &&
        daysApart(day.date, other.date) <= 1 && (hardMuscles(other.plan).has(muscle) || addedSetsSafe(added, other.id, lifts, muscle) > 0));
      return clash ? [] : [{ day, sets, load: added.get(day.id)!.length * 100 + total }];
    }).sort((a, b) => b.sets - a.sets || a.load - b.load || a.day.date.localeCompare(b.day.date));
    const best = options[0];
    if (best) added.get(best.day.id)!.push({ exerciseId: item.exerciseId, name: item.exercise.name, sets: best.sets, dayId: best.day.id, date: best.day.date });
  }
  const result = [...added.values()].flat().sort((a, b) => a.date.localeCompare(b.date));
  return result.length ? result : null;
}

function addedSetsSafe(added: Map<string, SpreadLift[]>, dayId: string, lifts: PlannedExercise[], muscle: string): number {
  return (added.get(dayId) ?? []).filter((lift) => muscleOf(lifts.find((item) => item.exerciseId === lift.exerciseId)!) === muscle)
    .reduce((sum, lift) => sum + lift.sets, 0);
}

/**
 * The next missed session of this week that still has something useful to offer.
 * `days` may include later weeks; they only inform recovery (Sunday next to Monday).
 */
export function suggestCatchUp(input: {
  days: CatchUpDay[];
  today: string;
  /** Monday and Sunday of the current week, YYYY-MM-DD. */
  weekStart: string;
  weekEnd: string;
  /** Missed days the user already answered. */
  resolvedDayIds?: string[];
}): CatchUpSuggestion | null {
  const { days, today, weekStart, weekEnd } = input;
  const resolved = new Set(input.resolvedDayIds ?? []);
  const missed = days.filter((day) => !day.done && day.date >= weekStart && day.date < today && !resolved.has(day.id))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const day of missed) {
    const reschedule = rescheduleOption(day, days, today, weekEnd);
    const spread = spreadOption(day, days, today, weekEnd);
    if (reschedule || spread) return { missed: { id: day.id, date: day.date, label: day.label }, reschedule, spread };
  }
  return null;
}

export type CatchUpWork = { item: PlannedExercise; sets: number; fromLabel: string };

/** A new proposal with the accepted lifts placed after the day's own main lifts. The input plan is not changed. */
export function withCatchUpWork(plan: SessionPlan, work: CatchUpWork[]): SessionPlan {
  const extra = work.filter(({ item }) => !plan.exercises.some((own) => own.exerciseId === item.exerciseId));
  if (!extra.length || !plan.exercises.length) return plan;
  const lastPrimary = plan.exercises.reduce((last, item, index) => (item.priority === 'primary' ? index : last), -1);
  const added = extra.map(({ item, sets, fromLabel }): PlannedExercise => {
    const { warmupSets: _firstExerciseOnly, ...rest } = item;
    return { ...rest, plannedSets: item.plannedSets.slice(0, sets),
      decisionTrace: { ...item.decisionTrace, selectionReason: `Added from your missed ${fromLabel} session.` } };
  });
  const exercises = [...plan.exercises.slice(0, lastPrimary + 1), ...added, ...plan.exercises.slice(lastPrimary + 1)]
    .map((item, orderIndex) => ({ ...item, orderIndex }));
  const estimatedDurationMinutes = estimateSessionMinutes(exercises);
  return { ...plan, exercises, estimatedDurationMinutes, constraints: { ...plan.constraints, timeBudgetMinutes: estimatedDurationMinutes } };
}
