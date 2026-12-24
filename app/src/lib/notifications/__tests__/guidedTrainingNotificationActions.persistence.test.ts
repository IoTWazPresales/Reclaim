import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { NotificationResponse } from 'expo-notifications';

const persistMocks = vi.hoisted(() => ({
  applySetCompletion: vi.fn(),
  applySetSkip: vi.fn(),
  patchSessionItemPerformedInCache: vi.fn(),
  wasActionProcessed: vi.fn(),
  markActionProcessed: vi.fn(),
  reconcileNotifications: vi.fn(),
  clearTrainingIntentsForSession: vi.fn(),
  loadGuidedTrainingNotificationWorkChain: vi.fn(),
  scheduleGuidedTrainingAfterSetPersist: vi.fn(),
  scheduleGuidedTrainingNextSetFromDb: vi.fn(),
  getIntent: vi.fn(async (_key?: string): Promise<any> => null),
}));

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => disk.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { disk.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { disk.delete(key); }),
  },
}));
vi.mock('@/lib/training/idleSessionClose', () => ({
  recordSetActivity: vi.fn(async () => undefined),
}));
vi.mock('@/lib/notifications/trainingFinishNotificationActions', () => ({
  applyTrainingFinishAction: vi.fn(async () => 'ignored'),
}));
vi.mock('@/lib/training/applySetCompletion', () => ({
  applySetCompletion: (...args: unknown[]) => persistMocks.applySetCompletion(...args),
  applySetSkip: (...args: unknown[]) => persistMocks.applySetSkip(...args),
}));

vi.mock('@/lib/training/sessionQueryPatch', () => ({
  patchSessionItemPerformedInCache: (...args: unknown[]) =>
    persistMocks.patchSessionItemPerformedInCache(...args),
  patchSetLogInCache: vi.fn(),
}));

vi.mock('@/lib/notifications/ActionIdempotencyStore', () => ({
  wasActionProcessed: (...args: unknown[]) => persistMocks.wasActionProcessed(...args),
  markActionProcessed: (...args: unknown[]) => persistMocks.markActionProcessed(...args),
}));

vi.mock('@/lib/notifications/NotificationIntentStore', () => ({
  setIntent: vi.fn(),
  clearIntent: vi.fn(),
  hasIntent: vi.fn(async () => true),
  getIntent: (key: string) => persistMocks.getIntent(key),
}));

vi.mock('@/lib/notifications/trainingNotificationScheduler', () => ({
  clearTrainingIntentsForSession: (...args: unknown[]) =>
    persistMocks.clearTrainingIntentsForSession(...args),
}));

vi.mock('@/lib/notifications/NotificationScheduler', () => ({
  reconcileNotifications: (...args: unknown[]) => persistMocks.reconcileNotifications(...args),
}));

vi.mock('@/lib/training/scheduleGuidedTrainingAfterSetPersist', () => ({
  loadGuidedTrainingNotificationWorkChain: (...args: unknown[]) =>
    persistMocks.loadGuidedTrainingNotificationWorkChain(...args),
  scheduleGuidedTrainingAfterSetPersist: (...args: unknown[]) =>
    persistMocks.scheduleGuidedTrainingAfterSetPersist(...args),
  scheduleGuidedTrainingNextSetFromDb: (...args: unknown[]) =>
    persistMocks.scheduleGuidedTrainingNextSetFromDb(...args),
}));

vi.mock('@/lib/training/finalizeTrainingSession', () => ({
  finalizeTrainingSessionAndCleanup: vi.fn(async () => ({
    endedAt: '2026-06-24T12:00:00.000Z',
    wroteOnline: true,
    summary: {},
  })),
}));

vi.mock('@/lib/training/guidedPendingExternalRestStore', () => ({
  savePendingGuidedExternalRest: vi.fn(async () => undefined),
  takePendingGuidedExternalRest: vi.fn(async () => null),
  clearPendingGuidedExternalRest: vi.fn(async () => undefined),
}));

vi.mock('@/navigation/nav', () => ({
  safeNavigate: vi.fn(),
}));

vi.mock('@/lib/queryClient', () => ({
  queryClient: { invalidateQueries: vi.fn() },
}));

vi.mock('@/lib/api', () => ({
  updateSessionCursorState: vi.fn(async () => undefined),
}));

import { handleGuidedTrainingNotificationAction } from '@/lib/notifications/guidedTrainingNotificationActions';
import { buildNotificationWorkChain } from '@/lib/training/trainingSessionProgression';
import { recommendSessionAdjustment } from '@/lib/training/autoregulationOverlay';
import { getExerciseById } from '@/lib/training/engine';
import type { TrainingSessionItemRow } from '@/lib/api';

const response = {} as NotificationResponse;

function chainWithNext(overrides?: Partial<NonNullable<any>>) {
  return {
    pending: [],
    next: {
      sessionItemId: 'item-1',
      exerciseId: 'bench',
      exerciseName: 'Bench Press',
      setIndex: 1,
      suggestedWeight: 50,
      targetReps: 8,
      restSeconds: 90,
      ...overrides,
    },
    sessionComplete: false,
  };
}

describe('guidedTrainingNotificationActions persistence (fire-time derivation)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    disk.clear();
    persistMocks.applySetCompletion.mockResolvedValue({
      wroteOnline: true,
      completedAt: '2026-06-24T12:00:00.000Z',
      setLogId: 'item-1_set_1_1',
    });
    persistMocks.applySetSkip.mockResolvedValue({
      wroteOnline: true,
      completedAt: '2026-06-24T12:00:00.000Z',
      setLogId: 'item-1_set_1_1',
    });
    persistMocks.wasActionProcessed.mockResolvedValue(false);
    persistMocks.markActionProcessed.mockResolvedValue(undefined);
    persistMocks.reconcileNotifications.mockResolvedValue(undefined);
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue(chainWithNext());
    persistMocks.scheduleGuidedTrainingAfterSetPersist.mockResolvedValue({
      restSecondsAfterCompleted: 90,
      sessionComplete: false,
      nextSetIndex: 2,
      nextExerciseId: 'bench',
      nextSessionItemId: 'item-1',
    });
  });

  it('phone/watch Done logs the adjusted target after reload, ignoring stale payload values', async () => {
    const exercise = getExerciseById('barbell_bench_press')!;
    const target = { setIndex: 2, suggestedWeight: 100, targetReps: 8, restSeconds: 90 };
    const outcome = recommendSessionAdjustment({
      exerciseId: exercise.id, currentSetIndex: 1, currentSetRpe: 9, currentSetReps: 8,
      currentSetWeight: 100, suggestedWeight: 100, targetReps: 8, previousSets: [], plannedSets: [target],
    }, target, exercise);
    if (outcome.status !== 'applied') throw new Error(outcome.message);
    const row = {
      id: 'item-1', exercise_id: exercise.id, planned: { sets: [target] }, performed: { sets: [] },
      autoregulation_adjustments: { 2: { ...outcome.overlay, appliedAt: '' } },
    } as unknown as TrainingSessionItemRow;
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue(buildNotificationWorkChain([JSON.parse(JSON.stringify(row))]));
    const stalePayload = { type: 'TRAINING_SET' as const, sessionId: 'sess-1', suggestedWeight: 100, targetReps: 12 };
    await handleGuidedTrainingNotificationAction({
      action: 'SET_DONE', key: 'adjusted-watch-done', response,
      data: stalePayload,
    });
    expect(persistMocks.applySetCompletion).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'sess-1', sessionItemId: 'item-1', exerciseId: exercise.id,
      setIndex: 2, weight: 95, reps: 8,
    }));
  });

  it('SET_DONE completes the DB-derived pending set (payload carries no set identity)', async () => {
    const handled = await handleGuidedTrainingNotificationAction({
      action: 'SET_DONE',
      key: 'done-key',
      response,
      data: { type: 'TRAINING_SET', sessionId: 'sess-1' },
    });

    expect(handled).toBe(true);
    expect(persistMocks.loadGuidedTrainingNotificationWorkChain).toHaveBeenCalledWith('sess-1');
    expect(persistMocks.applySetCompletion).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'sess-1',
      sessionItemId: 'item-1',
      exerciseId: 'bench',
      setIndex: 1,
      weight: 50,
      reps: 8,
    }));
    expect(persistMocks.patchSessionItemPerformedInCache).toHaveBeenCalled();
  });

  it('phone/watch Done cannot record a newly marked unknown load as zero', async () => {
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue(chainWithNext({ suggestedWeight: 0, loadRequiresConfirmation: true }));
    expect(await handleGuidedTrainingNotificationAction({ action: 'SET_DONE', key: 'unknown-load', response,
      data: { type: 'TRAINING_SET', sessionId: 'sess-1' } })).toBe(true);
    expect(persistMocks.applySetCompletion).not.toHaveBeenCalled();
    expect(persistMocks.patchSessionItemPerformedInCache).not.toHaveBeenCalled();
    expect(persistMocks.markActionProcessed).toHaveBeenCalledWith('unknown-load');
  });

  it('consumes an unknown-load Done response so the same key cannot later complete changed work', async () => {
    const processed = new Set<string>();
    persistMocks.wasActionProcessed.mockImplementation(async key => processed.has(key));
    persistMocks.markActionProcessed.mockImplementation(async key => { processed.add(key); });
    const action = { action: 'SET_DONE' as const, key: 'unknown-replay', response, data: { type: 'TRAINING_SET' as const, sessionId: 'sess-1' } };
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue(chainWithNext({ suggestedWeight: 0, loadRequiresConfirmation: true }));
    await handleGuidedTrainingNotificationAction(action);
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue(chainWithNext({ setIndex: 2, suggestedWeight: 20 }));
    await handleGuidedTrainingNotificationAction(action);
    expect(persistMocks.applySetCompletion).not.toHaveBeenCalled();
    expect(persistMocks.loadGuidedTrainingNotificationWorkChain).toHaveBeenCalledTimes(1);
    expect(processed.has(action.key)).toBe(true);
  });

  it('SKIP_SET schedules the next prompt, then persists the derived target through applySetSkip', async () => {
    const handled = await handleGuidedTrainingNotificationAction({
      action: 'SKIP_SET',
      key: 'skip-key',
      response,
      data: { type: 'TRAINING_SET', sessionId: 'sess-1' },
    });

    expect(handled).toBe(true);
    expect(persistMocks.applySetSkip).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'sess-1',
      sessionItemId: 'item-1',
      exerciseId: 'bench',
      setIndex: 1,
    }));
    const skipOrder = persistMocks.applySetSkip.mock.invocationCallOrder[0];
    const scheduleOrder =
      persistMocks.scheduleGuidedTrainingAfterSetPersist.mock.invocationCallOrder[0];
    expect(scheduleOrder).toBeLessThan(skipOrder);
  });

  it('SET_DONE marks the response key processed AFTER persisting (retry-safe)', async () => {
    await handleGuidedTrainingNotificationAction({
      action: 'SET_DONE',
      key: 'order-key',
      response,
      data: { type: 'TRAINING_SET', sessionId: 'sess-1' },
    });

    const markOrder = persistMocks.markActionProcessed.mock.invocationCallOrder[0];
    const persistOrder = persistMocks.applySetCompletion.mock.invocationCallOrder[0];
    expect(persistOrder).toBeLessThan(markOrder);
  });

  it('claims, schedules and reconciles, then persists, then marks processed', async () => {
    const order: string[] = [];
    persistMocks.wasActionProcessed.mockImplementation(async () => { order.push('claim'); return false; });
    persistMocks.scheduleGuidedTrainingAfterSetPersist.mockImplementation(async () => {
      order.push('intents');
      return { restSecondsAfterCompleted: 90, sessionComplete: false, nextSetIndex: 2, nextExerciseId: 'bench', nextSessionItemId: 'item-1' };
    });
    persistMocks.reconcileNotifications.mockImplementation(async () => { order.push('reconcile'); });
    persistMocks.applySetCompletion.mockImplementation(async () => { order.push('persist'); return { wroteOnline: true }; });
    persistMocks.markActionProcessed.mockImplementation(async () => { order.push('processed'); });
    await handleGuidedTrainingNotificationAction({
      action: 'SET_DONE', key: 'k-order', response, data: { type: 'TRAINING_SET', sessionId: 'sess-1' },
    });
    expect(order).toEqual(['claim', 'intents', 'reconcile', 'persist', 'processed']);
    expect(persistMocks.scheduleGuidedTrainingAfterSetPersist).toHaveBeenCalledWith(
      expect.objectContaining({ performed: expect.objectContaining({ weight: 50, reps: 8 }) }),
      { deferReconcile: true },
    );
  });

  it('a retry after a failed save writes the same set under the same id and does not restart the rest', async () => {
    const tap = {
      action: 'SET_DONE', key: 'k-retry', response,
      data: { type: 'TRAINING_SET' as const, sessionId: 'sess-1', issuedAt: 'first' },
    };
    persistMocks.getIntent.mockImplementation(async () => ({ data: { issuedAt: 'first' } }));
    persistMocks.applySetCompletion.mockRejectedValueOnce(new Error('storage full'));
    await expect(handleGuidedTrainingNotificationAction(tap)).rejects.toThrow('storage full');

    // The prompt and the derived target have both moved on to set 2.
    persistMocks.getIntent.mockImplementation(async () => ({ data: { issuedAt: 'second' } }));
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue(chainWithNext({ setIndex: 2 }));
    await handleGuidedTrainingNotificationAction(tap);

    const [first, second] = persistMocks.applySetCompletion.mock.calls.map(([input]) => input);
    expect(second).toEqual(first);
    expect(second.setIndex).toBe(1);
    expect(persistMocks.scheduleGuidedTrainingAfterSetPersist).toHaveBeenCalledTimes(1);
    expect(persistMocks.markActionProcessed).toHaveBeenCalledTimes(1);
    persistMocks.getIntent.mockImplementation(async () => null);
  });

  it('SET_DONE with mismatched issuedAt does not persist', async () => {
    persistMocks.getIntent.mockImplementation(async () => ({
      logicalKey: 'training_now:sess-1',
      data: { issuedAt: 'live-revision' },
      createdAt: '2026-06-24T12:00:00.000Z',
    }));

    const handled = await handleGuidedTrainingNotificationAction({
      action: 'SET_DONE',
      key: 'stale-key',
      response,
      data: { type: 'TRAINING_SET', sessionId: 'sess-1', issuedAt: 'old-revision' },
    });

    expect(handled).toBe(true);
    expect(persistMocks.applySetCompletion).not.toHaveBeenCalled();
    expect(persistMocks.markActionProcessed).toHaveBeenCalledWith('stale-key');
  });

  it('SET_DONE persist failure does not mark and rethrows for queue retry', async () => {
    persistMocks.applySetCompletion.mockRejectedValueOnce(new Error('persist boom'));

    await expect(
      handleGuidedTrainingNotificationAction({
        action: 'SET_DONE',
        key: 'fail-key',
        response,
        data: { type: 'TRAINING_SET', sessionId: 'sess-1' },
      }),
    ).rejects.toThrow('persist boom');

    expect(persistMocks.markActionProcessed).not.toHaveBeenCalled();
  });

  it('SET_DONE with no pending work finalizes instead of only clearing prompts', async () => {
    const { finalizeTrainingSessionAndCleanup } = await import(
      '@/lib/training/finalizeTrainingSession'
    );
    persistMocks.loadGuidedTrainingNotificationWorkChain.mockResolvedValue({
      pending: [],
      next: null,
      sessionComplete: true,
    });

    const handled = await handleGuidedTrainingNotificationAction({
      action: 'SET_DONE',
      key: 'complete-key',
      response,
      data: { type: 'TRAINING_SET', sessionId: 'sess-1' },
    });

    expect(handled).toBe(true);
    expect(persistMocks.applySetCompletion).not.toHaveBeenCalled();
    expect(finalizeTrainingSessionAndCleanup).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      flushWriteBuffer: true,
    });
    expect(persistMocks.clearTrainingIntentsForSession).not.toHaveBeenCalled();
  });
});
