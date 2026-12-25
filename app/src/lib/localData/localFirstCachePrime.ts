import type { QueryClient } from '@tanstack/react-query';

import type { Med, TrainingSessionRow, SleepSession } from '@/lib/api';
import {
  buildIntegrationsWithStatusFromStoredMap,
  sortIntegrationsWithStatusForUi,
} from '@/lib/health/integrations';
import { getPreferredIntegration } from '@/lib/health/integrationStore';
import { loadHealthIntegrationSnapshot } from '@/lib/localData/healthIntegrationSnapshotRepository';
import { listLocalSleepSessions } from '@/lib/localData/localSleepRepository';
import { initializeLocalDatabase } from '@/lib/localData/database';
import { loadReadCache, readCacheKeys } from '@/lib/localData/readCacheRepository';
import {
  dedupSleepSessionsByNight,
  pickLatestDedupedSleepRow,
  preferredIntegrationToDbSource,
} from '@/lib/sleep/dedupSleepSessionsByNight';
import { mapDbSleepToHealth } from '@/lib/sleep/mapDbSleepToHealth';
import { keepOpenSessionsOnPhone, listLocalSessions, withLocalSessions } from '@/lib/training/localSessionStore';

function dbRowToLegacyShape(row: SleepSession) {
  const h = mapDbSleepToHealth(row);
  return {
    startTime: h.startTime.toISOString(),
    endTime: h.endTime.toISOString(),
    durationMin: h.durationMinutes ?? 0,
    efficiency: h.efficiency ?? null,
    stages:
      h.stages?.map((seg) => ({
        start: seg.start.toISOString(),
        end: seg.end.toISOString(),
        stage: String(seg.stage ?? 'unknown'),
      })) ?? null,
    metadata: h.metadata as Record<string, unknown> | undefined,
  };
}

/**
 * Seeds React Query from durable SQLite so Dashboard/Sleep can paint last-known state
 * before remote refresh completes.
 */
export async function primeLocalFirstReadCaches(qc: QueryClient, userId: string): Promise<void> {
  const init = await initializeLocalDatabase();
  if (!init.ok) return;

  const snap = await loadHealthIntegrationSnapshot(userId);
  if (snap && Object.keys(snap).length > 0) {
    qc.setQueryData(['health:integrations:status'], snap);
    const fromSnap = buildIntegrationsWithStatusFromStoredMap(snap);
    qc.setQueryData(['health-integrations'], sortIntegrationsWithStatusForUi(fromSnap));
  }

  const prefId = await getPreferredIntegration();
  const preferredSource = preferredIntegrationToDbSource(prefId);

  const rows30 = await listLocalSleepSessions(userId, 30);
  if (rows30.length) {
    const latest = pickLatestDedupedSleepRow(rows30, preferredSource);
    if (latest) {
      qc.setQueryData(['dashboard:lastSleep'], mapDbSleepToHealth(latest));
      qc.setQueryData(['sleep:last'], dbRowToLegacyShape(latest));
    }

    const deduped30 = dedupSleepSessionsByNight(rows30, preferredSource);
    // DB shape for Dashboard/Mood arc; Legacy shape for SleepScreen — never share one key.
    qc.setQueryData(['sleep:sessions:30d'], deduped30);
    qc.setQueryData(
      ['sleep:sessions:30d:ui'],
      deduped30.map((r) => dbRowToLegacyShape(r)),
    );
  }

  const rows7 = await listLocalSleepSessions(userId, 7);
  if (rows7.length) {
    qc.setQueryData(['sleep:sessions:ring'], rows7);
  }

  const cachedMeds = await loadReadCache<Med[]>(userId, readCacheKeys.meds);
  if (cachedMeds && cachedMeds.length > 0) {
    qc.setQueryData(['meds'], cachedMeds);
  }

  keepOpenSessionsOnPhone(qc);
  // Shown at once and read again right away: a copy is never treated as current.
  const show = (key: string[], value: unknown) => {
    if (qc.getQueryData(key) === undefined) qc.setQueryData(key, value, { updatedAt: 1 });
  };
  const cachedTraining = (await loadReadCache<TrainingSessionRow[]>(userId, readCacheKeys.trainingSessions(50)))
    ?? (await loadReadCache<TrainingSessionRow[]>(userId, readCacheKeys.trainingSessions(20)));
  const sessions = withLocalSessions(cachedTraining ?? [], await listLocalSessions(), false);
  if (sessions.length > 0) show(['training:sessions'], sessions);
  for (const [key, cacheKey] of [['training:profile', 'training_profile'], ['training:activeProgram', 'training_active_program']]) {
    const copy = await loadReadCache<{ value: unknown }>(userId, cacheKey);
    if (copy?.value) show([key], copy.value);
  }
}
