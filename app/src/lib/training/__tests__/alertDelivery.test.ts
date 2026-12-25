/** Rest alerts: delivery log, recheck after an app update, session read, and how the alert is built (N-0079). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  telemetry: vi.fn(async (_event: unknown) => undefined),
  exact: true as boolean | null,
  battery: true as boolean | null,
  permission: 'ok' as 'ok' | 'block',
  build: '1.0.6+16+abc1234',
  clearSnooze: vi.fn(async () => undefined),
  getTrainingSession: vi.fn(),
  queue: [] as unknown[],
}));

vi.mock('@/lib/training/localSessionStore', () => ({
  forgetLocalSession: async () => {}, markLocalSessionEnded: async () => {}, markLocalSessionStarted: async () => {}, keepLocalSession: async () => {},
  loadLocalSession: async () => null, listLocalSessions: async () => [], keepOpenSessionsOnPhone: () => {}, withLocalSessions: (rows: unknown) => rows,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => mocks.disk.get(key) ?? null,
    setItem: async (key: string, value: string) => { mocks.disk.set(key, value); },
    removeItem: async (key: string) => { mocks.disk.delete(key); },
  },
}));
vi.mock('@/lib/telemetry', () => ({ logTelemetry: mocks.telemetry }));
vi.mock('@/lib/buildInfo', () => ({ buildId: () => mocks.build }));
vi.mock('@/lib/training/exactAlarmGate', () => ({
  canScheduleExactAlarmsAsync: async () => mocks.exact,
  isIgnoringBatteryOptimizationsAsync: async () => mocks.battery,
  clearExactAlarmSnooze: mocks.clearSnooze,
}));
vi.mock('@/lib/training/guidedSessionFgs', () => ({ isGuidedSessionFgsRunning: () => true }));
vi.mock('@/lib/training/guidedPreflight', () => ({
  runGuidedPreflight: async () => ({
    checkedAt: 'now',
    checks: [
      { id: 'notification_permission', status: mocks.permission, message: '' },
      { id: 'wear_channel', status: 'block', message: '' },
      { id: 'exact_alarms', status: mocks.exact ? 'ok' : 'warn', message: '' },
      { id: 'battery_optimisation', status: mocks.battery ? 'ok' : 'warn', message: '' },
    ],
  }),
}));
vi.mock('@/lib/api', () => ({ getTrainingSession: mocks.getTrainingSession }));
vi.mock('@/lib/training/offlineQueue', () => ({ loadOfflineQueue: async () => mocks.queue }));

import { queryClient } from '@/lib/queryClient';
import { finishAlertSetupRecheck, recheckAlertSetupAfterUpdate } from '@/lib/training/alertSetupRecheck';
import { GUIDED_SESSION_CACHE_MAX_AGE_MS, readGuidedSession } from '@/lib/training/guidedSessionRead';
import { logRestAlert, logRestAlertFromNotification, resetRestAlertLogForTests } from '@/lib/training/restAlertLog';

const SCHEDULED = '2026-12-24T10:00:00.000Z';
const at = (ms: number) => Date.parse(SCHEDULED) + ms;
const settle = () => new Promise((done) => setTimeout(done, 20));

beforeEach(() => {
  mocks.disk.clear();
  mocks.telemetry.mockClear();
  mocks.clearSnooze.mockClear();
  mocks.getTrainingSession.mockReset();
  mocks.queue = [];
  Object.assign(mocks, { exact: true, battery: true, permission: 'ok', build: '1.0.6+16+abc1234' });
  resetRestAlertLogForTests();
  queryClient.clear();
});

describe('guided_rest_alert delivery log', () => {
  it('writes every field once, also after a restart', async () => {
    mocks.battery = false;
    logRestAlert({ sessionId: 's1', scheduledAt: SCHEDULED, presentedAtMs: at(850), source: 'fgs_timer' });
    await vi.waitFor(() => expect(mocks.telemetry).toHaveBeenCalledTimes(1));
    expect(mocks.telemetry).toHaveBeenCalledWith({
      name: 'guided_rest_alert',
      properties: {
        scheduledAt: SCHEDULED,
        presentedAt: '2026-12-24T10:00:00.850Z',
        delayMs: 850,
        source: 'fgs_timer',
        exactAlarmGranted: true,
        batteryOptimised: true,
        fgsRunning: true,
      },
    });
    resetRestAlertLogForTests();
    logRestAlert({ sessionId: 's1', scheduledAt: SCHEDULED, presentedAtMs: at(5000), source: 'os_alarm' });
    await settle();
    expect(mocks.telemetry).toHaveBeenCalledTimes(1);
  });

  it('logs an alert Android showed itself, and nothing else', async () => {
    const shown = (title: string, data: Record<string, unknown>) => ({
      date: at(1200), request: { content: { title, data: { sessionId: 's1', scheduledAt: SCHEDULED, ...data } } },
    });
    logRestAlertFromNotification(shown('Session started', {}));
    logRestAlertFromNotification(shown('Rest complete', { deliverNow: true }));
    logRestAlertFromNotification(shown('Rest complete', { scheduledAt: undefined }));
    await settle();
    expect(mocks.telemetry).not.toHaveBeenCalled();
    logRestAlertFromNotification(shown('Rest complete', {}));
    await vi.waitFor(() => expect(mocks.telemetry).toHaveBeenCalledTimes(1));
    expect(mocks.telemetry.mock.calls[0][0]).toMatchObject({ properties: { source: 'os_alarm', delayMs: 1200 } });
  });
});

describe('recheck after an app update', () => {
  it('clears the snooze once per build and shows only what needs attention, until dismissed', async () => {
    mocks.exact = false;
    const result = await recheckAlertSetupAfterUpdate();
    expect(result?.checks.map((c) => c.id)).toEqual(['notification_permission', 'exact_alarms', 'battery_optimisation']);
    expect(mocks.clearSnooze).toHaveBeenCalledTimes(1);
    expect(await recheckAlertSetupAfterUpdate()).not.toBeNull();
    expect(mocks.clearSnooze).toHaveBeenCalledTimes(1);
    await finishAlertSetupRecheck();
    expect(await recheckAlertSetupAfterUpdate()).toBeNull();

    mocks.build = '1.0.6+16+def5678';
    expect(await recheckAlertSetupAfterUpdate()).not.toBeNull();
    expect(mocks.clearSnooze).toHaveBeenCalledTimes(2);
  });

  it('stays quiet when everything is allowed', async () => {
    expect(await recheckAlertSetupAfterUpdate()).toBeNull();
    mocks.permission = 'block';
    expect(await recheckAlertSetupAfterUpdate()).toBeNull();
  });
});

describe('readGuidedSession', () => {
  const key = ['training:session', 's1'];
  const rows = (sets: unknown[] = []) => ({
    session: { id: 's1', ended_at: null },
    items: [{ id: 'i1', planned: { sets: [] }, performed: { sets } }],
  });

  it('uses a recent copy without the network and adds sets that are still queued', async () => {
    queryClient.setQueryData(key, rows([{ setIndex: 1, weight: 50, reps: 8, completedAt: SCHEDULED }]));
    mocks.queue = [{ type: 'insertSetLog', id: 'q', sessionItemId: 'i1', payload: { setIndex: 2, weight: 50, reps: 7 }, timestamp: SCHEDULED }];
    const { items } = await readGuidedSession('s1');
    expect(items[0].performed?.sets.map((s: { setIndex: number }) => s.setIndex)).toEqual([1, 2]);
    expect(mocks.getTrainingSession).not.toHaveBeenCalled();
  });

  it('reads the server when the copy is old or missing, and falls back to an old copy', async () => {
    mocks.getTrainingSession.mockResolvedValue(rows());
    await readGuidedSession('s1');
    expect(mocks.getTrainingSession).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(key)).toBeTruthy();

    queryClient.setQueryData(key, rows(), { updatedAt: Date.now() - GUIDED_SESSION_CACHE_MAX_AGE_MS - 1 });
    mocks.getTrainingSession.mockRejectedValue(new Error('offline'));
    expect((await readGuidedSession('s1')).items).toHaveLength(1);
    queryClient.clear();
    await expect(readGuidedSession('s1')).rejects.toThrow('offline');
  });
});

describe('the rest alert can reach the watch', () => {
  const app = resolve(__dirname, '../../../..');
  const read = (path: string) => readFileSync(resolve(app, path), 'utf8');
  const scheduler = read('src/lib/notifications/NotificationScheduler.ts');
  const builder = read(
    'node_modules/expo-notifications/android/src/main/java/expo/modules/notifications/notifications/presentation/builders/ExpoNotificationBuilder.kt',
  );

  it('uses the high-importance training channel with vibration', () => {
    const channel = scheduler.slice(scheduler.indexOf("setNotificationChannelAsync('training',"));
    const body = channel.slice(0, channel.indexOf('});'));
    expect(body).toContain('AndroidImportance.HIGH');
    expect(body).toContain('vibrationPattern');
    expect(read('src/lib/notifications/trainingTimedPlan.ts')).toContain("channelId: 'training'");
  });

  it('is not ongoing, local-only or alert-once', () => {
    const training = scheduler.slice(
      scheduler.indexOf("if (d?.type === 'TRAINING_REST' || d?.type === 'TRAINING_SET')"),
      scheduler.indexOf("if (d?.type === 'TRAINING_REST' || d?.type === 'TRAINING_SET')") + 2600,
    );
    expect(training).not.toContain('sticky');
    expect(builder).toContain('setOngoing(content.isSticky)');
    expect(builder).not.toMatch(/setLocalOnly|setOnlyAlertOnce/);
  });

  it('removes the previous alert first, so the next one is a new notification', () => {
    const source = read('src/lib/notifications/trainingNotificationScheduler.ts');
    const timed = source.slice(source.indexOf('export async function scheduleTrainingTimedPrompt'));
    expect(timed.indexOf('await dismissTrainingTimedPresented(')).toBeGreaterThan(0);
    expect(timed.indexOf('await dismissTrainingTimedPresented(')).toBeLessThan(timed.indexOf('await setIntent('));
  });
});
