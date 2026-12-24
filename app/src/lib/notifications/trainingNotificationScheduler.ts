/**
 * Training notification scheduling — dumb triggers only.
 *
 * A training notification carries `sessionId`, an action-verb context (`type`,
 * mapped to a notification category) and display strings. It NEVER embeds a
 * snapshot of the session plan (no next/nextAfter lookahead). On any action tap
 * the handler reads the DB and derives the next step via
 * `sessionWorkAuthority.deriveActiveWorkTarget` — fire-time derivation, never
 * payload snapshots.
 *
 * Intent slots:
 * - `training_now:{sessionId}`  — immediate prompt (set / rest started)
 * - `training_at:{sessionId}`   — absolute wall-clock trigger (rest end)
 * - `training_stale:{sessionId}` — "still open?" safety net
 * - `training_finish:{sessionId}` — "Finish workout?" after the last set
 *
 * OS identifiers: now and at use **separate** ids so arming rest-end cannot
 * cancel the live rest tile. Stale already had its own id.
 */
import { setIntent, clearIntent, clearIntentsByPrefix, getIntent, acknowledgeIntentDelivery } from './NotificationIntentStore';
import { reconcileNotifications } from './NotificationScheduler';
import { logger } from '@/lib/logger';
import {
  LEGACY_TRAINING_INTENT_PREFIXES,
  trainingActiveIntentKey,
  trainingActiveNotificationIdentifier,
  trainingFinishIntentKey,
  trainingFinishNotificationIdentifier,
  trainingNowIntentKey,
  trainingNowNotificationIdentifier,
  trainingStaleIntentKey,
  trainingRunNotificationIdentifier,
  trainingStaleNotificationIdentifier,
  trainingTimedIntentKey,
  trainingTimedNotificationIdentifier,
} from './trainingNotificationKeys';

export {
  trainingNowIntentKey,
  trainingTimedIntentKey,
  trainingStaleIntentKey,
  trainingFinishIntentKey,
  trainingActiveIntentKey,
  trainingNotificationIdentifier,
  trainingNowNotificationIdentifier,
  trainingTimedNotificationIdentifier,
  trainingStaleNotificationIdentifier,
  trainingActiveNotificationIdentifier,
} from './trainingNotificationKeys';

type ScheduleOptions = {
  deferReconcile?: boolean;
};

export type TrainingPromptKind = 'set' | 'rest';

function typeForKind(kind: TrainingPromptKind): 'TRAINING_SET' | 'TRAINING_REST' {
  return kind === 'rest' ? 'TRAINING_REST' : 'TRAINING_SET';
}

/** Tray dismissal only. Scheduled rows are cancelled by reconcile after the intent clear. */
async function dismissPresentedNotification(identifier: string): Promise<void> {
  try {
    const Notifications = await import('expo-notifications');
    await Notifications.dismissNotificationAsync(identifier);
  } catch (err) {
    if (__DEV__) {
      logger.debug('[TRAINING_NOTIF] dismiss presented failed', { identifier, error: err });
    }
  }
}

/** Dismiss the live now-slot tile (e.g. rest) when the timed rest-end fires. */
export async function dismissTrainingNowPresented(sessionId: string): Promise<void> {
  await dismissPresentedNotification(trainingNowNotificationIdentifier(sessionId));
}

/** Dismiss the timed-slot tile. The pending alarm is dropped by reconcile. */
export async function dismissTrainingTimedPresented(sessionId: string): Promise<void> {
  await dismissPresentedNotification(trainingTimedNotificationIdentifier(sessionId));
}

/**
 * Show the "now" prompt for a session (immediate notification, replaces the
 * previous now-slot in place). `kind: 'set'` renders Done/Skip/Edit actions;
 * `kind: 'rest'` renders the Next-set action and an optional countdown chronometer.
 */
export async function scheduleTrainingNowPrompt(
  params: {
    sessionId: string;
    kind: TrainingPromptKind;
    title: string;
    body: string;
    /** Absolute ms epoch when rest ends (chronometer display, rest prompts only). */
    restEndsAtMs?: number;
  },
  options?: ScheduleOptions,
): Promise<string> {
  const key = trainingNowIntentKey(params.sessionId);
  const payload: Record<string, any> = {
    type: typeForKind(params.kind),
    sessionId: params.sessionId,
    title: params.title,
    body: params.body,
    issuedAt: new Date().toISOString(),
  };
  if (params.kind === 'rest' && params.restEndsAtMs != null) {
    payload.chronometerCountDown = true;
    payload.chronometerBaseTime = params.restEndsAtMs;
  }
  await setIntent(key, payload);
  logger.debug('[TRAINING_NOTIF] now prompt intent set', { key, kind: params.kind });
  if (!options?.deferReconcile) {
    await reconcileNotifications();
  }
  return key;
}

/**
 * Schedule the timed prompt for a session at an absolute wall-clock timestamp.
 * Reconcile never re-materializes this intent once `scheduledAt` has passed.
 */
export async function scheduleTrainingTimedPrompt(
  params: {
    sessionId: string;
    kind: TrainingPromptKind;
    title: string;
    body: string;
    /** Absolute ms epoch when the prompt fires. */
    fireAtMs: number;
  },
  options?: ScheduleOptions,
): Promise<string> {
  const key = trainingTimedIntentKey(params.sessionId);
  const payload: Record<string, any> = {
    type: typeForKind(params.kind),
    sessionId: params.sessionId,
    title: params.title,
    body: params.body,
    issuedAt: new Date().toISOString(),
    scheduledAt: new Date(params.fireAtMs).toISOString(),
  };
  // The next alert must arrive as a new notification, not as an update of the previous one: a
  // paired watch bridges a new alert.
  await dismissTrainingTimedPresented(params.sessionId);
  await setIntent(key, payload);
  logger.debug('[TRAINING_NOTIF] timed prompt intent set', {
    key,
    kind: params.kind,
    scheduledAt: payload.scheduledAt,
  });
  // Primary rest-end delivery while FGS keeps JS alive; OS date alarm is best-effort.
  try {
    const { armGuidedRestEndTimer } = await import('@/lib/training/guidedRestEndTimer');
    armGuidedRestEndTimer(params.sessionId, params.fireAtMs);
  } catch (err) {
    if (__DEV__) logger.debug('[TRAINING_NOTIF] arm rest-end timer failed', err);
  }
  if (!options?.deferReconcile) {
    await reconcileNotifications();
  }
  return key;
}

export type PromoteGuidedStartResult =
  | 'promoted'
  | 'no_timed_intent'
  | 'not_a_set_prompt'
  | 'already_delivered'
  | 'now_prompt_exists';

/**
 * Guided prep finished in the app (N-0075 A5): the first-set prompt scheduled at
 * "prep end" moves from the timed slot to the now slot, so it arrives immediately
 * instead of whenever the OS alarm fires. One reconcile; never two prompts:
 * - the timed slot is cleared in the same pass the now slot is written;
 * - an already-fired / already-due timed prompt is left alone;
 * - an existing now prompt (e.g. a Done tapped during prep) wins and only the timed slot is dropped.
 */
export async function promoteGuidedStartPromptToNow(
  sessionId: string,
  nowMs: number = Date.now(),
): Promise<PromoteGuidedStartResult> {
  const timedKey = trainingTimedIntentKey(sessionId);
  const timed = await getIntent(timedKey);
  if (!timed?.data) return 'no_timed_intent';
  if (timed.data.type !== 'TRAINING_SET') return 'not_a_set_prompt';
  const dueMs = typeof timed.data.scheduledAt === 'string' ? Date.parse(timed.data.scheduledAt) : Number.NaN;
  if (timed.data.firedAt || !Number.isFinite(dueMs) || dueMs <= nowMs) return 'already_delivered';

  try {
    const { cancelGuidedRestEndTimer } = await import('@/lib/training/guidedRestEndTimer');
    cancelGuidedRestEndTimer(sessionId, 'prep_complete_promote');
  } catch (err) {
    if (__DEV__) logger.debug('[TRAINING_NOTIF] cancel rest-end timer failed', err);
  }

  const nowKey = trainingNowIntentKey(sessionId);
  const nowExists = Boolean((await getIntent(nowKey))?.data);
  await clearIntent(timedKey);
  if (!nowExists) {
    const { scheduledAt: _scheduledAt, firedAt: _firedAt, ...rest } = timed.data;
    await setIntent(nowKey, { ...rest, issuedAt: new Date(nowMs).toISOString() });
  }
  await reconcileNotifications();
  logger.debug('[TRAINING_NOTIF] guided start prompt promoted to now', { sessionId, nowExists });
  return nowExists ? 'now_prompt_exists' : 'promoted';
}

/** Clear the timed prompt slot (e.g. rest skipped / extended) and dismiss its OS tile. */
export async function clearTrainingTimedPrompt(sessionId: string): Promise<void> {
  try {
    const { cancelGuidedRestEndTimer } = await import('@/lib/training/guidedRestEndTimer');
    cancelGuidedRestEndTimer(sessionId, 'clear_timed_prompt');
  } catch (err) {
    if (__DEV__) logger.debug('[TRAINING_NOTIF] cancel rest-end timer failed', err);
  }
  await clearIntent(trainingTimedIntentKey(sessionId));
  await dismissTrainingTimedPresented(sessionId);
  await reconcileNotifications();
}

/**
 * Mark the timed (training_at) prompt as delivered so reconcile drops it from the
 * plan (and does not cancel/reschedule a still-pending OS row via past-due skip).
 * Merges onto existing intent data — does not clear other fields.
 */
export async function markTrainingTimedPromptFired(sessionId: string, delivered: {
  intentRevision?: string; issuedAt?: string; scheduledAt?: string;
}): Promise<boolean> {
  const key = trainingTimedIntentKey(sessionId);
  try {
    const existing = await getIntent(key);
    if (!existing?.data) {
      if (__DEV__) {
        logger.debug('[TRAINING_NOTIF] markTrainingTimedPromptFired — no intent', { key });
      }
      return false;
    }
    // Session id alone cannot distinguish two consecutive rest-end prompts.
    const matches = existing.revision !== undefined
      ? delivered.intentRevision === existing.revision
      : typeof delivered.issuedAt === 'string' && typeof delivered.scheduledAt === 'string' &&
        delivered.issuedAt === existing.data.issuedAt && delivered.scheduledAt === existing.data.scheduledAt;
    if (!matches) return false;
    return await acknowledgeIntentDelivery(existing);
  } catch (err) {
    if (__DEV__) {
      logger.debug('[TRAINING_NOTIF] markTrainingTimedPromptFired failed', { key, sessionId, error: err });
    }
    return false;
  }
}

/**
 * "Finish workout?" at an absolute time after the last logged set. Every new set replaces it,
 * so it only reaches the user when logging has stopped. A tile already on screen is dismissed.
 */
export async function scheduleTrainingFinishPrompt(
  sessionId: string,
  fireAtMs: number,
  options?: ScheduleOptions,
): Promise<string> {
  const key = trainingFinishIntentKey(sessionId);
  await setIntent(key, {
    type: 'TRAINING_FINISH',
    sessionId,
    title: 'Finish workout?',
    body: 'No set logged for a while. Finish saves what you logged.',
    scheduledAt: new Date(fireAtMs).toISOString(),
    issuedAt: new Date().toISOString(),
  });
  await dismissPresentedNotification(trainingFinishNotificationIdentifier(sessionId));
  if (!options?.deferReconcile) {
    await reconcileNotifications();
  }
  return key;
}

/** Drop the finish prompt. The caller reconciles. */
async function clearTrainingFinishPrompt(sessionId: string): Promise<void> {
  await clearIntent(trainingFinishIntentKey(sessionId));
  await dismissPresentedNotification(trainingFinishNotificationIdentifier(sessionId));
}

/**
 * Clear set/rest prompt slots only — keeps `training_stale` armed until close succeeds.
 * Does NOT stop guided-session FGS.
 */
export async function clearTrainingPromptIntentsForSession(
  sessionId: string,
  options?: ScheduleOptions,
): Promise<void> {
  try {
    const { cancelGuidedRestEndTimer } = await import('@/lib/training/guidedRestEndTimer');
    cancelGuidedRestEndTimer(sessionId, 'clear_prompt_intents');
  } catch (err) {
    if (__DEV__) logger.debug('[TRAINING_NOTIF] cancel rest-end timer failed', err);
  }
  await clearIntent(trainingNowIntentKey(sessionId));
  await clearIntent(trainingTimedIntentKey(sessionId));
  await clearIntent(trainingActiveIntentKey(sessionId));
  await clearIntent(`training_run:${sessionId}`);
  await clearTrainingFinishPrompt(sessionId);
  for (const prefix of LEGACY_TRAINING_INTENT_PREFIXES) {
    await clearIntentsByPrefix(`${prefix}${sessionId}:`);
  }
  await dismissTrainingNowPresented(sessionId);
  await dismissTrainingTimedPresented(sessionId);
  await dismissPresentedNotification(trainingActiveNotificationIdentifier(sessionId));
  await dismissPresentedNotification(trainingRunNotificationIdentifier(sessionId));
  if (!options?.deferReconcile) {
    await reconcileNotifications();
  }
}

/**
 * Clear prompt + stale intents for a session (and legacy per-set intents).
 * Stops guided-session FGS. Use on successful close / cancel-delete — not when
 * work is complete but close has not succeeded yet.
 */
export async function clearTrainingIntentsForSession(sessionId: string): Promise<void> {
  await clearTrainingPromptIntentsForSession(sessionId, { deferReconcile: true });
  await clearIntent(trainingStaleIntentKey(sessionId));
  await dismissPresentedNotification(trainingStaleNotificationIdentifier(sessionId));
  try {
    const { stopGuidedSessionFgs } = await import('@/lib/training/guidedSessionFgs');
    await stopGuidedSessionFgs(`clear_intents:${sessionId}`);
  } catch (err) {
    if (__DEV__) logger.debug('[TRAINING_NOTIF] stop guided FGS failed', err);
  }
  await reconcileNotifications();
}

/**
 * Schedule / refresh proactive "session still open?" at threshold from now.
 * Uses a separate OS notification id so it does not replace set/rest tiles.
 */
export async function scheduleTrainingStaleSessionCheck(
  sessionId: string,
  fireAfterMs: number,
  options?: ScheduleOptions,
): Promise<string> {
  const key = trainingStaleIntentKey(sessionId);
  const fireAt = Date.now() + Math.max(60_000, fireAfterMs);
  await setIntent(key, {
    type: 'TRAINING_STALE',
    sessionId,
    title: 'Still training?',
    body: 'This session has been open a long time. Open Reclaim to finish and save, or resume if you are still going.',
    scheduledAt: new Date(fireAt).toISOString(),
    issuedAt: new Date().toISOString(),
  });
  logger.debug('[TRAINING_NOTIF] stale check intent set', { key, fireAt: new Date(fireAt).toISOString() });
  if (!options?.deferReconcile) {
    await reconcileNotifications();
  }
  return key;
}

/** An unended session stays open at any age. The stale dialog owns the clock. */
export function isOpenTrainingSession(
  session: { started_at?: string | null; ended_at?: string | null } | null | undefined,
): boolean {
  return typeof session?.started_at === 'string' && session.started_at.length > 0 && session.ended_at == null;
}

/**
 * Clear training guidance only when no session is unended.
 * Opening the app must not stop the foreground service for a session the
 * product still treats as in progress, including one older than 12 hours.
 * On lookup failure (offline, timeout), keeps intents.
 */
export async function clearStaleTrainingIntentsIfNoActiveSession(): Promise<void> {
  let inProgress = false;
  let sessionsLoaded = false;
  try {
    const { findOpenTrainingSession } = await import('@/lib/api');
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('findOpenTrainingSession timeout')), 5000)
    );
    const open = await Promise.race([findOpenTrainingSession(), timeoutPromise]);
    sessionsLoaded = true;
    inProgress = isOpenTrainingSession(open);
  } catch (e) {
    logger.debug('[TRAINING_NOTIF] findOpenTrainingSession failed, keeping intents:', (e as Error)?.message);
  }
  if (!sessionsLoaded) return;
  if (inProgress) return;

  try {
    await clearIntentsByPrefix('training_now:');
    await clearIntentsByPrefix('training_at:');
    await clearIntentsByPrefix('training_stale:');
    await clearIntentsByPrefix('training_active:');
    await clearIntentsByPrefix('training_finish:');
    for (const prefix of LEGACY_TRAINING_INTENT_PREFIXES) {
      await clearIntentsByPrefix(prefix);
    }
    logger.debug('[TRAINING_NOTIF] Cleared stale intents (no active session)');
  } catch (e) {
    logger.debug('[TRAINING_NOTIF] clearIntents failed:', (e as Error)?.message);
  }
  try {
    const { stopGuidedSessionFgs } = await import('@/lib/training/guidedSessionFgs');
    await stopGuidedSessionFgs('no_active_session_stale_clear');
  } catch (e) {
    logger.debug('[TRAINING_NOTIF] stop FGS after stale clear failed:', (e as Error)?.message);
  }
}
