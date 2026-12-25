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
import { keepOpenSessionsOnPhone, loadLocalSession, type LocalSession } from '@/lib/training/localSessionStore';
import { loadOfflineQueue } from '@/lib/training/offlineQueue';
import { withQueuedSets } from '@/lib/training/queuedSetMerge';
import { trainingSessionQueryKey, type TrainingSessionQueryData } from '@/lib/training/sessionQueryPatch';
import { logger } from '@/lib/logger';

/** Longer than any planned rest. An older copy is only used when the server cannot be reached. */
export const GUIDED_SESSION_CACHE_MAX_AGE_MS = 15 * 60_000;
/** With a copy on the phone, a weak connection must not hold up the workout. */
export const SESSION_READ_TIMEOUT_MS = 6_000;

/**
 * The session as the user left it: the server rows plus work still on this phone. The queue is
 * read on both sides of the request, because a set can be delivered while the request runs.
 */
export async function readSessionWithLocalWork(sessionId: string): Promise<TrainingSessionQueryData> {
  keepOpenSessionsOnPhone(queryClient);
  const before = await loadOfflineQueue();
  const local = await loadLocalSession(sessionId);
  const fromPhone = async (copy: LocalSession): Promise<TrainingSessionQueryData> => ({
    session: copy.session, items: withQueuedSets(copy.items, [...before, ...(await loadOfflineQueue())]),
  });
  // The server cannot know a session whose start is still waiting here.
  if (local && before.some((op) => op.type === 'startSession' && op.id === sessionId)) return fromPhone(local);
  try {
    const data = await (local ? withTimeout(getTrainingSession(sessionId), SESSION_READ_TIMEOUT_MS) : getTrainingSession(sessionId));
    return { ...data, items: withQueuedSets(data.items, [...before, ...(await loadOfflineQueue())]) };
  } catch (e) {
    if (!local) throw e;
    logger.debug('[SESSION_READ] server read failed, using the copy on this phone', { sessionId, error: e });
    return fromPhone(local);
  }
}

/** Opens from the phone at once; the server copy replaces it when it arrives. */
export async function openSession(sessionId: string): Promise<TrainingSessionQueryData> {
  const key = trainingSessionQueryKey(sessionId);
  if (!queryClient.getQueryData(key)) {
    const local = await loadLocalSession(sessionId);
    if (local && !queryClient.getQueryData(key)) {
      queryClient.setQueryData<TrainingSessionQueryData>(key, { session: local.session, items: withQueuedSets(local.items, await loadOfflineQueue()) });
    }
  }
  return readSessionWithLocalWork(sessionId);
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Session read timed out')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export async function readGuidedSession(sessionId: string): Promise<TrainingSessionQueryData> {
  const key = trainingSessionQueryKey(sessionId);
  const cached = queryClient.getQueryData<TrainingSessionQueryData>(key);
  const updatedAt = queryClient.getQueryState(key)?.dataUpdatedAt ?? 0;
  const usable = !!cached && cached.items.length > 0 && !cached.session.ended_at;

  if (!usable || Date.now() - updatedAt >= GUIDED_SESSION_CACHE_MAX_AGE_MS) {
    try {
      const data = await readSessionWithLocalWork(sessionId);
      queryClient.setQueryData(key, data);
      return data;
    } catch (e) {
      if (!usable) throw e;
      logger.debug('[GUIDED_READ] server read failed, using the copy on this phone', { sessionId, error: e });
    }
  }
  return { ...cached, items: withQueuedSets(cached.items, await loadOfflineQueue()) };
}
