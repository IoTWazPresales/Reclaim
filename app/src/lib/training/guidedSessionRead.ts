/**
 * Session rows for a guided transition, without waiting for the network when this process already
 * holds them (N-0079).
 *
 * The training session query is patched by every completed set, so a recently updated copy is
 * current. Without one the server is read, and the result is stored so the next step and the phone
 * screen use it. Sets that have not reached the server yet are laid over either source.
 */
import { getTrainingSession } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { loadOfflineQueue } from '@/lib/training/offlineQueue';
import { withQueuedSets } from '@/lib/training/queuedSetMerge';
import { trainingSessionQueryKey, type TrainingSessionQueryData } from '@/lib/training/sessionQueryPatch';
import { logger } from '@/lib/logger';

/** Longer than any planned rest. An older copy is only used when the server cannot be reached. */
export const GUIDED_SESSION_CACHE_MAX_AGE_MS = 15 * 60_000;

export async function readGuidedSession(sessionId: string): Promise<TrainingSessionQueryData> {
  const key = trainingSessionQueryKey(sessionId);
  const cached = queryClient.getQueryData<TrainingSessionQueryData>(key);
  const updatedAt = queryClient.getQueryState(key)?.dataUpdatedAt ?? 0;
  const usable = !!cached && cached.items.length > 0 && !cached.session.ended_at;

  let data: TrainingSessionQueryData;
  if (usable && Date.now() - updatedAt < GUIDED_SESSION_CACHE_MAX_AGE_MS) {
    data = cached;
  } else {
    try {
      data = await getTrainingSession(sessionId);
      queryClient.setQueryData(key, data);
    } catch (e) {
      if (!usable) throw e;
      logger.debug('[GUIDED_READ] server read failed, using the copy on this phone', { sessionId, error: e });
      data = cached;
    }
  }
  return { ...data, items: withQueuedSets(data.items, await loadOfflineQueue()) };
}
