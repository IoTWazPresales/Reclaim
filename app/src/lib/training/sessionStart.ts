/**
 * Start a workout on the phone (N-0087). The session is stored here first and opens at once; the
 * server gets it in the background, or when the connection is back. Its sets wait for it.
 */
import { deleteTrainingSession, insertStartedSession, type TrainingSessionItemRow, type TrainingSessionRow } from '@/lib/api';
import { getSessionUser } from '@/lib/authUser';
import { queryClient } from '@/lib/queryClient';
import { forgetLocalSession, keepLocalSession, loadLocalSession, markLocalSessionStarted } from '@/lib/training/localSessionStore';
import { dropQueuedWorkForDeletedSession, enqueueOperation, loadOfflineQueue, removeSyncedOperation, type OfflineOperation } from '@/lib/training/offlineQueue';
import { trainingSessionQueryKey } from '@/lib/training/sessionQueryPatch';
import { logger } from '@/lib/logger';

export type StartedSessionRow = TrainingSessionRow & {
  program_id: string | null; program_day_id: string | null; week_index: number | null; day_index: number | null; session_type_label: string | null;
};
type StartOperation = Extract<OfflineOperation, { type: 'startSession' }>;

export type StartSessionInput = {
  id: string;
  startedAt: string;
  goals: Record<string, number>;
  decisionTrace: Record<string, unknown>;
  program: { id?: string; dayId?: string; weekIndex?: number; dayIndex?: number; label?: string };
  items: Array<{ id: string; exerciseId: string; orderIndex: number; planned: TrainingSessionItemRow['planned'] }>;
};

export async function startSessionOnPhone(input: StartSessionInput): Promise<void> {
  const user = await getSessionUser();
  if (!user) throw new Error('Please sign in to start a workout.');
  const session: StartedSessionRow = {
    id: input.id, user_id: user.id, started_at: input.startedAt, ended_at: null, mode: 'timed', goals: input.goals, summary: null,
    decision_trace: input.decisionTrace, created_at: input.startedAt, current_exercise_index: 0, phase: 'work', rest_started_at: null, rest_ends_at: null,
    program_id: input.program.id ?? null, program_day_id: input.program.dayId ?? null, week_index: input.program.weekIndex ?? null,
    day_index: input.program.dayIndex ?? null, session_type_label: input.program.label ?? null,
  };
  const items: TrainingSessionItemRow[] = input.items.map((item) => ({
    id: item.id, session_id: input.id, exercise_id: item.exerciseId, order_index: item.orderIndex, planned: item.planned,
    performed: null, skipped: false, created_at: input.startedAt, autoregulation_adjustments: null,
  }) as TrainingSessionItemRow);

  await enqueueOperation({ type: 'startSession', id: input.id, payload: { session, items }, timestamp: input.startedAt });
  await keepLocalSession({ session, items, startWaiting: true });
  queryClient.setQueryData(trainingSessionQueryKey(input.id), { session, items });
  void deliverSessionStart(input.id);
}

async function waitingStart(sessionId: string): Promise<StartOperation | undefined> {
  return (await loadOfflineQueue()).find((op): op is OfflineOperation & StartOperation => op.type === 'startSession' && op.id === sessionId);
}

export async function isSessionStartWaiting(sessionId: string): Promise<boolean> {
  return !!(await waitingStart(sessionId));
}

const delivering = new Map<string, Promise<boolean>>();

/** True when the server has this session. False leaves the start, and everything after it, in the queue. */
export function deliverSessionStart(sessionId: string): Promise<boolean> {
  const running = delivering.get(sessionId);
  if (running) return running;
  const work = (async () => {
    const operation = await waitingStart(sessionId);
    if (!operation) return true;
    try {
      // Repeating is harmless: rows that already exist count as sent.
      await insertStartedSession(operation.payload.session, operation.payload.items);
      await removeSyncedOperation(operation);
      await markLocalSessionStarted(sessionId);
      return true;
    } catch (e) {
      logger.warn('[SESSION_START] the session stays on this phone until it can be sent', { sessionId, error: e });
      return false;
    }
  })().finally(() => delivering.delete(sessionId));
  delivering.set(sessionId, work);
  return work;
}

/** Delete a workout wherever it is: waiting on this phone, on the server, or both. */
export async function deleteSessionEverywhere(sessionId: string, itemIds?: string[]): Promise<void> {
  await delivering.get(sessionId);
  const waiting = await waitingStart(sessionId);
  const ids = itemIds ?? (await loadLocalSession(sessionId))?.items.map((item) => item.id) ?? [];
  if (!waiting) {
    await deleteTrainingSession(sessionId);
    await dropQueuedWorkForDeletedSession(sessionId, ids);
    await forgetLocalSession(sessionId);
    return;
  }
  await dropQueuedWorkForDeletedSession(sessionId, ids);
  await forgetLocalSession(sessionId);
  // A start that timed out here may still have arrived there.
  deleteTrainingSession(sessionId).catch((e) => {
    logger.debug('[SESSION_START] nothing to delete on the server', { sessionId, error: e });
  });
}
