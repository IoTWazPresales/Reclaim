/** Canonical history for candidate exercises. Absence and retrieval failure stay distinct. */
import type { UserState, TrainingProfileSnapshot, PerformanceHistoryStatus } from './types';
import catalog from './catalog/exercises.v1.json';
import { logger } from '@/lib/logger';
import { PERFORMANCE_HISTORY_SOURCE } from './performanceHistory';
import { HISTORY_SESSIONS_PER_EXERCISE } from './progression';

export { TRAINING_PERF_SEED_EXERCISE_IDS } from './trainingProgramPerformanceSeedIds';
export type LastSessionPerformanceMap = NonNullable<UserState['lastSessionPerformance']>;
export type RecentSessionPerformanceMap = NonNullable<UserState['recentSessionPerformance']>;
export type TrainingPerformanceSeed = PerformanceHistoryStatus & {
  performanceHistory: PerformanceHistoryStatus;
  lastSessionPerformance: LastSessionPerformanceMap;
  recentSessionPerformance: RecentSessionPerformanceMap;
};

/** N-0078: one failed read must not reset loads to baselines. First try, then these waits. */
export const HISTORY_RETRY_DELAYS_MS = [400, 1200, 3000] as const;
const ATTEMPT_TIMEOUT_MS = 10_000;
const SEED_CACHE_KEY = 'training_perf_seed';

export type LoadTrainingPerformanceSeedOptions = {
  /** The session on screen never counts as finished work. */
  activeSessionId?: string | null;
  retryDelaysMs?: readonly number[];
};

function seedFrom(status: PerformanceHistoryStatus['status'], requestedExerciseIds: string[], recent: RecentSessionPerformanceMap = {}): TrainingPerformanceSeed {
  const performanceHistory = { source: PERFORMANCE_HISTORY_SOURCE, status, requestedExerciseIds };
  const last = Object.fromEntries(Object.entries(recent).filter(([, sessions]) => sessions.length).map(([id, sessions]) => [id, sessions[0]]));
  return { ...performanceHistory, performanceHistory, lastSessionPerformance: last, recentSessionPerformance: recent };
}

const statusOf = (recent: RecentSessionPerformanceMap) =>
  Object.values(recent).some(sessions => sessions.length) ? 'available' as const : 'missing' as const;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Training history read timed out')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function fetchWithRetry(exerciseIds: string[], options: LoadTrainingPerformanceSeedOptions): Promise<RecentSessionPerformanceMap> {
  const delays = options.retryDelaysMs ?? HISTORY_RETRY_DELAYS_MS;
  const { getRecentExercisePerformances } = await import('../api');
  for (let attempt = 0; ; attempt++) {
    try {
      // N-0074: deep enough for the benchmark window and the follower miss streak.
      return await withTimeout(getRecentExercisePerformances(exerciseIds, HISTORY_SESSIONS_PER_EXERCISE, { activeSessionId: options.activeSessionId }), ATTEMPT_TIMEOUT_MS);
    } catch (error) {
      if (attempt >= delays.length) throw error;
      logger.debug('[performance seed] history read failed, retrying', { attempt: attempt + 1, error });
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}

type CachedSeed = { requestedExerciseIds: string[]; recent: RecentSessionPerformanceMap };

/** The saved sign-in, so the cache is readable offline and after the access token expired. */
async function cacheOwner(): Promise<string | null> {
  const { readPersistedSession } = await import('../supabase');
  return (await readPersistedSession())?.user.id ?? null;
}

async function saveSeed(cached: CachedSeed): Promise<void> {
  try {
    const userId = await cacheOwner();
    if (!userId) return;
    const { saveReadCache } = await import('../localData/readCacheRepository');
    await saveReadCache(userId, SEED_CACHE_KEY, cached);
  } catch (error) {
    logger.debug('[performance seed] cache write failed', error);
  }
}

async function loadSavedSeed(exerciseIds: string[]): Promise<RecentSessionPerformanceMap | null> {
  try {
    const userId = await cacheOwner();
    if (!userId) return null;
    const { loadReadCache } = await import('../localData/readCacheRepository');
    const cached = await loadReadCache<CachedSeed>(userId, SEED_CACHE_KEY);
    // An exercise outside the saved read has unknown history, not absent history.
    if (!cached || !exerciseIds.every(id => cached.requestedExerciseIds.includes(id))) return null;
    return Object.fromEntries(Object.entries(cached.recent).filter(([id]) => exerciseIds.includes(id)));
  } catch (error) {
    logger.debug('[performance seed] cache read failed', error);
    return null;
  }
}

/** Default covers every catalogue candidate; callers can supply planned/candidate IDs. */
export async function loadTrainingPerformanceSeed(
  exerciseIds: string[] = catalog.map(exercise => exercise.id),
  options: LoadTrainingPerformanceSeedOptions = {},
): Promise<TrainingPerformanceSeed> {
  const requestedExerciseIds = [...new Set(exerciseIds)].sort();
  // N-0076 B4: every planning caller loads history here, so the user's equipment steps apply before any build.
  try {
    const { getUserSettings } = await import('../userSettings');
    await getUserSettings();
  } catch (error) {
    if (__DEV__) logger.debug('[performance seed] equipment steps unavailable; defaults apply', error);
  }
  if (!requestedExerciseIds.length) return seedFrom('missing', requestedExerciseIds);
  try {
    const recent = await fetchWithRetry(requestedExerciseIds, options);
    // Only the full read is kept: a single-exercise read must not replace it.
    if (requestedExerciseIds.length === catalog.length) await saveSeed({ requestedExerciseIds, recent });
    return seedFrom(statusOf(recent), requestedExerciseIds, recent);
  } catch (error) {
    const saved = await loadSavedSeed(requestedExerciseIds);
    logger.warn('[performance seed] history read failed', { usingSavedHistory: saved != null, error });
    return saved ? seedFrom(statusOf(saved), requestedExerciseIds, saved) : seedFrom('unavailable', requestedExerciseIds);
  }
}

/** Compatibility map API; planning callers must use the status-carrying seed. */
export async function loadLastSessionPerformanceSeed(options?: LoadTrainingPerformanceSeedOptions): Promise<LastSessionPerformanceMap> {
  const seed = await loadTrainingPerformanceSeed(undefined, options);
  if (seed.status === 'unavailable') throw new Error('Training performance history unavailable');
  return seed.lastSessionPerformance;
}

/** Clear stale snapshot history even when fresh history is absent or unavailable. */
export function withTrainingPerformanceSeed(profile: TrainingProfileSnapshot, seed: TrainingPerformanceSeed | undefined): TrainingProfileSnapshot {
  return {
    ...profile,
    performanceHistory: seed?.performanceHistory ?? { source: PERFORMANCE_HISTORY_SOURCE, status: 'unavailable', requestedExerciseIds: [] },
    lastSessionPerformance: seed?.lastSessionPerformance ?? {},
    recentSessionPerformance: seed?.recentSessionPerformance ?? {},
  };
}
