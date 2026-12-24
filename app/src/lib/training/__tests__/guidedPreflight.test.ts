import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-notifications', () => ({
  setNotificationCategoryAsync: vi.fn(async () => null),
  getNotificationCategoriesAsync: vi.fn(async () => []),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getNotificationChannelAsync: vi.fn(),
  AndroidImportance: { NONE: 2 },
  IosAuthorizationStatus: { AUTHORIZED: 2, PROVISIONAL: 3 },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('@/lib/notifications/NotificationScheduler', () => ({
  ensureReclaimChannels: vi.fn(async () => undefined),
}));

import * as Notifications from 'expo-notifications';
import {
  EXACT_ALARM_SNOOZE_MS,
  guidedPreflightTrace,
  hasBlockingCheck,
  newBlockingIds,
  runGuidedPreflight,
  type GuidedPreflightCheckId,
  type GuidedPreflightDeps,
  type GuidedPreflightResult,
} from '../guidedPreflight';
import {
  registerTrainingNotificationCategories,
  TRAINING_NOTIFICATION_CATEGORIES,
} from '@/lib/notifications/trainingNotificationCategories';
import { isExactAlarmSnoozeActive } from '../exactAlarmGate';

const NOW = Date.parse('2026-12-03T09:00:00.000Z');
const NONE = 2;
const HIGH = 6;
const LOW = 4;

function deps(overrides: Partial<GuidedPreflightDeps> = {}): GuidedPreflightDeps {
  let categories = ['TRAINING_SET', 'TRAINING_REST', 'TRAINING_FINISH'];
  return {
    platform: 'android',
    androidApiLevel: 34,
    getNotificationPermission: async () => ({ granted: true, canAskAgain: true }),
    getChannelImportance: async (id) => (id === 'training' ? HIGH : LOW),
    importanceNone: NONE,
    ensureChannels: async () => undefined,
    listCategoryIds: async () => categories,
    registerTrainingCategories: async () => {
      categories = ['TRAINING_SET', 'TRAINING_REST', 'TRAINING_FINISH'];
    },
    hasActivityRecognition: async () => true,
    activityRecognitionNeverAsk: async () => false,
    canScheduleExactAlarms: async () => true,
    readExactAlarmSnooze: async () => null,
    isIgnoringBatteryOptimizations: async () => true,
    nowMs: () => NOW,
    ...overrides,
  };
}

function status(result: GuidedPreflightResult, id: GuidedPreflightCheckId) {
  return result.checks.find((c) => c.id === id)!;
}

describe('guided preflight matrix', () => {
  it('clean install with everything granted: all ok, no block', async () => {
    const r = await runGuidedPreflight(deps());
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ['notification_permission', 'ok'],
      ['training_channel', 'ok'],
      ['wear_channel', 'ok'],
      ['training_categories', 'ok'],
      ['activity_recognition', 'ok'],
      ['exact_alarms', 'ok'],
      ['battery_optimisation', 'ok'],
    ]);
    expect(hasBlockingCheck(r)).toBe(false);
  });

  it('notification permission denied: block with Allow, or settings when it cannot ask again', async () => {
    const askable = await runGuidedPreflight(
      deps({ getNotificationPermission: async () => ({ granted: false, canAskAgain: true }) }),
    );
    expect(status(askable, 'notification_permission')).toMatchObject({
      status: 'block',
      fix: 'request_notification_permission',
    });
    const permanent = await runGuidedPreflight(
      deps({ getNotificationPermission: async () => ({ granted: false, canAskAgain: false }) }),
    );
    expect(status(permanent, 'notification_permission')).toMatchObject({ status: 'block', fix: 'open_app_settings' });
  });

  it('training channel or Wear channel at importance NONE: block', async () => {
    const r = await runGuidedPreflight(
      deps({ getChannelImportance: async (id) => (id === 'training' ? NONE : LOW) }),
    );
    expect(status(r, 'training_channel')).toMatchObject({ status: 'block', fix: 'open_app_settings' });
    expect(status(r, 'wear_channel').status).toBe('ok');
    const w = await runGuidedPreflight(
      deps({ getChannelImportance: async (id) => (id === 'training-session' ? NONE : HIGH) }),
    );
    expect(status(w, 'wear_channel').status).toBe('block');
    expect(status(w, 'training_channel').status).toBe('ok');
  });

  it('missing channel is recreated before judging', async () => {
    let created = false;
    const r = await runGuidedPreflight(
      deps({
        getChannelImportance: async () => (created ? HIGH : null),
        ensureChannels: async () => {
          created = true;
        },
      }),
    );
    expect(status(r, 'training_channel').status).toBe('ok');
    expect(status(r, 'wear_channel').status).toBe('ok');
  });

  it('missing categories are re-registered and never block (no downgrade)', async () => {
    const register = vi.fn();
    let ids: string[] = [];
    const r = await runGuidedPreflight(
      deps({
        listCategoryIds: async () => ids,
        registerTrainingCategories: async () => {
          register();
          ids = ['TRAINING_SET', 'TRAINING_REST', 'TRAINING_FINISH'];
        },
      }),
    );
    expect(register).toHaveBeenCalledTimes(1);
    expect(status(r, 'training_categories')).toMatchObject({ status: 'ok', reregistered: true });
    expect(hasBlockingCheck(r)).toBe(false);

    const stillMissing = await runGuidedPreflight(
      deps({ listCategoryIds: async () => [], registerTrainingCategories: async () => undefined }),
    );
    expect(status(stillMissing, 'training_categories').status).toBe('warn');
    expect(hasBlockingCheck(stillMissing)).toBe(false);
  });

  it('re-registration uses the shared definition and keeps SKIP_SET', async () => {
    await registerTrainingNotificationCategories();
    const calls = vi.mocked(Notifications.setNotificationCategoryAsync).mock.calls;
    const set = calls.find((c) => c[0] === 'TRAINING_SET');
    const rest = calls.find((c) => c[0] === 'TRAINING_REST');
    expect(set?.[1].map((a: { identifier: string }) => a.identifier)).toEqual(['SET_DONE', 'SKIP_SET', 'EDIT_SET']);
    expect(rest?.[1].map((a: { identifier: string }) => a.identifier)).toEqual(['NEXT_SET']);
    expect(TRAINING_NOTIFICATION_CATEGORIES.map((c) => c.identifier)).toEqual(['TRAINING_SET', 'TRAINING_REST', 'TRAINING_FINISH']);
  });

  it('activity recognition: block with Allow; permanent denial opens app settings; pre-Android 10 ok', async () => {
    const denied = await runGuidedPreflight(deps({ hasActivityRecognition: async () => false }));
    expect(status(denied, 'activity_recognition')).toMatchObject({
      status: 'block',
      fix: 'request_activity_recognition',
    });
    const permanent = await runGuidedPreflight(
      deps({ hasActivityRecognition: async () => false, activityRecognitionNeverAsk: async () => true }),
    );
    expect(status(permanent, 'activity_recognition')).toMatchObject({ status: 'block', fix: 'open_app_settings' });
    const old = await runGuidedPreflight(deps({ androidApiLevel: 28, hasActivityRecognition: async () => false }));
    expect(status(old, 'activity_recognition').status).toBe('ok');
  });

  it('exact alarms denied: warn (never block); snooze expires and lapses on status change', async () => {
    const r = await runGuidedPreflight(deps({ canScheduleExactAlarms: async () => false }));
    expect(status(r, 'exact_alarms')).toMatchObject({ status: 'warn', fix: 'open_exact_alarm_settings' });
    expect(status(r, 'exact_alarms').snoozedUntil).toBeUndefined();
    expect(hasBlockingCheck(r)).toBe(false);

    const snooze = { untilMs: NOW + EXACT_ALARM_SNOOZE_MS, allowedAtSnooze: false };
    const snoozed = await runGuidedPreflight(
      deps({ canScheduleExactAlarms: async () => false, readExactAlarmSnooze: async () => snooze }),
    );
    expect(status(snoozed, 'exact_alarms').snoozedUntil).toBe(new Date(snooze.untilMs).toISOString());

    expect(isExactAlarmSnoozeActive(snooze, false, NOW + EXACT_ALARM_SNOOZE_MS)).toBe(false);
    expect(isExactAlarmSnoozeActive(snooze, null, NOW)).toBe(false);
    expect(isExactAlarmSnoozeActive({ untilMs: NOW + 1, allowedAtSnooze: true }, false, NOW)).toBe(false);
    expect(isExactAlarmSnoozeActive(snooze, false, NOW)).toBe(true);
  });

  it('battery optimisation active: warn; native method missing: ok (not checkable)', async () => {
    const r = await runGuidedPreflight(deps({ isIgnoringBatteryOptimizations: async () => false }));
    expect(status(r, 'battery_optimisation')).toMatchObject({
      status: 'warn',
      fix: 'open_battery_optimisation_settings',
    });
    const missing = await runGuidedPreflight(deps({ isIgnoringBatteryOptimizations: async () => null }));
    expect(status(missing, 'battery_optimisation').status).toBe('ok');
  });

  it('a check that throws is reported as warn, not ok and not block', async () => {
    const r = await runGuidedPreflight(
      deps({ isIgnoringBatteryOptimizations: async () => { throw new Error('bridge'); } }),
    );
    expect(status(r, 'battery_optimisation').status).toBe('warn');
  });

  it('non-Android: only the notification permission matters', async () => {
    const r = await runGuidedPreflight(
      deps({
        platform: 'ios',
        androidApiLevel: null,
        hasActivityRecognition: async () => false,
        canScheduleExactAlarms: async () => false,
        getChannelImportance: async () => null,
      }),
    );
    expect(r.checks.filter((c) => c.status !== 'ok')).toEqual([]);
  });

  it('trace and new-block detection for the resume banner', async () => {
    const ok = await runGuidedPreflight(deps());
    const blocked = await runGuidedPreflight(deps({ hasActivityRecognition: async () => false }));
    expect(newBlockingIds(ok, blocked)).toEqual(['activity_recognition']);
    expect(newBlockingIds(blocked, blocked)).toEqual([]);
    expect(guidedPreflightTrace(blocked, 'normal_chosen_by_user')).toMatchObject({
      outcome: 'normal_chosen_by_user',
      checkedAt: new Date(NOW).toISOString(),
      checks: expect.arrayContaining([{ id: 'activity_recognition', status: 'block' }]),
    });
  });
});
