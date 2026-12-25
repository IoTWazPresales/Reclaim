/**
 * Canonical persistence for completing one training set (in-app, notification, watch).
 *
 * The set is written to the offline queue first, so closing the app cannot lose it. Then one
 * request saves the log row and performed.sets together. The queue entry is removed when the
 * server has it. Otherwise it stays, under the same id, and the next sync sends it.
 */
import { completeTrainingSet, logTrainingEvent } from '@/data/TrainingRepository';
import { SET_EXERCISE_CHANGED } from '@/lib/training/setSaveErrors';
import { buildSetLogPayload } from '@/lib/training/runtime/payloadBuilder';
import {
  enqueueOperation,
  loadOfflineQueue,
  removeSyncedOperation,
  whileSendingSet,
  type OfflineOperation,
} from '@/lib/training/offlineQueue';
import { isNetworkAvailable } from '@/lib/training/offlineSync';
import { deliverSessionStart } from '@/lib/training/sessionStart';
import { inSessionOrder } from '@/lib/training/sessionWriteQueue';
import { logger } from '@/lib/logger';
import { withSessionItemMutationLock } from './sessionItemMutationLock';

const SAVE_ATTEMPTS = 3;
const SAVE_RETRY_DELAY_MS = 500;

export type ApplySetCompletionInput = {
  sessionId: string;
  sessionItemId: string;
  exerciseId: string;
  setIndex: number;
  weight: number;
  reps: number;
  rpe?: number;
  completedAt?: string;
  /** Keep the id across attempts of the same tap. */
  setLogId?: string;
};

export type ApplySetCompletionResult = {
  wroteOnline: boolean;
  completedAt: string;
  setLogId: string;
};

type QueuedSet = Extract<OfflineOperation, { type: 'insertSetLog' }>;

function report(eventName: string, payload: Record<string, unknown>): void {
  logTrainingEvent(eventName, payload).catch((e) => {
    if (__DEV__) logger.debug('[applySetCompletion] event not logged', { eventName, error: e });
  });
}

/** The queued form of this set as it is now: it can be edited while it waits its turn. */
async function currentOperation(operation: QueuedSet): Promise<QueuedSet> {
  const found = (await loadOfflineQueue()).find((op) => op.type === 'insertSetLog' && op.id === operation.id);
  return (found as QueuedSet | undefined) ?? operation;
}

async function sendWithRetry(operation: QueuedSet): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt++) {
    try {
      await completeTrainingSet({
        id: operation.id,
        sessionItemId: operation.sessionItemId,
        exerciseId: operation.exerciseId,
        setIndex: operation.payload.setIndex,
        weight: operation.payload.weight,
        reps: operation.payload.reps,
        rpe: operation.payload.rpe,
        completedAt: operation.payload.completedAt ?? operation.timestamp,
      });
      return null;
    } catch (e) {
      lastError = e;
      if ((e as { code?: string })?.code === SET_EXERCISE_CHANGED) break;
      if (attempt < SAVE_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, SAVE_RETRY_DELAY_MS));
    }
  }
  return lastError ?? new Error('Set not saved');
}

async function save(operation: QueuedSet, queued: boolean): Promise<boolean> {
  return withSessionItemMutationLock(operation.sessionItemId, async () => {
    if (!(await isNetworkAvailable())) {
      if (!queued) throw new Error('This set could not be saved on the phone or online.');
      report('training_offline_queue_used', { operation: 'insertSetLog' });
      return false;
    }
    // A set cannot arrive before the workout it belongs to.
    if (operation.sessionId && !(await deliverSessionStart(operation.sessionId))) {
      if (!queued) throw new Error('This set could not be saved on the phone or online.');
      return false;
    }
    return whileSendingSet(operation.id, async () => {
      // Sending a set the sync delivered first is harmless: the server keeps one row per id.
      const current = queued ? await currentOperation(operation) : operation;
      const error = await sendWithRetry(current);
      if (error) {
        if (!queued) throw error;
        logger.warn('[applySetCompletion] set stays in the offline queue', {
          sessionItemId: operation.sessionItemId,
          setIndex: operation.payload.setIndex,
          error,
        });
        return false;
      }
      if (queued) {
        await removeSyncedOperation(current).catch((e) => {
          // Sent again by the next sync, which changes nothing.
          logger.warn('[applySetCompletion] saved set is still in the offline queue', e);
        });
      }
      return true;
    });
  });
}

export async function applySetCompletion(input: ApplySetCompletionInput): Promise<ApplySetCompletionResult> {
  const completedAt = input.completedAt ?? new Date().toISOString();
  const payload = buildSetLogPayload(
    input.sessionItemId,
    input.sessionId,
    input.exerciseId,
    input.setIndex,
    input.weight,
    input.reps,
    input.rpe,
    completedAt,
  );
  const operation: QueuedSet = {
    type: 'insertSetLog',
    id: input.setLogId ?? payload.id,
    sessionId: input.sessionId,
    sessionItemId: payload.sessionItemId,
    exerciseId: payload.exerciseId,
    payload: {
      setIndex: payload.setIndex,
      weight: payload.weight,
      reps: payload.reps,
      ...(payload.rpe !== null ? { rpe: payload.rpe } : {}),
      completedAt,
    },
    timestamp: completedAt,
  };

  let queued = true;
  try {
    await enqueueOperation(operation);
  } catch (e) {
    // Storage full: the server is the only place left.
    logger.warn('[applySetCompletion] set could not be stored on the phone first', e);
    queued = false;
  }

  const wroteOnline = await inSessionOrder(input.sessionId, () => save(operation, queued));
  if (wroteOnline) {
    report('training_set_logged', {
      exerciseId: payload.exerciseId,
      setIndex: payload.setIndex,
      weight: payload.weight,
      reps: payload.reps,
      rpe: payload.rpe,
    });
  }
  return { wroteOnline, completedAt, setLogId: operation.id };
}

/** Skip one set: zero weight and reps in performed.sets, no log row. */
export async function applySetSkip(
  input: Omit<ApplySetCompletionInput, 'weight' | 'reps' | 'rpe'>,
): Promise<ApplySetCompletionResult> {
  const result = await applySetCompletion({ ...input, weight: 0, reps: 0 });
  report('training_set_skipped', {
    exerciseId: input.exerciseId,
    sessionId: input.sessionId,
    setIndex: input.setIndex,
  });
  return result;
}
