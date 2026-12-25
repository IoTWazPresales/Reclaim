/**
 * Session close authority — durable ended_at first, enrichment second.
 * All Finish / last-set / stale Discard / Wear last-set paths should use this.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTrainingSession, updateTrainingSession, type TrainingSessionItemRow } from '@/lib/api';
import { logTrainingEvent } from '@/data/TrainingRepository';
import { computeSessionSummaryFromItems } from '@/lib/training/sessionDerivedState';
import {
  healthConnectGetActiveEnergyForSessionWindow,
  mergeHealthConnectActiveEnergyIntoTrainingSummary,
} from '@/lib/health/healthConnectService';
import { scheduleSessionCalorieReread } from '@/lib/training/sessionCalorieReread';
import { persistSessionCalorieSummary } from '@/lib/training/sessionCalorieRereadRunner';
import {
  consumeOpenTrainingSessionStart,
  writeTrainingExerciseSessionToHealthConnect,
} from '@/lib/health/exerciseSessionWriter';
import { enqueueOperation, loadOfflineQueue, type OfflineOperation } from '@/lib/training/offlineQueue';
import {
  TRAINING_SESSION_BUFFER_WRITES_ENABLED,
  flushBufferedSessionWrites,
} from '@/lib/training/sessionWriteBuffer';
import { clearSessionActivity } from '@/lib/training/sessionActivityStore';
import { noteSessionClosed } from '@/lib/training/sessionCloseSignal';
import { forgetLocalSession, markLocalSessionEnded } from '@/lib/training/localSessionStore';
import { withQueuedSets } from '@/lib/training/queuedSetMerge';
import { deliverSessionStart } from '@/lib/training/sessionStart';
import { logger } from '@/lib/logger';
import {
  clearTrainingIntentsForSession,
  clearTrainingPromptIntentsForSession,
  scheduleTrainingStaleSessionCheck,
} from '@/lib/notifications/trainingNotificationScheduler';
import { reconcileNotifications } from '@/lib/notifications/NotificationScheduler';
import { buildNotificationWorkChain } from '@/lib/training/trainingSessionProgression';
import { getStaleSessionThresholdMs } from '@/lib/training/sessionUiConstants';

const PENDING_CLOSE_KEY = '@reclaim/training/pending_close_v1';
/** Bound every network/native await on the durable-close path. */
export const CLOSE_PHASE1_TIMEOUT_MS = 10_000;

export type CloseTrainingSessionInput = {
  sessionId: string;
  items?: TrainingSessionItemRow[];
  startedAt?: string | null;
  existingSummary?: Record<string, unknown> | null;
  flushWriteBuffer?: boolean;
  /** A run writes a running ExerciseSession and the stored route. Strength stays the default. */
  run?: boolean;
  /**
   * When the session actually ended (ISO). Default: now. Abandoned-session auto-close
   * passes the last logged activity so ended_at, durationMinutes and the Health Connect
   * window describe the workout, not the moment the app noticed it was left open.
   */
  endedAt?: string;
  /** Closed because logging stopped: `endedAt` is the last set and "now" is never written. */
  idle?: boolean;
};

export type CloseTrainingSessionResult = {
  endedAt: string;
  wroteOnline: boolean;
  summary: Record<string, unknown>;
  bufferFlushFailed?: number;
  pendingClose: boolean;
};

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readPendingCloseMap(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_CLOSE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    logger.warn('[closeTrainingSession] pending-close read failed', e);
    return {};
  }
}

async function writePendingCloseMap(map: Record<string, string>): Promise<void> {
  await AsyncStorage.setItem(PENDING_CLOSE_KEY, JSON.stringify(map));
}

/** Local + queue marker so auto-resume cannot resurrect a session we already closed. */
export async function markSessionPendingClose(sessionId: string, endedAt: string): Promise<void> {
  const map = await readPendingCloseMap();
  map[sessionId] = endedAt;
  await writePendingCloseMap(map);
}

export async function clearSessionPendingClose(sessionId: string): Promise<void> {
  const map = await readPendingCloseMap();
  if (!(sessionId in map)) return;
  delete map[sessionId];
  await writePendingCloseMap(map);
}

export async function hasPendingClose(sessionId: string): Promise<boolean> {
  const map = await readPendingCloseMap();
  if (map[sessionId]) return true;
  try {
    const queue = await loadOfflineQueue();
    return queue.some((op) => op.type === 'finalizeSession' && op.sessionId === sessionId);
  } catch (e) {
    logger.warn('[closeTrainingSession] pending-close queue read failed', e);
    return false;
  }
}

/** True when every non-skipped exercise has no pending planned sets left. */
export function isSessionWorkComplete(items: TrainingSessionItemRow[]): boolean {
  return buildNotificationWorkChain(items).sessionComplete;
}

/** Logged work: a skipped set is stored with 0 reps and is not a set. */
export function hasLoggedSet(items: TrainingSessionItemRow[]): boolean {
  return items.some((item) => (item.performed?.sets ?? []).some((set) => set.reps > 0));
}

export function buildMinimalSummary(
  items: TrainingSessionItemRow[],
  startedAt: string | null,
  endedAt: string,
  existingSummary?: Record<string, unknown> | null,
  isRun = false,
): Record<string, unknown> {
  const sessionSummary = computeSessionSummaryFromItems(items, startedAt, endedAt);
  const exercisesCompleted = items.filter(
    (i) => !i.skipped && (i.performed?.sets?.length ?? 0) > 0,
  ).length;
  const exercisesSkipped = items.filter((i) => i.skipped).length;
  const { discarded: _discarded, closedWithoutItems: _withoutItems, ...kept } = existingSummary ?? {};
  return {
    ...kept,
    durationMinutes: Math.round(sessionSummary.elapsedSeconds / 60),
    exercisesCompleted,
    exercisesSkipped,
    totalVolume: sessionSummary.totalVolume,
    totalSets: sessionSummary.totalSets,
    prs: Array.isArray((existingSummary as { prs?: unknown })?.prs)
      ? (existingSummary as { prs: unknown[] }).prs
      : [],
    ...(!isRun && !hasLoggedSet(items) ? { discarded: true } : {}),
  };
}

/** Items as the user left them: server rows plus sets still waiting in the offline queue. */
async function includeQueuedSets(
  items: TrainingSessionItemRow[],
  queuedBeforeRead: OfflineOperation[] = [],
): Promise<TrainingSessionItemRow[]> {
  try {
    // A set delivered while the items were being read is in neither the rows nor the queue now.
    return withQueuedSets(items, [...queuedBeforeRead, ...(await loadOfflineQueue())]);
  } catch (e) {
    logger.warn('[closeTrainingSession] queued sets unavailable for the summary', e);
    return items;
  }
}

/** The copy only feeds screens; the close itself is already durable. */
async function updateLocalCopy(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (e) {
    logger.warn('[closeTrainingSession] local session copy not updated', e);
  }
}

/** The close is durable (online or queued): the idle clock for this session is done. */
async function forgetSessionActivity(sessionId: string): Promise<void> {
  try {
    await clearSessionActivity(sessionId);
  } catch (e) {
    logger.warn('[closeTrainingSession] activity clear failed', e);
  }
}

/**
 * Phase 2 — best-effort HC / energy enrichment. Never blocks durable close.
 */
export async function enrichClosedSessionInBackground(args: {
  sessionId: string;
  startedAt: string | null;
  endedAt: string;
  summary: Record<string, unknown>;
  run?: boolean;
}): Promise<void> {
  try {
    const sessionStartIso = args.startedAt ?? consumeOpenTrainingSessionStart();
    let hcSessionExtras: Record<string, unknown> = {};
    if (sessionStartIso) {
      const route = args.run
        ? await import('@/lib/training/runSession').then((mod) =>
            mod.loadFinishedRunRoute(args.sessionId, args.endedAt),
          )
        : [];
      const hcWrite = await withTimeout(
        writeTrainingExerciseSessionToHealthConnect(sessionStartIso, args.endedAt, {
          exercise: args.run ? 'running' : 'strength',
          route,
          clientRecordId: args.sessionId,
        }),
        CLOSE_PHASE1_TIMEOUT_MS,
        'hcWrite',
      ).catch((e) => {
        if (__DEV__) logger.debug('[closeTrainingSession] HC write skipped', e);
        return { wrote: false as const };
      });
      if (hcWrite && 'wrote' in hcWrite && hcWrite.wrote) {
        hcSessionExtras = {
          exerciseSessionWritten: true,
          ...(hcWrite.activeCaloriesKcal != null ? { activeCaloriesKcal: hcWrite.activeCaloriesKcal } : {}),
          ...(hcWrite.avgHeartRateBpm != null ? { avgHeartRateBpm: hcWrite.avgHeartRateBpm } : {}),
        };
      }
    }

    const energyExtras = await withTimeout(
      mergeHealthConnectActiveEnergyIntoTrainingSummary(sessionStartIso ?? args.startedAt, args.endedAt, {
        ...args.summary,
        ...hcSessionExtras,
      }),
      CLOSE_PHASE1_TIMEOUT_MS,
      'hcEnergy',
    ).catch((e) => {
      if (__DEV__) logger.debug('[closeTrainingSession] HC energy merge skipped', e);
      return args.summary;
    });

    const rereadStart = sessionStartIso ?? args.startedAt;
    const summaryToStore = rereadStart
      ? { ...energyExtras, energyRereadPending: true }
      : energyExtras;

    await withTimeout(
      persistSessionCalorieSummary(args.sessionId, summaryToStore),
      CLOSE_PHASE1_TIMEOUT_MS,
      'summaryEnrich',
    ).catch((e) => {
      if (__DEV__) logger.debug('[closeTrainingSession] enrich update skipped', e);
    });

    if (rereadStart) {
      scheduleSessionCalorieReread({
        window: { start: rereadStart, end: args.endedAt },
        read: () => healthConnectGetActiveEnergyForSessionWindow(rereadStart, args.endedAt),
        loadSummary: async () => {
          const loaded = await getTrainingSession(args.sessionId);
          const summary = loaded.session.summary;
          return summary && typeof summary === 'object' && !Array.isArray(summary) ? summary : {};
        },
        saveSummary: (summary) => persistSessionCalorieSummary(args.sessionId, summary),
      });
    }
  } catch (e) {
    if (__DEV__) logger.debug('[closeTrainingSession] enrich failed', e);
  }
}

/**
 * Close timestamp: the caller's endedAt when it is a valid instant that is not in the
 * future and not before started_at; otherwise now. Exported for unit tests.
 */
export function resolveCloseEndedAt(
  requested: string | undefined,
  startedAt: string | null,
  nowMs: number = Date.now(),
): string {
  if (typeof requested === 'string' && requested.length > 0) {
    const ms = new Date(requested).getTime();
    const startedMs = startedAt ? new Date(startedAt).getTime() : Number.NaN;
    const notBeforeStart = !Number.isFinite(startedMs) || ms >= startedMs;
    if (Number.isFinite(ms) && ms <= nowMs && notBeforeStart) {
      return new Date(ms).toISOString();
    }
    logger.warn('[closeTrainingSession] ignoring invalid endedAt override', { requested, startedAt });
  }
  return new Date(nowMs).toISOString();
}

/**
 * Close timestamp for an idle session: the last set, or the start when nothing was logged.
 * Never now, because that would be later than the last set. Exported for unit tests.
 */
export function resolveIdleEndedAt(lastSetAt: string | undefined, startedAt: string | null): string {
  const last = lastSetAt ? Date.parse(lastSetAt) : Number.NaN;
  const started = startedAt ? Date.parse(startedAt) : Number.NaN;
  if (Number.isFinite(last) && !(last < started)) return new Date(last).toISOString();
  if (Number.isFinite(started)) return new Date(started).toISOString();
  throw new Error('An idle close needs the last set time or the session start.');
}

/** Queued closes are written later; the calorie read for them is retried from History. */
function queuedSummary(summary: Record<string, unknown>): Record<string, unknown> {
  return summary.discarded === true ? summary : { ...summary, energyRereadPending: true };
}

/**
 * Durable session close (Phase 1). Writes ended_at before any HC work.
 */
export async function closeTrainingSession(
  input: CloseTrainingSessionInput,
): Promise<CloseTrainingSessionResult> {
  const endedAt = input.idle
    ? resolveIdleEndedAt(input.endedAt, input.startedAt ?? null)
    : resolveCloseEndedAt(input.endedAt, input.startedAt ?? null);
  // Mark pending before any network so auto-resume cannot resurrect on load failure.
  await markSessionPendingClose(input.sessionId, endedAt);

  let items = input.items;
  let startedAt = input.startedAt ?? null;
  let isRun = input.run === true;
  let queuedBeforeRead: OfflineOperation[] = [];

  if (!items) {
    try {
      queuedBeforeRead = await loadOfflineQueue();
      const loaded = await withTimeout(
        getTrainingSession(input.sessionId),
        CLOSE_PHASE1_TIMEOUT_MS,
        'getTrainingSession',
      );
      items = loaded.items;
      startedAt = loaded.session.started_at;
      if (loaded.session.decision_trace?.run === true) isRun = true;
      if (loaded.session.ended_at) {
        // Another path closed it first; its ended_at stands.
        await clearSessionPendingClose(input.sessionId);
        await forgetSessionActivity(input.sessionId);
        await clearTrainingIntentsForSession(input.sessionId).catch((e) => {
          logger.warn('[closeTrainingSession] intent clear failed', e);
        });
        return {
          endedAt: loaded.session.ended_at,
          wroteOnline: true,
          summary: loaded.session.summary ?? {},
          pendingClose: false,
        };
      }
    } catch (e) {
      logger.warn('[closeTrainingSession] load failed — enqueue minimal close', e);
      const summary = {
        ...(input.existingSummary ?? {}),
        durationMinutes: 0,
        exercisesCompleted: 0,
        exercisesSkipped: 0,
        totalVolume: 0,
        totalSets: 0,
        closedWithoutItems: true,
      };
      await enqueueOperation({
        type: 'finalizeSession',
        sessionId: input.sessionId,
        payload: { endedAt, summary },
        timestamp: endedAt,
      });
      await forgetSessionActivity(input.sessionId);
      try {
        // Load failed — still clear prompts + FGS; keep/re-arm stale until queue syncs ended_at.
        await clearTrainingPromptIntentsForSession(input.sessionId);
        try {
          const { stopGuidedSessionFgs } = await import('@/lib/training/guidedSessionFgs');
          await stopGuidedSessionFgs(`close_pending:${input.sessionId}`);
        } catch (fgsError) {
          logger.warn('[closeTrainingSession] FGS stop failed', fgsError);
        }
        await scheduleTrainingStaleSessionCheck(input.sessionId, getStaleSessionThresholdMs(), {
          deferReconcile: true,
        });
        await reconcileNotifications();
      } catch (err) {
        logger.warn('[closeTrainingSession] intent clear failed', err);
      }
      return {
        endedAt,
        wroteOnline: false,
        summary,
        pendingClose: true,
      };
    }
  }

  let bufferFlushFailed = 0;
  if (input.flushWriteBuffer !== false && TRAINING_SESSION_BUFFER_WRITES_ENABLED) {
    try {
      const flushResult = await withTimeout(
        flushBufferedSessionWrites(input.sessionId),
        CLOSE_PHASE1_TIMEOUT_MS,
        'flushBuffer',
      );
      bufferFlushFailed = flushResult.failed;
    } catch (e) {
      logger.warn('[closeTrainingSession] buffer flush timed out / failed', e);
      bufferFlushFailed = 1;
    }
  }

  const summary = buildMinimalSummary(
    await includeQueuedSets(items, queuedBeforeRead),
    startedAt,
    endedAt,
    input.existingSummary,
    isRun,
  );
  const discarded = summary.discarded === true;

  let wroteOnline = false;
  try {
    await withTimeout(
      deliverSessionStart(input.sessionId).then((started) => {
        if (!started) throw new Error('The session has not been sent yet.');
        return updateTrainingSession(input.sessionId, { endedAt, summary });
      }),
      CLOSE_PHASE1_TIMEOUT_MS,
      'updateTrainingSession',
    );
    wroteOnline = true;
    await clearSessionPendingClose(input.sessionId);
    await updateLocalCopy(() => forgetLocalSession(input.sessionId));
    logTrainingEvent('training_session_completed', {
      sessionId: input.sessionId,
      durationMinutes: summary.durationMinutes,
      prsCount: 0,
      exercisesCompleted: summary.exercisesCompleted,
      exercisesSkipped: summary.exercisesSkipped,
      totalVolume: summary.totalVolume,
    }).catch((e) => {
      if (__DEV__) logger.debug('[closeTrainingSession]', e);
    });
  } catch (e) {
    logger.warn('[closeTrainingSession] online close failed — enqueue finalizeSession', e);
    await updateLocalCopy(() => markLocalSessionEnded(input.sessionId, endedAt));
    await enqueueOperation({
      type: 'finalizeSession',
      sessionId: input.sessionId,
      payload: { endedAt, summary: queuedSummary(summary) },
      timestamp: endedAt,
    });
  }
  await forgetSessionActivity(input.sessionId);
  noteSessionClosed(input.sessionId);

  try {
    if (wroteOnline) {
      // Close stuck — drop prompts + stale + FGS.
      await clearTrainingIntentsForSession(input.sessionId);
    } else {
      // Pending close in queue — clear live prompts/FGS but keep stale safety net.
      await clearTrainingPromptIntentsForSession(input.sessionId);
      try {
        const { stopGuidedSessionFgs } = await import('@/lib/training/guidedSessionFgs');
        await stopGuidedSessionFgs(`close_pending:${input.sessionId}`);
      } catch (fgsError) {
        logger.warn('[closeTrainingSession] FGS stop failed', fgsError);
      }
      await scheduleTrainingStaleSessionCheck(input.sessionId, getStaleSessionThresholdMs(), {
        deferReconcile: true,
      });
    }
    await reconcileNotifications();
  } catch (err) {
    logger.warn('[closeTrainingSession] intent clear failed', err);
  }

  // Phase 2 — do not await. A session with no logged set is not a workout for Health Connect.
  if (discarded) {
    consumeOpenTrainingSessionStart();
  } else {
    void enrichClosedSessionInBackground({
      sessionId: input.sessionId,
      startedAt,
      endedAt,
      summary,
      run: isRun,
    });
  }

  return {
    endedAt,
    wroteOnline,
    summary,
    bufferFlushFailed: bufferFlushFailed > 0 ? bufferFlushFailed : undefined,
    pendingClose: !wroteOnline,
  };
}

/**
 * Replay of a queued close. A close queued without its items (the session could not be loaded)
 * gets its summary now, so real sets are counted and an empty session is discarded.
 */
export async function replayQueuedClose(operation: {
  sessionId: string;
  payload: { endedAt: string; summary: any };
}): Promise<void> {
  const { sessionId, payload } = operation;
  let summary = (payload.summary ?? {}) as Record<string, unknown>;
  let enrich: Parameters<typeof enrichClosedSessionInBackground>[0] | null = null;
  if (summary.closedWithoutItems === true) {
    const queuedBeforeRead = await loadOfflineQueue();
    const loaded = await getTrainingSession(sessionId);
    if (loaded.session.ended_at) {
      await clearSessionPendingClose(sessionId);
      return;
    }
    const run = loaded.session.decision_trace?.run === true;
    const startedAt = loaded.session.started_at;
    summary = queuedSummary(
      buildMinimalSummary(await includeQueuedSets(loaded.items, queuedBeforeRead), startedAt, payload.endedAt, summary, run),
    );
    if (summary.discarded !== true) {
      enrich = { sessionId, startedAt, endedAt: payload.endedAt, summary, run };
    }
  }
  await updateTrainingSession(sessionId, { endedAt: payload.endedAt, summary });
  await clearSessionPendingClose(sessionId);
  await updateLocalCopy(() => forgetLocalSession(sessionId));
  noteSessionClosed(sessionId);
  try {
    await clearTrainingIntentsForSession(sessionId);
  } catch (e) {
    logger.warn('[closeTrainingSession] intent clear after replay failed', e);
  }
  if (enrich) void enrichClosedSessionInBackground(enrich);
}

/** Back-compat wrapper used by existing call sites. */
export async function finalizeTrainingSessionAndCleanup(
  input: CloseTrainingSessionInput,
): Promise<CloseTrainingSessionResult> {
  return closeTrainingSession(input);
}
