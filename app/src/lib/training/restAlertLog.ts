/**
 * One `guided_rest_alert` row in app_logs per delivered rest end, release builds included (N-0079).
 *
 * Fire-and-forget: a rest alert never waits for it. The first report of a rest end wins, across
 * restarts, because the same alert can be reported by the timer, by the notification listener and
 * by a later tap on it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '@/lib/logger';

export const REST_COMPLETE_TITLE = 'Rest complete';
const LOGGED_KEY = '@reclaim/training/rest_alerts_logged_v1';
const KEEP = 40;

export type RestAlertSource = 'os_alarm' | 'fgs_timer';

export type RestAlert = {
  sessionId: string;
  scheduledAt: string;
  presentedAtMs: number;
  source: RestAlertSource;
};

const claimed = new Set<string>();

async function firstReport(id: string): Promise<boolean> {
  const raw = await AsyncStorage.getItem(LOGGED_KEY);
  const logged = raw ? (JSON.parse(raw) as string[]) : [];
  if (logged.includes(id)) return false;
  await AsyncStorage.setItem(LOGGED_KEY, JSON.stringify([...logged, id].slice(-KEEP)));
  return true;
}

export function logRestAlert(alert: RestAlert): void {
  const scheduledMs = Date.parse(alert.scheduledAt);
  if (!Number.isFinite(scheduledMs) || !Number.isFinite(alert.presentedAtMs)) return;
  const id = `${alert.sessionId}:${alert.scheduledAt}`;
  if (claimed.has(id)) return;
  claimed.add(id);
  void (async () => {
    if (!(await firstReport(id))) return;
    const [{ logTelemetry }, gate, { isGuidedSessionFgsRunning }] = await Promise.all([
      import('@/lib/telemetry'),
      import('@/lib/training/exactAlarmGate'),
      import('@/lib/training/guidedSessionFgs'),
    ]);
    const [exactAlarmGranted, ignoringBattery] = await Promise.all([
      gate.canScheduleExactAlarmsAsync(),
      gate.isIgnoringBatteryOptimizationsAsync(),
    ]);
    await logTelemetry({
      name: 'guided_rest_alert',
      properties: {
        scheduledAt: alert.scheduledAt,
        presentedAt: new Date(alert.presentedAtMs).toISOString(),
        delayMs: Math.round(alert.presentedAtMs - scheduledMs),
        source: alert.source,
        exactAlarmGranted,
        batteryOptimised: ignoringBattery === null ? null : !ignoringBattery,
        fgsRunning: isGuidedSessionFgsRunning(),
      },
    });
  })().catch((e) => {
    logger.warn('[GUIDED_REST_ALERT] delivery log failed', e);
  });
}

/** An alert Android showed by itself: from the received listener, or later from a tap on it. */
export function logRestAlertFromNotification(
  notification: { date?: number; request: { content: { title?: string | null; data?: unknown } } } | undefined,
): void {
  const content = notification?.request?.content;
  const data = content?.data as { sessionId?: unknown; scheduledAt?: unknown; deliverNow?: unknown } | undefined;
  if (content?.title !== REST_COMPLETE_TITLE || data?.deliverNow === true) return;
  if (typeof data?.sessionId !== 'string' || typeof data.scheduledAt !== 'string') return;
  if (typeof notification?.date !== 'number' || notification.date <= 0) return;
  logRestAlert({
    sessionId: data.sessionId,
    scheduledAt: data.scheduledAt,
    presentedAtMs: notification.date,
    source: 'os_alarm',
  });
}

/** Test helper: forget what this process already reported. */
export function resetRestAlertLogForTests(): void {
  claimed.clear();
}
