/**
 * Alert permissions after an app update (N-0079).
 *
 * An update or a system change can take away the notification permission, exact alarms or the
 * battery exemption. The first launch of every build checks them again and drops an earlier
 * "Not now", so a snooze from the old build cannot hide a problem in the new one.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildId } from '@/lib/buildInfo';
import { logger } from '@/lib/logger';
import { logTelemetry } from '@/lib/telemetry';
import { clearExactAlarmSnooze } from '@/lib/training/exactAlarmGate';
import { runGuidedPreflight } from '@/lib/training/guidedPreflight';
import type { GuidedPreflightCheckId, GuidedPreflightResult } from '@/lib/training/guidedPreflightModel';

const CHECKED_KEY = '@reclaim/training/alert_setup_checked_build_v1';
const SNOOZE_CLEARED_KEY = '@reclaim/training/alert_setup_seen_build_v1';
const RECHECKED: GuidedPreflightCheckId[] = ['notification_permission', 'exact_alarms', 'battery_optimisation'];

/** The checks that need attention in this build, or null when there is nothing (more) to show. */
export async function recheckAlertSetupAfterUpdate(): Promise<GuidedPreflightResult | null> {
  const build = buildId();
  if ((await AsyncStorage.getItem(CHECKED_KEY)) === build) return null;

  const firstLaunch = (await AsyncStorage.getItem(SNOOZE_CLEARED_KEY)) !== build;
  if (firstLaunch) {
    await clearExactAlarmSnooze();
    await AsyncStorage.setItem(SNOOZE_CLEARED_KEY, build);
  }

  const result = await runGuidedPreflight();
  const checks = result.checks.filter((check) => RECHECKED.includes(check.id));
  if (firstLaunch) {
    void logTelemetry({
      name: 'alert_setup_after_update',
      properties: { build, checks: Object.fromEntries(checks.map((check) => [check.id, check.status])) },
    });
  }
  if (checks.every((check) => check.status === 'ok')) {
    await finishAlertSetupRecheck();
    return null;
  }
  logger.debug('[ALERT_SETUP] needs attention after update', { build });
  return { ...result, checks };
}

/** Everything is allowed, or the user chose "Not now": quiet until the next update. */
export async function finishAlertSetupRecheck(): Promise<void> {
  await AsyncStorage.setItem(CHECKED_KEY, buildId());
}
