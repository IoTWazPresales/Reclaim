// Training Offline Sync - Sync queued operations when network returns
import NetInfo from '@react-native-community/netinfo';
import { logger } from '../logger';
import {
  completeTrainingSet,
  createTrainingSession,
  logTrainingEvent,
  updateTrainingSessionItem,
  updateTrainingSetLog,
} from '../api';
import {
  isRetryReady,
  isSetBeingSent,
  loadOfflineQueue,
  markOperationAttempt,
  removeSyncedOperation,
  type OfflineOperation,
} from './offlineQueue';
import { mergePerformedSetsIntoSessionItemFromDb, type PerformedSetSnapshot } from './trainingSetCompletionPersistence';

let syncOfflineQueueInFlight: Promise<{
  success: number;
  failed: number;
  errors: string[];
}> | null = null;

/**
 * Sync all queued operations to Supabase
 * Returns: { success: number, failed: number, errors: string[] }
 */
export async function syncOfflineQueue(): Promise<{
  success: number;
  failed: number;
  errors: string[];
}> {
  if (syncOfflineQueueInFlight) {
    logger.debug('[TRAINING_QUEUE] sync coalesced to in-flight run');
    return syncOfflineQueueInFlight;
  }

  syncOfflineQueueInFlight = (async () => {
    const queue = await loadOfflineQueue();
    if (queue.length === 0) {
      return { success: 0, failed: 0, errors: [] };
    }

    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    // Sort by timestamp to maintain order
    // A close carries its last set's time, so at equal times the close goes last.
    const sortedQueue = [...queue].sort((a, b) =>
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime() ||
      Number(a.type === 'finalizeSession') - Number(b.type === 'finalizeSession')
    );

    // A session the server does not have yet: its sets, edits and close wait with it.
    const notStarted = new Set<string>();
    const sessionOf = (op: OfflineOperation) => (op.type === 'startSession' || op.type === 'createSession' ? op.id : op.sessionId);

    // Each result is stored at once, so work queued during the sync is never overwritten.
    for (const operation of sortedQueue.sort((a, b) => Number(b.type === 'startSession') - Number(a.type === 'startSession'))) {
      if (operation.type !== 'startSession' && notStarted.has(sessionOf(operation) ?? '')) continue;
      if (!isRetryReady(operation)) {
        if (operation.type === 'startSession') notStarted.add(operation.id);
        continue;
      }
      if (operation.type === 'insertSetLog' && isSetBeingSent(operation.id)) continue;

      try {
        const result = await syncOperation(operation);
        if (result === 'blocked') {
          if (operation.type === 'startSession') notStarted.add(operation.id);
          await markOperationAttempt(operation);
          continue;
        }
        await removeSyncedOperation(operation);
        success++;
      } catch (error: any) {
        failed++;
        errors.push(`${operation.type}: ${error.message || 'Unknown error'}`);
        logger.warn('Failed to sync offline operation', { operation: operation.type, error });
        await markOperationAttempt(operation);
      }
    }

    // Log sync result
    if (success > 0 || failed > 0) {
      logTrainingEvent('training_sync_completed', {
        success,
        failed,
        total: queue.length,
      }).catch((e) => {
        if (__DEV__) logger.debug('[TRAINING_QUEUE] sync event failed', e);
      });
    }

    return { success, failed, errors };
  })();

  try {
    return await syncOfflineQueueInFlight;
  } finally {
    syncOfflineQueueInFlight = null;
  }
}

/**
 * Sync a single operation
 */
type SyncResult = 'success' | 'blocked';

function isUniqueViolation(err: any): boolean {
  if (!err) return false;
  if (err?.code === '23505') return true;
  const message = `${err?.message || ''} ${err?.details || ''}`;
  return /duplicate key value|unique constraint|already exists/i.test(message);
}

async function precheckExistsById(
  operation: OfflineOperation,
  table: string,
  idColumn: string,
  idValue: string,
): Promise<'exists' | 'not_found' | 'blocked'> {
  try {
    const { supabase } = await import('../supabase');
    const { data, error } = await supabase
      .from(table)
      .select(idColumn)
      .eq(idColumn, idValue)
      .maybeSingle();

    if (error) {
      logger.warn('[OFFSYNC_IDEMP] precheck blocked', {
        opId: getOperationId(operation),
        opType: operation.type,
        errorCode: error.code,
        errorMessage: error.message,
      });
      return 'blocked';
    }

    if (data && (data as any)[idColumn]) {
      return 'exists';
    }
    return 'not_found';
  } catch (error: any) {
    logger.warn('[OFFSYNC_IDEMP] precheck blocked', {
      opId: getOperationId(operation),
      opType: operation.type,
      errorCode: error?.code,
      errorMessage: error?.message,
    });
    return 'blocked';
  }
}

async function replayItemChange(operation: Extract<OfflineOperation, { type: 'upsertItem' }>): Promise<SyncResult> {
  const { skipped, performed, setLogId } = operation.payload;
  const sets = (performed?.sets ?? []) as PerformedSetSnapshot[];
  if (skipped !== undefined) await updateTrainingSessionItem(operation.itemId, { skipped });
  if (setLogId && sets.length === 1) {
    const [{ weight, reps, rpe }] = sets;
    await updateTrainingSetLog(setLogId, { weight, reps, rpe: rpe ?? null });
  }
  if (sets.length > 0) await mergePerformedSetsIntoSessionItemFromDb(operation.itemId, sets, operation.exerciseId);
  return 'success';
}

async function syncOperation(operation: OfflineOperation): Promise<SyncResult> {
  switch (operation.type) {
    case 'startSession': {
      const { deliverSessionStart } = await import('@/lib/training/sessionStart');
      return (await deliverSessionStart(operation.id)) ? 'success' : 'blocked';
    }

    case 'createSession':
      {
        const precheck = await precheckExistsById(
          operation,
          'training_sessions',
          'id',
          operation.id,
        );
        if (precheck === 'exists') return 'success';
        if (precheck === 'blocked') return 'blocked';
        try {
          await createTrainingSession({
            id: operation.id,
            mode: operation.payload.mode,
            goals: operation.payload.goals,
            startedAt: operation.payload.startedAt,
          });
        } catch (error: any) {
          if (isUniqueViolation(error)) {
            logger.warn('[OFFSYNC_IDEMP] duplicate createSession treated as success', {
              opId: operation.id,
              opType: operation.type,
              errorCode: error?.code,
              errorMessage: error?.message,
            });
            return 'success';
          }
          throw error;
        }
      }
      return 'success';

    // An edit. Merged, because the server may have sets logged after it was queued.
    case 'upsertItem':
      return replayItemChange(operation);

    // Safe to repeat: the server keeps the first row with this id.
    case 'insertSetLog':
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
      return 'success';

    case 'finalizeSession': {
      const { replayQueuedClose } = await import('@/lib/training/closeTrainingSession');
      await replayQueuedClose(operation);
      return 'success';
    }

    default:
      throw new Error(`Unknown operation type: ${(operation as any).type}`);
  }
}

/**
 * Get unique ID for an operation (for dequeueing)
 */
function getOperationId(operation: OfflineOperation): string {
  switch (operation.type) {
    case 'startSession':
    case 'createSession':
      return operation.id;
    case 'upsertItem':
      return operation.itemId;
    case 'insertSetLog':
      return operation.id;
    case 'finalizeSession':
      return operation.sessionId;
    default:
      return `${(operation as any).type}_${Date.now()}`;
  }
}

/**
 * Whether the phone has a connection, from the system. It does not prove the server is reachable:
 * a write that then fails stays in the offline queue.
 */
export async function isNetworkAvailable(): Promise<boolean> {
  try {
    return (await NetInfo.fetch()).isConnected !== false;
  } catch (e) {
    logger.warn('[TRAINING_QUEUE] connection state unavailable, trying the server', e);
    return true;
  }
}

/** Calls back with the current state and on every change. */
export function subscribeNetworkAvailable(listener: (available: boolean) => void): () => void {
  return NetInfo.addEventListener((state) => listener(state.isConnected !== false));
}

export { invalidateQueriesAfterTrainingOfflineReplay } from '@/lib/sync/postReplayQueryInvalidation';

/**
 * Replay queued training writes and invalidate session caches when any succeed.
 * Use this instead of bare syncOfflineQueue() at UI/sync entry points.
 */
export async function replayTrainingOfflineQueueAndRefreshUI(): Promise<{
  success: number;
  failed: number;
  errors: string[];
}> {
  const result = await syncOfflineQueue();
  if (result.success > 0) {
    const { queryClient } = await import('@/lib/queryClient');
    const { invalidateQueriesAfterTrainingOfflineReplay } = await import(
      '@/lib/sync/postReplayQueryInvalidation'
    );
    await invalidateQueriesAfterTrainingOfflineReplay(queryClient, result.success);
  }
  return result;
}
