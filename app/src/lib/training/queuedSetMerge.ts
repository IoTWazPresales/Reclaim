/**
 * Work still waiting in the offline queue, laid over items read from the server.
 * A close must count work the server has not received yet. A set the server already has wins over
 * the same set in the queue. A queued edit wins over the server, which still has the old values.
 * Work of an exercise that has been replaced since does not belong to the new one.
 */
import type { TrainingSessionItemRow } from '@/lib/api';
import type { OfflineOperation } from '@/lib/training/offlineQueueSchema';
import { mergePerformedSetSlices, type PerformedSetSnapshot } from '@/lib/training/trainingSetCompletionMerge';

export function withQueuedSets(
  items: TrainingSessionItemRow[],
  queue: OfflineOperation[],
): TrainingSessionItemRow[] {
  return items.map((item) => {
    const existing = item.performed?.sets ?? [];
    const sameExercise = (op: { exerciseId?: string }) => !op.exerciseId || op.exerciseId === item.exercise_id;
    const known = new Set(existing.map((s) => s.setIndex));
    const sets: PerformedSetSnapshot[] = queue.flatMap((op) =>
      op.type === 'insertSetLog' && op.sessionItemId === item.id && sameExercise(op) && !known.has(op.payload.setIndex)
        ? [{
            setIndex: op.payload.setIndex,
            weight: op.payload.weight,
            reps: op.payload.reps,
            ...(op.payload.rpe !== undefined ? { rpe: op.payload.rpe } : {}),
            completedAt: op.payload.completedAt ?? op.timestamp,
          }]
        : [],
    );
    const edits: PerformedSetSnapshot[] = queue.flatMap((op) =>
      op.type === 'upsertItem' && op.itemId === item.id && sameExercise(op) ? (op.payload.performed?.sets ?? []) : [],
    );
    return sets.length + edits.length === 0
      ? item
      : { ...item, performed: { sets: mergePerformedSetSlices(existing, [...sets, ...edits]) } };
  });
}
