/**
 * Exact-alarm and battery-optimisation gates for guided training (U4, N-0075 A4).
 *
 * Soft checks only: neither blocks guided start. The FGS rest-end timer remains the
 * primary delivery; OS exact date alarms stay best-effort when the user grants
 * Alarms & reminders. The guided preflight (guidedPreflight.ts) reports both as `warn`.
 *
 * "Not now" on the exact-alarm warning is an expiring snooze: it lapses after the
 * duration the caller passes (guidedPreflight policy block) and is ignored as soon as
 * the exact-alarm status differs from the status at snooze time.
 */
import { Linking, NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '@/lib/logger';

/** Pre-N-0075 permanent snooze ('1'). Read once to clear it; it no longer suppresses anything. */
const LEGACY_SNOOZE_KEY = '@reclaim/exact_alarm_prompt_snooze_v1';
const SNOOZE_KEY = '@reclaim/exact_alarm_prompt_snooze_v2';

type ExactAlarmNativeModule = {
  canScheduleExactAlarms: () => Promise<boolean>;
  openExactAlarmSettings: () => Promise<boolean>;
  isIgnoringBatteryOptimizations?: () => Promise<boolean>;
  openBatteryOptimizationSettings?: () => Promise<boolean>;
};

function nativeModule(): ExactAlarmNativeModule | undefined {
  return NativeModules.ExactAlarmModule as ExactAlarmNativeModule | undefined;
}

export type ExactAlarmSnooze = {
  untilMs: number;
  /** Exact-alarm status when the user chose "Not now". */
  allowedAtSnooze: boolean | null;
};

/** Pure helper — exported for unit tests. */
export function isExactAlarmSnoozeActive(
  snooze: ExactAlarmSnooze | null,
  allowedNow: boolean | null,
  nowMs: number,
): boolean {
  if (!snooze) return false;
  if (!Number.isFinite(snooze.untilMs) || nowMs >= snooze.untilMs) return false;
  return snooze.allowedAtSnooze === allowedNow;
}

/** Pure helper — exported for unit tests. */
export function shouldPromptExactAlarm(opts: {
  platform: string;
  allowed: boolean | null;
  snoozed: boolean;
}): boolean {
  if (opts.platform !== 'android') return false;
  if (opts.allowed === true) return false;
  if (opts.allowed === null) return false; // unknown / no native → skip nag
  if (opts.snoozed) return false;
  return true;
}

export async function canScheduleExactAlarmsAsync(): Promise<boolean | null> {
  if (Platform.OS !== 'android') return true;
  const native = nativeModule();
  if (!native?.canScheduleExactAlarms) {
    logger.debug('[GUIDED_EXACT_ALARM] native module missing — skipping check');
    return null;
  }
  try {
    return Boolean(await native.canScheduleExactAlarms());
  } catch (e) {
    logger.warn('[GUIDED_EXACT_ALARM] canScheduleExactAlarms failed', e);
    return null;
  }
}

async function openAppSettingsFallback(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch (e) {
    if (__DEV__) logger.debug('[GUIDED_EXACT_ALARM] openSettings fallback failed', e);
  }
}

export async function openExactAlarmSettingsAsync(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const native = nativeModule();
    if (native?.openExactAlarmSettings) {
      await native.openExactAlarmSettings();
      return;
    }
  } catch (e) {
    logger.warn('[GUIDED_EXACT_ALARM] openExactAlarmSettings failed — falling back', e);
  }
  await openAppSettingsFallback();
}

/**
 * Battery optimisation exemption (PowerManager.isIgnoringBatteryOptimizations).
 * null when the native method is missing (older build) or the call fails.
 */
export async function isIgnoringBatteryOptimizationsAsync(): Promise<boolean | null> {
  if (Platform.OS !== 'android') return true;
  const native = nativeModule();
  if (!native?.isIgnoringBatteryOptimizations) {
    logger.debug('[GUIDED_BATTERY] native method missing — skipping check');
    return null;
  }
  try {
    return Boolean(await native.isIgnoringBatteryOptimizations());
  } catch (e) {
    logger.warn('[GUIDED_BATTERY] isIgnoringBatteryOptimizations failed', e);
    return null;
  }
}

/**
 * Opens the system battery-optimisation list (ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).
 * Reclaim does not declare REQUEST_IGNORE_BATTERY_OPTIMIZATIONS; the user picks Reclaim there.
 */
export async function openBatteryOptimizationSettingsAsync(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const native = nativeModule();
    if (native?.openBatteryOptimizationSettings) {
      await native.openBatteryOptimizationSettings();
      return;
    }
  } catch (e) {
    logger.warn('[GUIDED_BATTERY] openBatteryOptimizationSettings failed — falling back', e);
  }
  await openAppSettingsFallback();
}

export async function readExactAlarmSnooze(): Promise<ExactAlarmSnooze | null> {
  try {
    if ((await AsyncStorage.getItem(LEGACY_SNOOZE_KEY)) != null) {
      await AsyncStorage.removeItem(LEGACY_SNOOZE_KEY);
    }
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExactAlarmSnooze>;
    if (typeof parsed?.untilMs !== 'number') return null;
    const allowedAtSnooze =
      typeof parsed.allowedAtSnooze === 'boolean' ? parsed.allowedAtSnooze : null;
    return { untilMs: parsed.untilMs, allowedAtSnooze };
  } catch (e) {
    if (__DEV__) logger.debug('[GUIDED_EXACT_ALARM] read snooze failed', e);
    return null;
  }
}

export async function snoozeExactAlarmPrompt(
  durationMs: number,
  allowedAtSnooze: boolean | null,
  nowMs: number = Date.now(),
): Promise<void> {
  try {
    const value: ExactAlarmSnooze = { untilMs: nowMs + durationMs, allowedAtSnooze };
    await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify(value));
  } catch (e) {
    if (__DEV__) logger.debug('[GUIDED_EXACT_ALARM] write snooze failed', e);
  }
}

export async function clearExactAlarmSnooze(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SNOOZE_KEY);
  } catch (e) {
    if (__DEV__) logger.debug('[GUIDED_EXACT_ALARM] clear snooze failed', e);
  }
}
