/**
 * Canonical persistence for editing an already-logged training set.
 */
import { updateTrainingSetLog } from '@/data/TrainingRepository';
import { mergePerformedSetsIntoSessionItemFromDb } from '@/lib/training/trainingSetCompletionPersistence';
import { enqueueOperation, updateQueuedSet } from '@/lib/training/offlineQueue';
import { isNetworkAvailable } from '@/lib/training/offlineSync';
import { applySetCompletion } from '@/lib/training/applySetCompletion';
import { inSessionOrder } from '@/lib/training/sessionWriteQueue';
import { logger } from '@/lib/logger';

export type ApplySetEditInput = {
  sessionId: string;
  sessionItemId: string;
  exerciseId: string;
  setIndex: number;
  setLogId: string;
  weight: number;
  reps: number;
  rpe?: number;
  completedAt: string;
};

export type ApplySetEditResult = {
  wroteOnline: boolean;
  createdNewLog: boolean;
};

export async function applySetEdit(input: ApplySetEditInput): Promise<ApplySetEditResult> {
  const { setLogId, ...completion } = input;
  if (!setLogId) {
    const { wroteOnline } = await applySetCompletion(completion);
    return { wroteOnline, createdNewLog: true };
  }
  // After the set itself: an edit straight after Done must not arrive before it.
  return inSessionOrder(input.sessionId, async () => ({
    wroteOnline: await saveEdit(input),
    createdNewLog: false,
  }));
}

async function saveEdit(input: ApplySetEditInput): Promise<boolean> {
  const { setLogId, weight, reps, rpe } = input;
  if (await updateQueuedSet(setLogId, { weight, reps, rpe })) return false;

  const edited = { setIndex: input.setIndex, weight, reps, rpe, completedAt: input.completedAt };
  if (await isNetworkAvailable()) {
    try {
      await updateTrainingSetLog(setLogId, { weight, reps, rpe: rpe !== undefined ? rpe : null });
      await mergePerformedSetsIntoSessionItemFromDb(input.sessionItemId, [edited], input.exerciseId);
      return true;
    } catch (e) {
      logger.warn('[applySetEdit] edit stays in the offline queue', { setIndex: input.setIndex, error: e });
    }
  }
  await enqueueOperation({
    type: 'upsertItem',
    sessionId: input.sessionId,
    itemId: input.sessionItemId,
    exerciseId: input.exerciseId,
    payload: { performed: { sets: [edited] }, setLogId },
    timestamp: new Date().toISOString(),
  });
  return false;
}
