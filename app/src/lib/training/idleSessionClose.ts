/**
 * Idle session close (N-0077, replaces the N-0075 next-day auto-close).
 *
 * A lifting session closes 90 minutes after its last logged set, or after its start when nothing
 * was logged, through closeTrainingSession with ended_at = the last set. There is no day boundary:
 * the pass runs from the guided foreground-service tick, on app foreground and when Training
 * opens. The session on screen is included.
 *
 * A session with no logged set closes as discarded. A run logs no sets, so it keeps the earlier
 * rule: last activity before today and older than the stale threshold.
 *
 * Every close here can be undone for the rest of the local day.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getTrainingSession,
  listOpenTrainingSessions,
  reopenTrainingSession,
  startOfDay,
  type TrainingSessionItemRow,
} from '@/lib/api';
import {
  clearSessionPendingClose,
  closeTrainingSession,
  hasPendingClose,
} from '@/lib/training/closeTrainingSession';
import { dequeueSessionClose, loadOfflineQueue } from '@/lib/training/offlineQueue';
import { withQueuedSets } from '@/lib/training/queuedSetMerge';
import { noteSessionOpenAgain } from '@/lib/training/sessionCloseSignal';
import { getPerformedSetsFromItem } from '@/lib/training/sessionWorkAuthority';
import {
  clearSessionActivity,
  noteSessionReopened,
  noteSetActivity,
  readAllSessionActivity,
  readSessionActivity,
  syncSessionActivity,
  type SessionActivity,
} from '@/lib/training/sessionActivityStore';
import { FINISH_PROMPT_MS, IDLE_CLOSE_MS, getStaleSessionThresholdMs } from '@/lib/training/sessionUiConstants';
import { scheduleTrainingFinishPrompt } from '@/lib/notifications/trainingNotificationScheduler';
import { logger } from '@/lib/logger';

export const IDLE_CLOSED_KEY = '@reclaim/training/idle_closed_v1';
const LOAD_TIMEOUT_MS = 10_000;
/** The guided loop runs every 5 s; the idle check needs far less. */
export const FGS_IDLE_CHECK_GAP_MS = 60_000;

export type OpenSessionRow = {
  id: string;
  started_at: string | null;
  ended_at: string | null;
  session_type_label?: string | null;
  summary?: Record<string, unknown> | null;
  decision_trace?: Record<string, unknown> | null;
};

export type IdleClosedSession = {
  sessionId: string;
  startedAt: string;
  endedAt: string;
  closedAt: string;
  label: string | null;
  setsSaved: number;
};

export type IdleCloseOutcome = {
  closed: IdleClosedSession[];
  /** Could not be read or closed, and nothing local says when the last set was. */
  failedSessionIds: string[];
};

function toMs(iso: string | null | undefined): number {
  return typeof iso === 'string' && iso.length > 0 ? new Date(iso).getTime() : Number.NaN;
}

function latestMs(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  return valid.length > 0 ? Math.max(...valid) : null;
}

export type SessionActivityFacts = {
  startedAt: string;
  /** Latest logged set (reps > 0): the close time. */
  lastSetAt: string | null;
  /** Latest set or skip: the idle clock. */
  lastActionAt: string | null;
  setCount: number;
};

/** Performed sets are the authority. A newer local record covers a write still in flight. */
export function activityFacts(
  startedAt: string,
  items: TrainingSessionItemRow[],
  local: SessionActivity | null,
): SessionActivityFacts {
  const sets = items.flatMap((item) => getPerformedSetsFromItem(item));
  const logged = sets.filter((s) => s.reps > 0);
  const setMs = latestMs([...logged.map((s) => toMs(s.completedAt)), toMs(local?.lastSetAt)]);
  const actionMs = latestMs([...sets.map((s) => toMs(s.completedAt)), toMs(local?.lastActionAt), setMs ?? Number.NaN]);
  return {
    startedAt,
    lastSetAt: setMs == null ? null : new Date(setMs).toISOString(),
    lastActionAt: actionMs == null ? null : new Date(actionMs).toISOString(),
    setCount: logged.length > 0 ? logged.length : (local?.setCount ?? 0),
  };
}

export function isIdle(args: {
  facts: Pick<SessionActivityFacts, 'startedAt' | 'lastActionAt'>;
  reopenedAt?: string | null;
  run: boolean;
  nowMs: number;
  startOfTodayMs: number;
  runThresholdMs: number;
}): boolean {
  const last = latestMs([toMs(args.facts.startedAt), toMs(args.facts.lastActionAt), toMs(args.reopenedAt)]);
  if (last == null) return false;
  if (args.run) return last < args.startOfTodayMs && args.nowMs - last >= args.runThresholdMs;
  return args.nowMs - last >= IDLE_CLOSE_MS;
}

export function formatIdleClosedMessage(closed: IdleClosedSession, locale?: string): string {
  const weekday = new Date(closed.startedAt).toLocaleDateString(locale, { weekday: 'long' });
  const label = closed.label && closed.label.trim().length > 0 ? `${closed.label.trim()} ` : '';
  const outcome =
    closed.setsSaved === 0
      ? 'no sets were logged, so it is not in your history'
      : `${closed.setsSaved} set${closed.setsSaved === 1 ? '' : 's'} saved`;
  return `Closed ${weekday}'s ${label}session: ${outcome}`;
}

export type IdleCloseDeps = {
  listOpen: () => Promise<OpenSessionRow[]>;
  loadSession: typeof getTrainingSession;
  close: typeof closeTrainingSession;
  nowMs: () => number;
  startOfTodayMs: () => number;
};

async function loadWithTimeout(id: string): ReturnType<typeof getTrainingSession> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getTrainingSession(id),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Session read timed out')), LOAD_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const defaultDeps: IdleCloseDeps = {
  listOpen: listOpenTrainingSessions,
  loadSession: loadWithTimeout,
  close: closeTrainingSession,
  nowMs: () => Date.now(),
  startOfTodayMs: () => new Date(startOfDay()).getTime(),
};

/** Open sessions from the server; the local records when it cannot be reached. */
async function openRows(deps: IdleCloseDeps): Promise<OpenSessionRow[]> {
  try {
    return await deps.listOpen();
  } catch (e) {
    logger.debug('[IDLE_CLOSE] open-session list unavailable, using local activity', e);
    return Object.entries(await readAllSessionActivity()).map(([id, a]) => ({
      id,
      started_at: a.startedAt,
      ended_at: null,
      session_type_label: a.label ?? null,
      decision_trace: a.run ? { run: true } : null,
    }));
  }
}

async function closeIfIdle(row: OpenSessionRow, deps: IdleCloseDeps): Promise<IdleClosedSession | 'failed' | null> {
  if (row.ended_at != null || (await hasPendingClose(row.id))) return null;
  const local = await readSessionActivity(row.id);
  const clock = { nowMs: deps.nowMs(), startOfTodayMs: deps.startOfTodayMs(), runThresholdMs: getStaleSessionThresholdMs() };
  const rowRun = row.decision_trace?.run === true || local?.run === true;
  const rowStart = row.started_at ?? local?.startedAt ?? null;
  // The start and the local record alone can already rule it out, with no read.
  if (rowStart && !isIdle({
    facts: { startedAt: rowStart, lastActionAt: local?.lastActionAt ?? null },
    reopenedAt: local?.reopenedAt, run: rowRun, ...clock,
  })) return null;

  let items: TrainingSessionItemRow[] | undefined;
  let facts: SessionActivityFacts;
  let run = rowRun;
  let label = row.session_type_label ?? local?.label ?? null;
  let existingSummary = row.summary ?? null;
  try {
    const queuedBeforeRead = await loadOfflineQueue();
    const loaded = await deps.loadSession(row.id);
    if (loaded.session.ended_at != null) {
      await clearSessionActivity(row.id);
      return null;
    }
    const startedAt = loaded.session.started_at ?? rowStart;
    if (!startedAt) return null;
    items = withQueuedSets(loaded.items, [...queuedBeforeRead, ...(await loadOfflineQueue())]);
    facts = activityFacts(startedAt, items, local);
    run = loaded.session.decision_trace?.run === true;
    label = (loaded.session as { session_type_label?: string | null }).session_type_label ?? label;
    existingSummary = loaded.session.summary ?? null;
  } catch (e) {
    if (!local || !rowStart) {
      logger.warn('[IDLE_CLOSE] session unreadable and no local activity', { sessionId: row.id, error: e });
      return 'failed';
    }
    facts = { startedAt: rowStart, lastSetAt: local.lastSetAt, lastActionAt: local.lastActionAt, setCount: local.setCount };
  }

  if (!isIdle({ facts, reopenedAt: local?.reopenedAt, run, ...clock })) {
    await syncSessionActivity(row.id, { ...facts, label, run });
    return null;
  }

  const result = await deps.close({
    sessionId: row.id,
    items,
    startedAt: facts.startedAt,
    existingSummary,
    endedAt: facts.lastSetAt ?? facts.startedAt,
    idle: true,
    run,
  });
  logger.info('[IDLE_CLOSE] closed', { sessionId: row.id, endedAt: result.endedAt, wroteOnline: result.wroteOnline });
  return {
    sessionId: row.id,
    startedAt: facts.startedAt,
    endedAt: result.endedAt,
    closedAt: new Date(deps.nowMs()).toISOString(),
    label,
    setsSaved: facts.setCount,
  };
}

let passChain: Promise<unknown> = Promise.resolve();

/**
 * Close every idle open session. Passes run one after another, so the foreground, Training and
 * foreground-service checks cannot close the same session twice.
 */
export function runIdleClosePass(
  options: { rows?: OpenSessionRow[] } = {},
  deps: IdleCloseDeps = defaultDeps,
): Promise<IdleCloseOutcome> {
  const run = async (): Promise<IdleCloseOutcome> => {
    const outcome: IdleCloseOutcome = { closed: [], failedSessionIds: [] };
    for (const row of options.rows ?? (await openRows(deps))) {
      try {
        const result = await closeIfIdle(row, deps);
        if (result === 'failed') outcome.failedSessionIds.push(row.id);
        else if (result) outcome.closed.push(result);
      } catch (e) {
        logger.warn('[IDLE_CLOSE] could not close', { sessionId: row.id, error: e });
        outcome.failedSessionIds.push(row.id);
      }
    }
    if (outcome.closed.length > 0) {
      await rememberClosed(outcome.closed);
      await refreshTrainingQueries(outcome.closed.map((c) => c.sessionId));
    }
    return outcome;
  };
  const next = passChain.then(run, run);
  passChain = next.catch((e) => {
    logger.warn('[IDLE_CLOSE] pass failed', e);
  });
  return next;
}

let lastFgsCheckMs = 0;

/** Guided foreground-service loop: one session, at most once a minute. */
export async function tickIdleSessionClose(sessionId: string, nowMs: number = Date.now()): Promise<void> {
  if (!sessionId || nowMs - lastFgsCheckMs < FGS_IDLE_CHECK_GAP_MS) return;
  lastFgsCheckMs = nowMs;
  const local = await readSessionActivity(sessionId);
  await runIdleClosePass({
    rows: [{ id: sessionId, started_at: local?.startedAt ?? null, ended_at: null, session_type_label: local?.label ?? null }],
  });
}

/** A set was logged or skipped: restart the idle clock and move "Finish workout?" 20 min on. */
export async function recordSetActivity(
  sessionId: string,
  set: { completedAt: string; reps: number },
  options?: { deferReconcile?: boolean },
): Promise<void> {
  await noteSetActivity(sessionId, set);
  await scheduleTrainingFinishPrompt(sessionId, Date.parse(set.completedAt) + FINISH_PROMPT_MS, options);
}

// ── Reopen ───────────────────────────────────────────────────────────────────

const listeners = new Set<() => void>();

export function subscribeIdleClosed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function readClosed(): Promise<IdleClosedSession[]> {
  try {
    const raw = await AsyncStorage.getItem(IDLE_CLOSED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as IdleClosedSession[]) : [];
  } catch (e) {
    logger.warn('[IDLE_CLOSE] reopen list read failed', e);
    return [];
  }
}

async function writeClosed(rows: IdleClosedSession[]): Promise<void> {
  await AsyncStorage.setItem(IDLE_CLOSED_KEY, JSON.stringify(rows));
  for (const listener of listeners) listener();
}

function closedSameDay(row: IdleClosedSession, nowMs: number): boolean {
  return new Date(row.closedAt).toDateString() === new Date(nowMs).toDateString();
}

async function rememberClosed(closed: IdleClosedSession[], nowMs: number = Date.now()): Promise<void> {
  const ids = new Set(closed.map((c) => c.sessionId));
  const kept = (await readClosed()).filter((row) => !ids.has(row.sessionId) && closedSameDay(row, nowMs));
  await writeClosed([...closed, ...kept]);
}

/** Idle closes from today, newest first. */
export async function listReopenableSessions(nowMs: number = Date.now()): Promise<IdleClosedSession[]> {
  return (await readClosed()).filter((row) => closedSameDay(row, nowMs));
}

/**
 * Undo an idle close. A close still waiting in the offline queue is dropped locally, so this
 * works offline too; a close the server already has needs the connection.
 */
export async function reopenIdleClosedSession(sessionId: string, nowMs: number = Date.now()): Promise<void> {
  const row = (await readClosed()).find((r) => r.sessionId === sessionId);
  const queuedOnly = await hasPendingClose(sessionId);
  if (queuedOnly) {
    await dequeueSessionClose(sessionId);
    await clearSessionPendingClose(sessionId);
  } else {
    await reopenTrainingSession(sessionId);
  }
  noteSessionOpenAgain(sessionId);
  if (row) {
    await noteSessionReopened(
      sessionId,
      {
        startedAt: row.startedAt,
        lastSetAt: row.setsSaved > 0 ? row.endedAt : null,
        setCount: row.setsSaved,
        label: row.label,
      },
      new Date(nowMs).toISOString(),
    );
  }
  await scheduleTrainingFinishPrompt(sessionId, nowMs + FINISH_PROMPT_MS);
  await writeClosed((await readClosed()).filter((r) => r.sessionId !== sessionId));
  await refreshTrainingQueries([sessionId]);
}

async function refreshTrainingQueries(sessionIds: string[]): Promise<void> {
  const { queryClient } = await import('@/lib/queryClient');
  for (const id of sessionIds) void queryClient.invalidateQueries({ queryKey: ['training:session', id] });
  for (const key of ['training:sessions', 'training:frozenWeek', 'training:sessions:analytics']) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}
