/**
 * One-tap effort after an exercise (ROUTINE_AUDIT.md N-0085, P1). The answer is stored as the
 * final set's RPE through the existing set-edit path; there is no second effort field.
 */
import type { TrainingSessionItemRow } from '@/lib/api';
import { getExerciseLoadingProfile } from './exerciseLoadingProfile';
import { EASY_FINAL_SET_RPE, RPE_SCALE_MAX } from './progression';
import { isExerciseFullyLoggedForItem } from './sessionDerivedState';
import type { Exercise } from './types';

export const EFFORT_OPTIONS = [
  { rpe: EASY_FINAL_SET_RPE, label: 'Easy', hint: '4 or more reps left' },
  { rpe: 8, label: 'About right', hint: 'around 2 reps left' },
  { rpe: RPE_SCALE_MAX, label: 'Nothing left', hint: 'could not do another rep' },
] as const;

/** The question stays with the exercise just finished; older ones are not asked about again. */
export const EFFORT_CHECK_WINDOW_MS = 10 * 60_000;

export type EffortTarget = { itemId: string; exerciseId: string; exerciseName: string; setIndex: number; weight: number; reps: number; completedAt: string };

export function effortCheckTarget(
  items: TrainingSessionItemRow[], getExercise: (id: string) => Exercise | undefined | null, dismissed: ReadonlySet<string>, now: number,
): EffortTarget | null {
  let latest: { at: number; target: EffortTarget | null } | null = null;
  for (const item of items) {
    const exercise = getExercise(item.exercise_id);
    const sets = item.performed?.sets ?? [];
    if (item.skipped || !exercise || !sets.length || !isExerciseFullyLoggedForItem(item)) continue;
    const last = sets.reduce((a, b) => (b.setIndex > a.setIndex ? b : a));
    const finished = Math.max(...sets.map((set) => Date.parse(set.completedAt ?? '')).filter(Number.isFinite));
    if (!Number.isFinite(finished) || latest && latest.at >= finished) continue;
    const asks = last.reps > 0 && last.rpe == null && !!last.completedAt && !dismissed.has(item.id) &&
      getExerciseLoadingProfile(exercise).prescriptionType === 'reps' && now - finished <= EFFORT_CHECK_WINDOW_MS;
    latest = { at: finished, target: asks ? { itemId: item.id, exerciseId: item.exercise_id, exerciseName: exercise.name,
      setIndex: last.setIndex, weight: last.weight, reps: last.reps, completedAt: last.completedAt! } : null };
  }
  return latest?.target ?? null;
}
