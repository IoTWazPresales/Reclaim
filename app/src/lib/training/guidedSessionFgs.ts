/**
 * Android health foreground service for an open guided training session.
 * The native service keeps the headless loop alive after the activity is destroyed.
 * Start with the session. Stop only on clear, finalize, or stale — not when the session UI unmounts.
 */
import { Platform, PermissionsAndroid } from 'react-native';
import { logger } from '@/lib/logger';
import {
  claimBackgroundActionsOwner,
  getBackgroundActionsOwner,
  isBackgroundActionsOwnedByOther,
  releaseBackgroundActionsOwner,
} from '@/lib/system/backgroundActionsOwner';
import {
  readSessionForegroundSnapshot,
  registerSessionForegroundHandler,
  runSessionForegroundLoop,
  startSessionForeground,
  stopSessionForeground,
} from '@/lib/system/sessionForegroundTransport';

const SLEEP_MS = 5_000;

let activeSessionId: string | null = null;

registerSessionForegroundHandler('guided', async (data) => {
  const sessionId = String(data.sessionId ?? '');
  const delayMs = Number(data.delayMs ?? SLEEP_MS);
  await runSessionForegroundLoop('guided', sessionId, delayMs, async () => {
    const { tickGuidedRestEndTimers } = await import('@/lib/training/guidedRestEndTimer');
    tickGuidedRestEndTimers();
    // Not awaited: a slow read must not hold the rest-end tick.
    void import('@/lib/training/idleSessionClose')
      .then(({ tickIdleSessionClose }) => tickIdleSessionClose(sessionId))
      .catch((e) => logger.warn('[GUIDED_FGS] idle check failed', e));
    if (data.needsLocation === true) {
      const { recordRunFix } = await import('@/lib/training/runSession');
      await recordRunFix(sessionId);
    }
    return false;
  });
});

/**
 * Check only. The guided preflight (guidedPreflight.ts) asks for ACTIVITY_RECOGNITION
 * before the prep countdown; starting the service never opens a permission dialog
 * (N-0075 A5: a dialog here could appear mid-countdown or from a headless start).
 */
async function hasActivityRecognition(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (typeof Platform.Version === 'number' && Platform.Version < 29) return true;
  try {
    return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION);
  } catch (e) {
    logger.warn('[GUIDED_FGS] ACTIVITY_RECOGNITION check failed', e);
    return false;
  }
}

export function isGuidedSessionFgsRunning(): boolean {
  if (Platform.OS !== 'android') return false;
  return getBackgroundActionsOwner() === 'guided';
}

export function getGuidedSessionFgsSessionId(): string | null {
  return getBackgroundActionsOwner() === 'guided' ? activeSessionId : null;
}

/**
 * Start (or refresh) the guided-session FGS. Same domain and session does not restart the service.
 * No-op on iOS / web.
 */
export async function startGuidedSessionFgs(
  sessionId: string,
  options?: { needsLocation?: boolean },
): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (!sessionId) return false;

  if (isBackgroundActionsOwnedByOther('guided')) {
    logger.warn('[GUIDED_FGS] refused — another domain owns the session service', {
      owner: getBackgroundActionsOwner(),
      sessionId,
    });
    return false;
  }

  const recognitionOk = await hasActivityRecognition();
  if (!recognitionOk) {
    logger.warn('[GUIDED_FGS] ACTIVITY_RECOGNITION denied — refusing FGS start', { sessionId });
    return false;
  }

  const ok = await startSessionForeground({
    domain: 'guided',
    sessionId,
    taskTitle: 'Reclaim training in progress',
    taskDesc: 'Guided session active — Done on your watch updates this phone.',
    linkingURI: 'reclaim://training',
    delayMs: SLEEP_MS,
    endsAtMs: 0,
    needsLocation: options?.needsLocation === true,
  });
  if (!ok) {
    activeSessionId = null;
    releaseBackgroundActionsOwner('guided');
    return false;
  }
  activeSessionId = sessionId;
  claimBackgroundActionsOwner('guided');
  logger.debug('[GUIDED_FGS] started', { sessionId });
  return true;
}

/** Stop FGS if this domain owns it, including after a reload cleared the in-memory owner. */
export async function stopGuidedSessionFgs(reason?: string): Promise<void> {
  try {
    const { cancelAllGuidedRestEndTimers } = await import('@/lib/training/guidedRestEndTimer');
    cancelAllGuidedRestEndTimers(reason ?? 'fgs_stop');
  } catch (e) {
    if (__DEV__) logger.debug('[GUIDED_FGS] cancel rest timers failed', e);
  }
  const jsOwns = getBackgroundActionsOwner() === 'guided';
  const snapshot = await readSessionForegroundSnapshot();
  const nativeOwns = snapshot.running && snapshot.domain === 'guided';
  if (!jsOwns && !nativeOwns) {
    if (activeSessionId) activeSessionId = null;
    return;
  }
  if (Platform.OS !== 'android') {
    activeSessionId = null;
    releaseBackgroundActionsOwner('guided');
    return;
  }
  await stopSessionForeground('guided');
  logger.debug('[GUIDED_FGS] stopped', { reason: reason ?? 'unspecified', wasSessionId: activeSessionId });
  activeSessionId = null;
  releaseBackgroundActionsOwner('guided');
}
