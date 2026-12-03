import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, { logicalKey: string; data: Record<string, any>; createdAt: string }>());
const reconcile = vi.hoisted(() => vi.fn(async () => undefined));
const cancelTimer = vi.hoisted(() => vi.fn());

vi.mock('../NotificationIntentStore', () => ({
  setIntent: vi.fn(async (key: string, data: Record<string, any>) => {
    store.set(key, { logicalKey: key, data, createdAt: new Date().toISOString() });
  }),
  clearIntent: vi.fn(async (key: string) => {
    store.delete(key);
  }),
  clearIntentsByPrefix: vi.fn(),
  getIntent: vi.fn(async (key: string) => store.get(key) ?? null),
  acknowledgeIntentDelivery: vi.fn(),
}));
vi.mock('../NotificationScheduler', () => ({ reconcileNotifications: reconcile }));
vi.mock('@/lib/training/guidedRestEndTimer', () => ({
  cancelGuidedRestEndTimer: cancelTimer,
  armGuidedRestEndTimer: vi.fn(),
}));
vi.mock('expo-notifications', () => ({ dismissNotificationAsync: vi.fn() }));

import {
  promoteGuidedStartPromptToNow,
  scheduleTrainingTimedPrompt,
  trainingNowIntentKey,
  trainingTimedIntentKey,
} from '../trainingNotificationScheduler';

const SESSION = 'training_1';
const NOW = Date.parse('2026-12-03T09:00:00.000Z');

describe('promoteGuidedStartPromptToNow (N-0075 A5)', () => {
  beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
  });

  async function schedulePrepPrompt(fireAtMs: number) {
    await scheduleTrainingTimedPrompt(
      { sessionId: SESSION, kind: 'set', title: 'Session started', body: 'Bench press · set 1', fireAtMs },
      { deferReconcile: true },
    );
    reconcile.mockClear();
  }

  it('prep complete swaps timed -> now with one reconcile and no duplicate intent', async () => {
    await schedulePrepPrompt(NOW + 20_000);
    const result = await promoteGuidedStartPromptToNow(SESSION, NOW);
    expect(result).toBe('promoted');
    expect(store.has(trainingTimedIntentKey(SESSION))).toBe(false);
    const now = store.get(trainingNowIntentKey(SESSION));
    expect(now?.data).toMatchObject({
      type: 'TRAINING_SET',
      sessionId: SESSION,
      title: 'Session started',
      body: 'Bench press · set 1',
      issuedAt: new Date(NOW).toISOString(),
    });
    expect(now?.data.scheduledAt).toBeUndefined();
    expect([...store.keys()].filter((k) => k.includes(SESSION))).toEqual([trainingNowIntentKey(SESSION)]);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(cancelTimer).toHaveBeenCalledWith(SESSION, 'prep_complete_promote');
  });

  it('leaves an already-due or already-fired timed prompt alone', async () => {
    await schedulePrepPrompt(NOW - 1);
    expect(await promoteGuidedStartPromptToNow(SESSION, NOW)).toBe('already_delivered');
    expect(store.has(trainingNowIntentKey(SESSION))).toBe(false);
    expect(reconcile).not.toHaveBeenCalled();

    store.clear();
    await schedulePrepPrompt(NOW + 20_000);
    store.get(trainingTimedIntentKey(SESSION))!.data.firedAt = new Date(NOW).toISOString();
    expect(await promoteGuidedStartPromptToNow(SESSION, NOW)).toBe('already_delivered');
  });

  it('an existing now prompt wins; only the timed slot is dropped', async () => {
    await schedulePrepPrompt(NOW + 20_000);
    store.set(trainingNowIntentKey(SESSION), {
      logicalKey: trainingNowIntentKey(SESSION),
      data: { type: 'TRAINING_REST', sessionId: SESSION, title: 'Rest', body: 'r' },
      createdAt: '',
    });
    expect(await promoteGuidedStartPromptToNow(SESSION, NOW)).toBe('now_prompt_exists');
    expect(store.get(trainingNowIntentKey(SESSION))?.data.type).toBe('TRAINING_REST');
    expect(store.has(trainingTimedIntentKey(SESSION))).toBe(false);
  });

  it('no timed intent: no-op', async () => {
    expect(await promoteGuidedStartPromptToNow(SESSION, NOW)).toBe('no_timed_intent');
    expect(reconcile).not.toHaveBeenCalled();
  });
});
