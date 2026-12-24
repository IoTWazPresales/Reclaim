/**
 * React Query cache patches for training session — the only UI-speed layer (not a second authority).
 * Patches must mirror what applySetCompletion writes to the DB.
 */

import type { QueryClient } from '@tanstack/react-query';
import type { TrainingSessionItemRow, TrainingSessionRow, TrainingSetLogRow } from '@/lib/api';
import { mergePerformedSetSlices, type PerformedSetSnapshot } from '@/lib/training/trainingSetCompletionMerge';

export type TrainingSessionQueryData = {
  session: TrainingSessionRow;
  items: TrainingSessionItemRow[];
};

export const trainingSessionQueryKey = (sessionId: string) =>
  ['training:session', sessionId] as const;

export function patchSessionQuery(
  qc: QueryClient,
  sessionId: string,
  updater: (prev: TrainingSessionQueryData) => TrainingSessionQueryData,
): void {
  // A read that started before this change would put the old rows back when it finishes.
  void qc.cancelQueries({ queryKey: trainingSessionQueryKey(sessionId) });
  qc.setQueryData<TrainingSessionQueryData>(trainingSessionQueryKey(sessionId), (prev) => {
    if (!prev) return prev;
    return updater(prev);
  });
}

export function patchSessionItemPerformedInCache(
  qc: QueryClient,
  sessionId: string,
  sessionItemId: string,
  incoming: PerformedSetSnapshot,
): void {
  patchSessionQuery(qc, sessionId, (prev) => ({
    ...prev,
    items: prev.items.map((item) => {
      if (item.id !== sessionItemId) return item;
      const merged = mergePerformedSetSlices(item.performed?.sets ?? [], [incoming]);
      return {
        ...item,
        performed: { sets: merged },
      };
    }),
  }));
}

/** The log row of a set that is still being saved, so an edit finds it at once. Skips have none. */
export function patchSetLogInCache(
  qc: QueryClient,
  sessionItemId: string,
  set: PerformedSetSnapshot & { id: string; exerciseId: string },
): void {
  if (set.reps <= 0) return;
  const key = ['training:set_logs', sessionItemId];
  void qc.cancelQueries({ queryKey: key });
  qc.setQueryData<TrainingSetLogRow[]>(key, (prev) => {
    if (!prev) return prev;
    const row = {
      id: set.id,
      session_item_id: sessionItemId,
      exercise_id: set.exerciseId,
      set_index: set.setIndex,
      weight: set.weight,
      reps: set.reps,
      rpe: set.rpe ?? null,
      completed_at: set.completedAt,
      created_at: set.completedAt,
    } as TrainingSetLogRow;
    return [...prev.filter((log) => log.id !== set.id), row].sort((a, b) => a.set_index - b.set_index);
  });
}

export function patchSessionCursorInCache(
  qc: QueryClient,
  sessionId: string,
  updates: Partial<
    Pick<TrainingSessionRow, 'current_exercise_index' | 'phase' | 'rest_started_at' | 'rest_ends_at'>
  >,
): void {
  patchSessionQuery(qc, sessionId, (prev) => ({
    ...prev,
    session: { ...prev.session, ...updates },
  }));
}
