/**
 * "Finish workout?" actions (N-0077).
 *
 * Finish closes through the canonical close with ended_at = the last logged set: the prompt only
 * appears after logging has stopped. Still training asks again after the same wait.
 */
import { getIntent } from '@/lib/notifications/NotificationIntentStore';
import { scheduleTrainingFinishPrompt } from '@/lib/notifications/trainingNotificationScheduler';
import { trainingFinishIntentKey } from '@/lib/notifications/trainingNotificationKeys';
import { closeTrainingSession } from '@/lib/training/closeTrainingSession';
import { readSessionActivity } from '@/lib/training/sessionActivityStore';
import { FINISH_PROMPT_MS } from '@/lib/training/sessionUiConstants';
import { queryClient } from '@/lib/queryClient';
import { logger } from '@/lib/logger';

export type TrainingFinishData = {
  type: 'TRAINING_FINISH';
  sessionId?: string;
  issuedAt?: string;
};

/** The caller holds the action claim and marks it processed. */
export async function applyTrainingFinishAction(
  action: string,
  data: TrainingFinishData,
  nowMs: number = Date.now(),
): Promise<'finished' | 'rearmed' | 'stale' | 'ignored'> {
  const sessionId = data.sessionId;
  if (!sessionId || (action !== 'FINISH_WORKOUT' && action !== 'STILL_TRAINING')) return 'ignored';

  // A set logged after this prompt was shown replaced it; a late tap must not close the session.
  const live = (await getIntent(trainingFinishIntentKey(sessionId)))?.data?.issuedAt;
  if (data.issuedAt && typeof live === 'string' && live !== data.issuedAt) {
    logger.debug('[TRAINING_FINISH] tap on a replaced prompt ignored', { sessionId });
    return 'stale';
  }

  if (action === 'STILL_TRAINING') {
    await scheduleTrainingFinishPrompt(sessionId, nowMs + FINISH_PROMPT_MS);
    return 'rearmed';
  }

  const activity = await readSessionActivity(sessionId);
  await closeTrainingSession({
    sessionId,
    flushWriteBuffer: true,
    startedAt: activity?.startedAt ?? null,
    ...(activity?.lastSetAt ? { endedAt: activity.lastSetAt } : {}),
  });
  for (const key of ['training:sessions', 'training:frozenWeek', 'training:sessions:analytics']) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
  void queryClient.invalidateQueries({ queryKey: ['training:session', sessionId] });
  return 'finished';
}
