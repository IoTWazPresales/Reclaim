// Training Offline Queue - Persist queued ops when network is unavailable; SQLite mirror is canonical for signed-in users.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ASYNC_MIRROR_DOMAIN,
  loadBlobMirrorForUser,
  replaceTrainingOfflineQueueMirror,
} from '@/lib/localData/smallModuleMirrors';
import { initializeLocalDatabase } from '@/lib/localData/database';
import { logger } from '../logger';
import { getSessionUser } from '@/lib/authUser';

import {
  type OfflineOperation,
  isValidOfflineQueuePayload,
} from '@/lib/training/offlineQueueSchema';

export type { OfflineOperation };
export { isValidOfflineQueuePayload };

const QUEUE_KEY = '@reclaim/training/offline_queue';
const BASE_BACKOFF_MS = 5_000;

/** Logged work is never given up: the wait grows to about five minutes and stays there. */
export function isRetryReady(op: OfflineOperation): boolean {
  const count = op.retryCount ?? 0;
  if (!op.lastAttemptAt) return true;
  const elapsed = Date.now() - new Date(op.lastAttemptAt).getTime();
  const backoff = BASE_BACKOFF_MS * Math.pow(2, Math.min(count, 6));
  return elapsed >= backoff;
}

export function markRetryAttempt(op: OfflineOperation): OfflineOperation {
  return { ...op, retryCount: (op.retryCount ?? 0) + 1, lastAttemptAt: new Date().toISOString() };
}

function parseOfflineQueueFromAsyncStorage(raw: string | null): OfflineOperation[] | null {
  if (raw === null || raw === '') return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    if (!isValidOfflineQueuePayload(parsed)) return null;
    return parsed;
  } catch (e) {
    logger.warn('[TRAINING_QUEUE] stored queue is unreadable', e);
    return null;
  }
}

async function alignLegacyAsyncStorage(queue: OfflineOperation[]): Promise<void> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (raw === JSON.stringify(queue)) return;
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

/** False when a later read would not return this queue. */
async function persistOfflineQueue(queue: OfflineOperation[]): Promise<boolean> {
  let stored = false;
  let mirrorFailed = false;
  try {
    const uid = (await getSessionUser())?.id;
    if (uid) {
      await replaceTrainingOfflineQueueMirror(queue);
      stored = true;
    }
  } catch (e) {
    // Reads prefer the localData copy, which is now out of date.
    mirrorFailed = true;
    logger.warn('[TRAINING_QUEUE] localData queue save failed', e);
  }
  try {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    stored = true;
  } catch (error) {
    logger.warn('Failed to save offline queue', error);
  }
  return stored && !mirrorFailed;
}

let turn: Promise<unknown> = Promise.resolve();

function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = turn.then(run);
  turn = next.catch((e) => {
    if (__DEV__) logger.debug('[TRAINING_QUEUE] operation failed', e);
  });
  return next;
}

/**
 * Every change reads the stored queue, edits it and writes it back, one at a time. Two sets logged
 * together, or a set logged during a sync, would otherwise overwrite each other.
 */
function changeQueue(edit: (queue: OfflineOperation[]) => OfflineOperation[]): Promise<void> {
  return inTurn(async () => {
    if (!(await persistOfflineQueue(edit(await readStoredQueue())))) {
      throw new Error('The offline queue could not be saved on this phone.');
    }
  });
}

/**
 * Load offline queue from storage (AsyncStorage + SQLite canonical mirror for signed-in users).
 */
export function loadOfflineQueue(options?: { strict?: boolean }): Promise<OfflineOperation[]> {
  // Reading also repairs the older copy, so it takes its turn with the changes.
  return inTurn(() => readStoredQueue(options));
}

async function readStoredQueue(options?: { strict?: boolean }): Promise<OfflineOperation[]> {
  try {
    const uid = (await getSessionUser())?.id;
    if (uid) {
      const init = await initializeLocalDatabase();
      if (options?.strict && !init.ok) throw new Error('Offline work could not be verified.');
      if (init.ok) {
        const blob = await loadBlobMirrorForUser(ASYNC_MIRROR_DOMAIN.trainingOfflineQueue, uid);
        const raw = await AsyncStorage.getItem(QUEUE_KEY);
        const fromAs = parseOfflineQueueFromAsyncStorage(raw);
        if (options?.strict && ((raw !== null && fromAs === null) || (blob !== null && !isValidOfflineQueuePayload(blob)))) {
          throw new Error('Offline work could not be verified.');
        }

        if (blob !== null && isValidOfflineQueuePayload(blob) && blob.length > 0) {
          await alignLegacyAsyncStorage(blob);
          return blob;
        }

        if (fromAs !== null) {
          await replaceTrainingOfflineQueueMirror(fromAs);
          if (fromAs.length > 0) {
            logger.info('[TRAINING_QUEUE] Migrated legacy AsyncStorage queue to localData', {
              count: fromAs.length,
            });
          }
          await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(fromAs));
          return fromAs;
        }

        return [];
      }
    }
  } catch (e) {
    logger.warn('[TRAINING_QUEUE] canonical queue read failed', e);
    if (options?.strict) throw e;
  }

  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  const fromAs = parseOfflineQueueFromAsyncStorage(raw);
  if (fromAs !== null) return fromAs;

  try {
    const uid = (await getSessionUser())?.id;
    if (!uid) return [];
    const blob = await loadBlobMirrorForUser(ASYNC_MIRROR_DOMAIN.trainingOfflineQueue, uid);
    if (!blob || !isValidOfflineQueuePayload(blob) || blob.length === 0) return [];
    logger.info('[TRAINING_QUEUE] Restored queue from SQLite (fallback path)', {
      count: blob.length,
    });
    await persistOfflineQueue(blob);
    return blob;
  } catch (e) {
    logger.warn('[TRAINING_QUEUE] SQLite queue restore failed', e);
    return [];
  }
}

/** Add an operation. The same set log id is stored once, in its latest form. */
export async function enqueueOperation(operation: OfflineOperation): Promise<void> {
  logger.debug('[TRAINING_QUEUE] enqueue', { type: operation.type, id: getOperationIdForLog(operation) });
  await changeQueue((queue) => [
    ...queue.filter((op) => !(op.type === 'insertSetLog' && operation.type === 'insertSetLog' && op.id === operation.id)),
    operation,
  ]);
}

const identity = (op: OfflineOperation): string => `${op.type}:${getOperationIdForLog(op)}:${op.timestamp}`;

/** What was sent, without the retry fields: an operation edited after sending is a different one. */
const content = (op: OfflineOperation): string => {
  const { retryCount: _retryCount, lastAttemptAt: _lastAttemptAt, ...sent } = op;
  return JSON.stringify(sent);
};

/**
 * The server has this operation as it was sent. A set edited while it was being sent goes on as an
 * edit, because the server ignores a second request with the same log id.
 */
export async function removeSyncedOperation(operation: OfflineOperation): Promise<void> {
  await changeQueue((queue) =>
    queue.flatMap((op): OfflineOperation[] => {
      if (identity(op) !== identity(operation)) return [op];
      if (content(op) === content(operation)) return [];
      if (op.type !== 'insertSetLog') return [op];
      const { setIndex, weight, reps, rpe, completedAt } = op.payload;
      return [{
        type: 'upsertItem',
        sessionId: op.sessionId ?? '',
        itemId: op.sessionItemId,
        exerciseId: op.exerciseId,
        payload: {
          performed: { sets: [{ setIndex, weight, reps, rpe, completedAt: completedAt ?? op.timestamp }] },
          setLogId: op.id,
        },
        timestamp: op.timestamp,
      }];
    }),
  );
}

export async function markOperationAttempt(operation: OfflineOperation): Promise<void> {
  await changeQueue((queue) => queue.map((op) => (identity(op) === identity(operation) ? markRetryAttempt(op) : op)));
}

/** Change a set that has not reached the server. False when it is not in the queue. */
export async function updateQueuedSet(
  setLogId: string,
  values: { weight: number; reps: number; rpe?: number },
): Promise<boolean> {
  let found = false;
  await changeQueue((queue) =>
    queue.map((op) => {
      if (op.type !== 'insertSetLog' || op.id !== setLogId) return op;
      found = true;
      const { rpe: _rpe, ...payload } = op.payload;
      return {
        ...op,
        payload: {
          ...payload,
          weight: values.weight,
          reps: values.reps,
          ...(values.rpe !== undefined ? { rpe: values.rpe } : {}),
        },
      };
    }),
  );
  return found;
}

/** Only for a session the user deleted: its waiting work goes with it. */
export async function dropQueuedWorkForDeletedSession(sessionId: string, itemIds: string[]): Promise<void> {
  const ids = new Set(itemIds);
  await changeQueue((queue) =>
    queue.filter((op) => {
      if (op.type === 'insertSetLog') return !ids.has(op.sessionItemId);
      if (op.type === 'upsertItem') return !ids.has(op.itemId);
      if (op.type === 'finalizeSession') return op.sessionId !== sessionId;
      return op.id !== sessionId;
    }),
  );
}

/** Set logs a completion is sending right now. The sync leaves them alone. */
const sending = new Set<string>();

export function isSetBeingSent(setLogId: string): boolean {
  return sending.has(setLogId);
}

export async function whileSendingSet<T>(setLogId: string, send: () => Promise<T>): Promise<T> {
  sending.add(setLogId);
  try {
    return await send();
  } finally {
    sending.delete(setLogId);
  }
}

function getOperationIdForLog(op: OfflineOperation): string {
  switch (op.type) {
    case 'startSession':
    case 'createSession':
      return op.id;
    case 'upsertItem':
      return op.itemId;
    case 'insertSetLog':
      return op.id;
    case 'finalizeSession':
      return op.sessionId;
  }
}

/** Drop a close that has not reached the server, so the session stays open (reopen). */
export async function dequeueSessionClose(sessionId: string): Promise<void> {
  await changeQueue((queue) => queue.filter((op) => !(op.type === 'finalizeSession' && op.sessionId === sessionId)));
}

/**
 * Get queue size
 */
export async function getQueueSize(): Promise<number> {
  const queue = await loadOfflineQueue();
  return queue.length;
}
