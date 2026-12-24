/**
 * Sets still waiting in the offline queue, laid over items read from the server.
 * A close must count work the server has not received yet. A set the server already has wins.
 */
import type { TrainingSessionItemRow } from '@/lib/api';
import type { OfflineOperation } from '@/lib/training/offlineQueueSchema';
import { mergePerformedSetSlices } from '@/lib/training/trainingSetCompletionMerge';

export function withQueuedSets(
  items: TrainingSessionItemRow[],
  queue: OfflineOperation[],
): TrainingSessionItemRow[] {
  return items.map((item) => {
    const existing = item.performed?.sets ?? [];
    const known = new Set(existing.map((s) => s.setIndex));
    const queued = queue.flatMap((op) =>
      op.type === 'insertSetLog' && op.sessionItemId === item.id && !known.has(op.payload.setIndex)
        ? [{
            setIndex: op.payload.setIndex,
            weight: op.payload.weight,
            reps: op.payload.reps,
            ...(op.payload.rpe !== undefined ? { rpe: op.payload.rpe } : {}),
            completedAt: op.payload.completedAt ?? op.timestamp,
          }]
        : [],
    );
    return queued.length === 0 ? item : { ...item, performed: { sets: mergePerformedSetSlices(existing, queued) } };
  });
}
