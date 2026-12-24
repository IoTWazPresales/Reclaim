/**
 * Work decided by a Done or Skip tap whose save has not finished (N-0079).
 *
 * The next rest prompt is scheduled before the set is saved. If the save fails or the app is
 * killed in between, the retried tap finds its own record here and saves that exact set under the
 * same id. Deriving the target again would pick the next set instead.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ScheduleGuidedTrainingAfterSetPersistResult } from '@/lib/training/scheduleGuidedTrainingAfterSetPersist';
import { logger } from '@/lib/logger';

const STORE_KEY = '@reclaim/training/guided_action_journal_v1';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type GuidedActionWork = {
  sessionId: string;
  sessionItemId: string;
  exerciseId: string;
  setIndex: number;
  weight: number;
  reps: number;
  completedAt: string;
  setLogId: string;
  /** Set once the next prompts are scheduled, so a retry does not restart the rest. */
  schedule?: ScheduleGuidedTrainingAfterSetPersistResult;
};

let chain: Promise<unknown> = Promise.resolve();
function serialized<T>(run: () => Promise<T>): Promise<T> {
  const next = chain.then(run, run);
  chain = next.catch((e) => {
    if (__DEV__) logger.debug('[GUIDED_JOURNAL] operation failed', e);
  });
  return next;
}

async function readAll(): Promise<Record<string, GuidedActionWork>> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(STORE_KEY)) ?? '{}') as Record<string, GuidedActionWork>;
    return Object.fromEntries(
      Object.entries(parsed ?? {}).filter(([, work]) => Date.now() - Date.parse(work.completedAt) < TTL_MS),
    );
  } catch (e) {
    logger.warn('[GUIDED_JOURNAL] read failed', e);
    return {};
  }
}

export function readGuidedActionWork(actionKey: string): Promise<GuidedActionWork | null> {
  return serialized(async () => (await readAll())[actionKey] ?? null);
}

export function saveGuidedActionWork(actionKey: string, work: GuidedActionWork): Promise<void> {
  return serialized(async () => {
    await AsyncStorage.setItem(STORE_KEY, JSON.stringify({ ...(await readAll()), [actionKey]: work }));
  });
}

export function clearGuidedActionWork(actionKey: string): Promise<void> {
  return serialized(async () => {
    const all = await readAll();
    if (!(actionKey in all)) return;
    delete all[actionKey];
    await AsyncStorage.setItem(STORE_KEY, JSON.stringify(all));
  });
}
