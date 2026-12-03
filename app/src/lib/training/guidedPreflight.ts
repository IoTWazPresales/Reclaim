/**
 * Guided-session preflight (N-0075 A4).
 *
 * Runs before the guided prep countdown, on resume of a guided session and when the
 * app returns to the foreground during one. Returns one entry per check:
 *
 *   notification_permission  block  — no prompts can reach the phone or watch
 *   training_channel         block  — 'training' channel (set / rest prompts) disabled
 *   wear_channel             block  — 'training-session' channel (ongoing tile Wear acts on) disabled
 *   training_categories      ok/warn — TRAINING_SET / TRAINING_REST re-registered from the
 *                                      one shared definition when missing; never a block
 *   activity_recognition     block  — the guided foreground service refuses to start without it
 *   exact_alarms             warn   — rest-end OS alarm is best-effort; FGS timer stays primary
 *   battery_optimisation     warn   — Android may stop background delivery
 *
 * A block never silently turns a guided start into a normal one: the Session Preview
 * shows a Fix per item and an explicit "Start in Normal". Results are stored in
 * decision_trace.guidedPreflight.
 *
 * Permission *requests* happen only through runGuidedPreflightFix (user tapped Fix).
 * The foreground service no longer requests ACTIVITY_RECOGNITION itself.
 */
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { logger } from '@/lib/logger';
import { ensureReclaimChannels } from '@/lib/notifications/NotificationScheduler';
import {
  TRAINING_CATEGORY_IDS,
  registerTrainingNotificationCategories,
} from '@/lib/notifications/trainingNotificationCategories';
import type {
  GuidedPreflightCheck,
  GuidedPreflightCheckId,
  GuidedPreflightFix,
  GuidedPreflightResult,
} from '@/lib/training/guidedPreflightModel';
import {
  canScheduleExactAlarmsAsync,
  isExactAlarmSnoozeActive,
  isIgnoringBatteryOptimizationsAsync,
  openBatteryOptimizationSettingsAsync,
  openExactAlarmSettingsAsync,
  readExactAlarmSnooze,
  snoozeExactAlarmPrompt,
  type ExactAlarmSnooze,
} from '@/lib/training/exactAlarmGate';

// ── N-0075 policy block ──────────────────────────────────────────────────────
// Product choices (not science; nothing here is cited in ROUTINE_AUDIT.md).
/**
 * "Not now" on the exact-alarm warning hides it for this long, then it shows again.
 * Replaces the permanent snooze (v1) that hid the warning forever after one tap.
 * Seven days: long enough not to nag on every session of a typical training week,
 * short enough that a lifter who forgot is reminded within the next week.
 */
export const EXACT_ALARM_SNOOZE_DAYS = 7;
export const EXACT_ALARM_SNOOZE_MS = EXACT_ALARM_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
/** Android API level where ACTIVITY_RECOGNITION became a runtime permission (Android 10). */
export const ACTIVITY_RECOGNITION_MIN_API = 29;
// ─────────────────────────────────────────────────────────────────────────────

/** Training prompt channel (TRAINING_SET / TRAINING_REST / TRAINING_STALE). */
export const TRAINING_CHANNEL_ID = 'training';
/** Ongoing guided-session tile; Wear relays its actions. */
export const WEAR_TRAINING_CHANNEL_ID = 'training-session';

const ACTIVITY_NEVER_ASK_KEY = '@reclaim/guided_activity_recognition_never_ask_v1';

export {
  GUIDED_PREFLIGHT_FIX_LABELS,
  GUIDED_PREFLIGHT_LABELS,
  blockingChecks,
  hasBlockingCheck,
  newBlockingIds,
} from '@/lib/training/guidedPreflightModel';
export type {
  GuidedPreflightCheck,
  GuidedPreflightCheckId,
  GuidedPreflightFix,
  GuidedPreflightResult,
  GuidedPreflightStatus,
} from '@/lib/training/guidedPreflightModel';

export type GuidedPreflightDeps = {
  platform: string;
  androidApiLevel: number | null;
  getNotificationPermission: () => Promise<{ granted: boolean; canAskAgain: boolean }>;
  /** null = channel missing. */
  getChannelImportance: (channelId: string) => Promise<number | null>;
  /** Importance value meaning "blocked by the user" (AndroidImportance.NONE). */
  importanceNone: number;
  ensureChannels: () => Promise<void>;
  listCategoryIds: () => Promise<string[]>;
  registerTrainingCategories: () => Promise<void>;
  hasActivityRecognition: () => Promise<boolean>;
  activityRecognitionNeverAsk: () => Promise<boolean>;
  canScheduleExactAlarms: () => Promise<boolean | null>;
  readExactAlarmSnooze: () => Promise<ExactAlarmSnooze | null>;
  isIgnoringBatteryOptimizations: () => Promise<boolean | null>;
  nowMs: () => number;
};

const NOT_NEEDED = 'Not needed on this device.';

async function checkNotificationPermission(d: GuidedPreflightDeps): Promise<GuidedPreflightCheck> {
  const perm = await d.getNotificationPermission();
  if (perm.granted) {
    return { id: 'notification_permission', status: 'ok', message: 'Notifications are allowed.' };
  }
  return {
    id: 'notification_permission',
    status: 'block',
    message: 'Guided sessions send each set and rest to your phone and watch. Allow notifications to use Guided.',
    fix: perm.canAskAgain ? 'request_notification_permission' : 'open_app_settings',
  };
}

async function checkChannel(
  d: GuidedPreflightDeps,
  id: 'training_channel' | 'wear_channel',
  channelId: string,
  notificationsGranted: boolean,
): Promise<GuidedPreflightCheck> {
  if (d.platform !== 'android') return { id, status: 'ok', message: NOT_NEEDED };
  let importance = await d.getChannelImportance(channelId);
  if (importance == null) {
    await d.ensureChannels();
    importance = await d.getChannelImportance(channelId);
  }
  if (importance != null && importance !== d.importanceNone) {
    return { id, status: 'ok', message: 'Turned on.' };
  }
  if (importance == null && !notificationsGranted) {
    // Channels are created at launch; without permission some devices report none yet.
    return {
      id,
      status: 'block',
      message: 'Available once notifications are allowed.',
      fix: 'request_notification_permission',
    };
  }
  return {
    id,
    status: 'block',
    message:
      id === 'training_channel'
        ? 'Training alerts are turned off for Reclaim. Turn on the “Training” notification category.'
        : 'The training session tile is turned off for Reclaim. Turn on the “Training session” notification category so your watch can act on it.',
    fix: 'open_app_settings',
  };
}

async function checkCategories(d: GuidedPreflightDeps): Promise<GuidedPreflightCheck> {
  const missing = (ids: string[]) => TRAINING_CATEGORY_IDS.filter((c) => !ids.includes(c));
  const before = missing(await d.listCategoryIds());
  if (before.length === 0) {
    return { id: 'training_categories', status: 'ok', message: 'Done, Skip and Next set buttons are ready.' };
  }
  await d.registerTrainingCategories();
  const after = missing(await d.listCategoryIds());
  if (after.length === 0) {
    return {
      id: 'training_categories',
      status: 'ok',
      message: 'Done, Skip and Next set buttons were set up again.',
      reregistered: true,
    };
  }
  // Never a reason to downgrade: prompts still arrive; only their buttons may be missing.
  return {
    id: 'training_categories',
    status: 'warn',
    message: 'Set and rest buttons could not be set up; prompts still arrive. Restart Reclaim if buttons are missing.',
    reregistered: true,
  };
}

async function checkActivityRecognition(d: GuidedPreflightDeps): Promise<GuidedPreflightCheck> {
  const id = 'activity_recognition' as const;
  if (d.platform !== 'android') return { id, status: 'ok', message: NOT_NEEDED };
  if (d.androidApiLevel != null && d.androidApiLevel < ACTIVITY_RECOGNITION_MIN_API) {
    return { id, status: 'ok', message: NOT_NEEDED };
  }
  if (await d.hasActivityRecognition()) {
    return { id, status: 'ok', message: 'Allowed.' };
  }
  const neverAsk = await d.activityRecognitionNeverAsk();
  return {
    id,
    status: 'block',
    message: neverAsk
      ? 'Physical activity is denied. Allow it in Reclaim’s app settings so guidance keeps running with the screen off.'
      : 'Guided sessions keep running with the screen off only with physical-activity permission.',
    fix: neverAsk ? 'open_app_settings' : 'request_activity_recognition',
  };
}

async function checkExactAlarms(d: GuidedPreflightDeps): Promise<GuidedPreflightCheck> {
  const id = 'exact_alarms' as const;
  if (d.platform !== 'android') return { id, status: 'ok', message: NOT_NEEDED };
  const allowed = await d.canScheduleExactAlarms();
  if (allowed === true) return { id, status: 'ok', message: 'Allowed.' };
  if (allowed === null) {
    return { id, status: 'ok', message: 'Could not be checked on this build; rest timing stays on.' };
  }
  const snooze = await d.readExactAlarmSnooze();
  const snoozed = isExactAlarmSnoozeActive(snooze, allowed, d.nowMs());
  return {
    id,
    status: 'warn',
    message: 'Rest-end alerts can arrive late while the phone is locked. Allow Alarms & reminders for exact timing.',
    fix: 'open_exact_alarm_settings',
    ...(snoozed && snooze ? { snoozedUntil: new Date(snooze.untilMs).toISOString() } : {}),
  };
}

async function checkBattery(d: GuidedPreflightDeps): Promise<GuidedPreflightCheck> {
  const id = 'battery_optimisation' as const;
  if (d.platform !== 'android') return { id, status: 'ok', message: NOT_NEEDED };
  const ignoring = await d.isIgnoringBatteryOptimizations();
  if (ignoring === true) return { id, status: 'ok', message: 'Reclaim is not battery-restricted.' };
  if (ignoring === null) {
    return { id, status: 'ok', message: 'Could not be checked on this build.' };
  }
  return {
    id,
    status: 'warn',
    message: 'Battery optimisation can delay or stop guidance in the background. Choose “Don’t optimise” for Reclaim.',
    fix: 'open_battery_optimisation_settings',
  };
}

async function safe(
  id: GuidedPreflightCheckId,
  run: () => Promise<GuidedPreflightCheck>,
): Promise<GuidedPreflightCheck> {
  try {
    return await run();
  } catch (e) {
    logger.warn('[GUIDED_PREFLIGHT] check failed', { id, error: e });
    // A check that cannot run is reported, not assumed fine and not a block.
    return { id, status: 'warn', message: 'Could not be checked.' };
  }
}

export async function runGuidedPreflight(
  deps: GuidedPreflightDeps = defaultGuidedPreflightDeps(),
): Promise<GuidedPreflightResult> {
  const permission = await safe('notification_permission', () => checkNotificationPermission(deps));
  const granted = permission.status === 'ok';
  const checks: GuidedPreflightCheck[] = [
    permission,
    await safe('training_channel', () => checkChannel(deps, 'training_channel', TRAINING_CHANNEL_ID, granted)),
    await safe('wear_channel', () => checkChannel(deps, 'wear_channel', WEAR_TRAINING_CHANNEL_ID, granted)),
    await safe('training_categories', () => checkCategories(deps)),
    await safe('activity_recognition', () => checkActivityRecognition(deps)),
    await safe('exact_alarms', () => checkExactAlarms(deps)),
    await safe('battery_optimisation', () => checkBattery(deps)),
  ];
  const result = { checks, checkedAt: new Date(deps.nowMs()).toISOString() };
  logger.debug('[GUIDED_PREFLIGHT] result', {
    statuses: Object.fromEntries(checks.map((c) => [c.id, c.status])),
  });
  return result;
}

/** decision_trace.guidedPreflight payload. */
export function guidedPreflightTrace(
  result: GuidedPreflightResult,
  outcome: 'guided' | 'normal_chosen_by_user',
): Record<string, unknown> {
  return {
    checkedAt: result.checkedAt,
    outcome,
    checks: result.checks.map((c) => ({
      id: c.id,
      status: c.status,
      ...(c.snoozedUntil ? { snoozedUntil: c.snoozedUntil } : {}),
      ...(c.reregistered ? { reregistered: true } : {}),
    })),
  };
}

export function defaultGuidedPreflightDeps(): GuidedPreflightDeps {
  return {
    platform: Platform.OS,
    androidApiLevel: Platform.OS === 'android' && typeof Platform.Version === 'number' ? Platform.Version : null,
    getNotificationPermission: async () => {
      const perm = await Notifications.getPermissionsAsync();
      const granted =
        perm.granted ||
        perm.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED ||
        perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
      return { granted, canAskAgain: perm.canAskAgain !== false };
    },
    getChannelImportance: async (channelId) => {
      const channel = await Notifications.getNotificationChannelAsync(channelId);
      return channel ? channel.importance : null;
    },
    importanceNone: Notifications.AndroidImportance.NONE,
    ensureChannels: ensureReclaimChannels,
    listCategoryIds: async () =>
      (await Notifications.getNotificationCategoriesAsync()).map((c) => c.identifier),
    registerTrainingCategories: registerTrainingNotificationCategories,
    hasActivityRecognition: () =>
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION),
    activityRecognitionNeverAsk: async () => {
      try {
        return (await AsyncStorage.getItem(ACTIVITY_NEVER_ASK_KEY)) === '1';
      } catch (e) {
        if (__DEV__) logger.debug('[GUIDED_PREFLIGHT] read never-ask flag failed', e);
        return false;
      }
    },
    canScheduleExactAlarms: canScheduleExactAlarmsAsync,
    readExactAlarmSnooze,
    isIgnoringBatteryOptimizations: isIgnoringBatteryOptimizationsAsync,
    nowMs: () => Date.now(),
  };
}

/**
 * Ask for ACTIVITY_RECOGNITION from a user action (preflight Fix, or starting a run in the
 * app). Records a permanent denial so the preflight offers app settings instead.
 * True when granted (or not a runtime permission on this device).
 */
export async function requestActivityRecognition(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (typeof Platform.Version === 'number' && Platform.Version < ACTIVITY_RECOGNITION_MIN_API) return true;
  try {
    if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION)) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION, {
      title: 'Physical activity',
      message:
        'Reclaim needs activity recognition while a guided session is open so training updates can run with the screen off.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    });
    if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      await AsyncStorage.setItem(ACTIVITY_NEVER_ASK_KEY, '1');
    } else if (result === PermissionsAndroid.RESULTS.GRANTED) {
      await AsyncStorage.removeItem(ACTIVITY_NEVER_ASK_KEY);
    }
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch (e) {
    logger.warn('[GUIDED_PREFLIGHT] ACTIVITY_RECOGNITION request failed', e);
    return false;
  }
}

/** Perform one Fix (user tapped it). The caller re-runs the preflight afterwards. */
export async function runGuidedPreflightFix(fix: GuidedPreflightFix): Promise<void> {
  try {
    switch (fix) {
      case 'request_notification_permission': {
        await Notifications.requestPermissionsAsync();
        await ensureReclaimChannels();
        return;
      }
      case 'request_activity_recognition':
        await requestActivityRecognition();
        return;
      case 'open_exact_alarm_settings':
        await openExactAlarmSettingsAsync();
        return;
      case 'open_battery_optimisation_settings':
        await openBatteryOptimizationSettingsAsync();
        return;
      case 'open_app_settings':
        await Linking.openSettings();
        return;
    }
  } catch (e) {
    logger.warn('[GUIDED_PREFLIGHT] fix failed', { fix, error: e });
  }
}

/** "Not now" on the exact-alarm warning: expiring snooze tied to the current status. */
export async function snoozeExactAlarmWarning(nowMs: number = Date.now()): Promise<void> {
  const allowed = await canScheduleExactAlarmsAsync();
  await snoozeExactAlarmPrompt(EXACT_ALARM_SNOOZE_MS, allowed, nowMs);
}
