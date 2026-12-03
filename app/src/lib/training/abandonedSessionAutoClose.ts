/**
 * Abandoned-session auto-close (N-0075 A2).
 *
 * A session left open across a day boundary used to stay open until the next
 * session was started, and was then closed "now" — so ended_at, duration and the
 * Health Connect window covered the whole gap. When Training resolves an open
 * session whose last activity (latest performed set completedAt, else started_at)
 * is before the start of the user's current local day AND older than the stale
 * threshold, it is closed through the one close authority (closeTrainingSession)
 * with endedAt = last activity. Nothing is deleted; logged sets stay as they are.
 *
 * Runs before auto-resume (TrainingScreen gates resume on this pass).
 */
import { getTrainingSession, startOfDay, type TrainingSessionItemRow } from '@/lib/api';
import { closeTrainingSession } from '@/lib/training/closeTrainingSession';
import { getPerformedSetsFromItem } from '@/lib/training/sessionWorkAuthority';
import { getStaleSessionThresholdMs } from '@/lib/training/sessionUiConstants';
import { logger } from '@/lib/logger';

export type OpenSessionRow = {
  id: string;
  started_at: string | null;
  ended_at: string | null;
  session_type_label?: string | null;
  summary?: Record<string, unknown> | null;
  decision_trace?: Record<string, unknown> | null;
};

export type AutoClosedSession = {
  sessionId: string;
  startedAt: string;
  endedAt: string;
  label: string | null;
  setsSaved: number;
};

function toMs(iso: string | null | undefined): number {
  if (typeof iso !== 'string' || iso.length === 0) return Number.NaN;
  return new Date(iso).getTime();
}

/** Latest performed-set completedAt; started_at when no set carries a valid timestamp. */
export function lastSessionActivityIso(
  startedAt: string,
  items: TrainingSessionItemRow[],
): string {
  let latest = toMs(startedAt);
  for (const item of items) {
    for (const set of getPerformedSetsFromItem(item)) {
      const t = toMs(set.completedAt);
      if (Number.isFinite(t) && (!Number.isFinite(latest) || t > latest)) latest = t;
    }
  }
  return Number.isFinite(latest) ? new Date(latest).toISOString() : startedAt;
}

export function countLoggedSets(items: TrainingSessionItemRow[]): number {
  return items.reduce((sum, item) => sum + getPerformedSetsFromItem(item).length, 0);
}

/**
 * Row-level prefilter (no network). Last activity is never earlier than started_at,
 * so a session started today cannot qualify; pending-close and the session currently
 * on screen are left alone.
 */
export function selectAutoCloseCandidates(
  sessions: OpenSessionRow[],
  opts: {
    startOfTodayMs: number;
    pendingCloseIds: ReadonlySet<string>;
    excludeSessionIds?: ReadonlySet<string>;
  },
): OpenSessionRow[] {
  return sessions.filter((s) => {
    if (!s?.id || s.ended_at != null) return false;
    const started = toMs(s.started_at);
    if (!Number.isFinite(started)) return false;
    if (opts.pendingCloseIds.has(String(s.id))) return false;
    if (opts.excludeSessionIds?.has(String(s.id))) return false;
    return started < opts.startOfTodayMs;
  });
}

/** Item-level decision: last activity before today's local start AND older than the stale threshold. */
export function isAbandonedSession(args: {
  startedAt: string;
  items: TrainingSessionItemRow[];
  nowMs: number;
  startOfTodayMs: number;
  thresholdMs: number;
}): { abandoned: boolean; lastActivityIso: string } {
  const lastActivityIso = lastSessionActivityIso(args.startedAt, args.items);
  const last = toMs(lastActivityIso);
  const abandoned =
    Number.isFinite(last) && last < args.startOfTodayMs && args.nowMs - last >= args.thresholdMs;
  return { abandoned, lastActivityIso };
}

export function formatAutoClosedMessage(
  closed: AutoClosedSession,
  locale?: string,
): string {
  const weekday = new Date(closed.startedAt).toLocaleDateString(locale, { weekday: 'long' });
  const label = closed.label && closed.label.trim().length > 0 ? `${closed.label.trim()} ` : '';
  const sets = `${closed.setsSaved} set${closed.setsSaved === 1 ? '' : 's'} saved`;
  return `Closed ${weekday}'s ${label}session — ${sets}`;
}

export type AutoCloseDeps = {
  loadSession: typeof getTrainingSession;
  close: typeof closeTrainingSession;
  nowMs: () => number;
  startOfTodayMs: () => number;
  thresholdMs: () => number;
};

const defaultDeps: AutoCloseDeps = {
  loadSession: getTrainingSession,
  close: closeTrainingSession,
  nowMs: () => Date.now(),
  startOfTodayMs: () => new Date(startOfDay()).getTime(),
  thresholdMs: () => getStaleSessionThresholdMs(),
};

export type AutoCloseOutcome = {
  closed: AutoClosedSession[];
  /** Sessions whose load or close failed; the caller does not retry them in a loop. */
  failedSessionIds: string[];
};

/**
 * Close every abandoned open session in `sessions`. Failures are logged and skipped;
 * the session then stays open and the existing stale dialog still covers it.
 */
export async function autoCloseAbandonedSessions(
  sessions: OpenSessionRow[],
  opts: {
    pendingCloseIds: ReadonlySet<string>;
    excludeSessionIds?: ReadonlySet<string>;
  },
  deps: AutoCloseDeps = defaultDeps,
): Promise<AutoCloseOutcome> {
  const startOfTodayMs = deps.startOfTodayMs();
  const candidates = selectAutoCloseCandidates(sessions, { ...opts, startOfTodayMs });
  const closed: AutoClosedSession[] = [];
  const failedSessionIds: string[] = [];
  for (const row of candidates) {
    try {
      const loaded = await deps.loadSession(row.id);
      if (loaded.session.ended_at != null) continue;
      const startedAt = loaded.session.started_at ?? row.started_at;
      if (!startedAt) continue;
      const decision = isAbandonedSession({
        startedAt,
        items: loaded.items,
        nowMs: deps.nowMs(),
        startOfTodayMs,
        thresholdMs: deps.thresholdMs(),
      });
      if (!decision.abandoned) continue;
      const result = await deps.close({
        sessionId: row.id,
        items: loaded.items,
        startedAt,
        existingSummary: loaded.session.summary ?? null,
        endedAt: decision.lastActivityIso,
        run: loaded.session.decision_trace?.run === true,
      });
      const label =
        (loaded.session as { session_type_label?: string | null }).session_type_label ??
        row.session_type_label ??
        null;
      closed.push({
        sessionId: row.id,
        startedAt,
        endedAt: result.endedAt,
        label,
        setsSaved: countLoggedSets(loaded.items),
      });
      logger.info('[AUTO_CLOSE] closed abandoned session', {
        sessionId: row.id,
        endedAt: result.endedAt,
        wroteOnline: result.wroteOnline,
      });
    } catch (e) {
      logger.warn('[AUTO_CLOSE] could not close abandoned session', { sessionId: row.id, error: e });
      failedSessionIds.push(row.id);
    }
  }
  return { closed, failedSessionIds };
}
