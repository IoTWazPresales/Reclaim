import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { TrainingSessionItemRow } from '@/lib/api';

vi.mock('@/lib/training/localSessionStore', () => ({
  forgetLocalSession: async () => {}, markLocalSessionEnded: async () => {}, markLocalSessionStarted: async () => {}, keepLocalSession: async () => {},
  loadLocalSession: async () => null, listLocalSessions: async () => [], keepOpenSessionsOnPhone: () => {}, withLocalSessions: (rows: unknown) => rows,
}));
vi.mock('@/lib/training/sessionStart', () => ({ deliverSessionStart: async () => true }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}));

vi.mock('@/lib/api', () => ({
  getTrainingSession: vi.fn(),
  updateTrainingSession: vi.fn(),
  updateEndedSessionSummary: vi.fn(async () => undefined),
}));

vi.mock('@/data/TrainingRepository', () => ({
  logTrainingEvent: vi.fn(async () => undefined),
}));

vi.mock('@/lib/health/healthConnectService', () => ({
  mergeHealthConnectActiveEnergyIntoTrainingSummary: vi.fn(),
  healthConnectGetActiveEnergyForSessionWindow: vi.fn(async () => ({
    activeCaloriesKcal: null,
    source: null,
  })),
}));

vi.mock('@/lib/health/exerciseSessionWriter', () => ({
  consumeOpenTrainingSessionStart: vi.fn(() => null),
  writeTrainingExerciseSessionToHealthConnect: vi.fn(),
}));

vi.mock('@/lib/training/offlineQueue', () => ({
  enqueueOperation: vi.fn(),
  loadOfflineQueue: vi.fn(async () => []),
}));

vi.mock('@/lib/training/sessionWriteBuffer', () => ({
  TRAINING_SESSION_BUFFER_WRITES_ENABLED: false,
  flushBufferedSessionWrites: vi.fn(),
}));

vi.mock('@/lib/notifications/trainingNotificationScheduler', () => ({
  clearTrainingIntentsForSession: vi.fn(),
  clearTrainingPromptIntentsForSession: vi.fn(),
  scheduleTrainingStaleSessionCheck: vi.fn(),
}));

vi.mock('@/lib/notifications/NotificationScheduler', () => ({
  reconcileNotifications: vi.fn(),
}));

vi.mock('@/lib/training/guidedSessionFgs', () => ({
  stopGuidedSessionFgs: vi.fn(async () => undefined),
}));

vi.mock('@/lib/training/engine', () => ({
  getExerciseById: (id: string) => ({ id, name: `Exercise ${id}` }),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTrainingSession } from '@/lib/api';
import { enqueueOperation } from '@/lib/training/offlineQueue';
import { closeTrainingSession, isSessionWorkComplete } from '../closeTrainingSession';

function item(
  id: string,
  exerciseId: string,
  planned: number[],
  performed: number[] = [],
  skipped = false,
): TrainingSessionItemRow {
  return {
    id,
    exercise_id: exerciseId,
    order_index: 0,
    skipped,
    planned: {
      sets: planned.map((setIndex) => ({
        setIndex,
        targetReps: 8,
        suggestedWeight: 50,
        restSeconds: 90,
      })),
      priority: 'primary',
      intents: [],
      decisionTrace: {},
    },
    performed: {
      sets: performed.map((setIndex) => ({
        setIndex,
        weight: 50,
        reps: 8,
        completedAt: '2026-01-01T00:00:00.000Z',
      })),
    },
  } as unknown as TrainingSessionItemRow;
}

describe('isSessionWorkComplete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is false when later exercises still have pending work (skip/jump safe)', () => {
    const items = [
      item('a', 'ex1', [1], [1]),
      item('b', 'ex2', [1], [], true),
      item('c', 'ex3', [1], []),
    ];
    expect(isSessionWorkComplete(items)).toBe(false);
  });

  it('is true when all non-skipped planned sets are performed', () => {
    const items = [
      item('a', 'ex1', [1], [1]),
      item('b', 'ex2', [1], [], true),
      item('c', 'ex3', [1], [1]),
    ];
    expect(isSessionWorkComplete(items)).toBe(true);
  });
});

describe('closeTrainingSession pending-first', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(null);
    vi.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
  });

  it('marks pending-close and enqueues when session load fails (Wear headless path)', async () => {
    vi.mocked(getTrainingSession).mockRejectedValue(new Error('network down'));
    const result = await closeTrainingSession({ sessionId: 'sess-zombie' });
    expect(result.pendingClose).toBe(true);
    expect(result.wroteOnline).toBe(false);
    expect(enqueueOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'finalizeSession',
        sessionId: 'sess-zombie',
      }),
    );
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });
});

describe('closeTrainingSession endedAt override (N-0075 A2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(null);
    vi.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
  });

  it('writes the override as ended_at, derives duration from it and uses it for the Health Connect window', async () => {
    const { updateTrainingSession } = await import('@/lib/api');
    const { writeTrainingExerciseSessionToHealthConnect } = await import('@/lib/health/exerciseSessionWriter');
    const { mergeHealthConnectActiveEnergyIntoTrainingSummary } = await import('@/lib/health/healthConnectService');
    vi.mocked(updateTrainingSession).mockResolvedValue({} as never);
    vi.mocked(writeTrainingExerciseSessionToHealthConnect).mockResolvedValue({ wrote: false } as never);
    vi.mocked(mergeHealthConnectActiveEnergyIntoTrainingSummary).mockImplementation(async (_s, _e, summary) => summary as never);

    const startedAt = '2026-11-30T17:00:00.000Z';
    const endedAt = '2026-11-30T18:05:00.000Z';
    const result = await closeTrainingSession({
      sessionId: 'sess-old',
      items: [item('a', 'ex1', [1, 2], [1])],
      startedAt,
      endedAt,
      flushWriteBuffer: false,
    });

    expect(result.endedAt).toBe(endedAt);
    expect(result.summary.durationMinutes).toBe(65);
    expect(updateTrainingSession).toHaveBeenCalledWith(
      'sess-old',
      expect.objectContaining({ endedAt, summary: expect.objectContaining({ durationMinutes: 65 }) }),
    );
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    expect(writeTrainingExerciseSessionToHealthConnect).toHaveBeenCalledWith(startedAt, endedAt, expect.any(Object));
  });

  it('defaults to now and rejects a future or pre-start override', async () => {
    const { resolveCloseEndedAt } = await import('../closeTrainingSession');
    const now = Date.parse('2026-12-03T10:00:00.000Z');
    const started = '2026-12-01T10:00:00.000Z';
    expect(resolveCloseEndedAt(undefined, started, now)).toBe('2026-12-03T10:00:00.000Z');
    expect(resolveCloseEndedAt('2026-12-01T11:00:00.000Z', started, now)).toBe('2026-12-01T11:00:00.000Z');
    expect(resolveCloseEndedAt('2026-12-04T11:00:00.000Z', started, now)).toBe('2026-12-03T10:00:00.000Z');
    expect(resolveCloseEndedAt('2026-11-30T11:00:00.000Z', started, now)).toBe('2026-12-03T10:00:00.000Z');
    expect(resolveCloseEndedAt('not-a-date', started, now)).toBe('2026-12-03T10:00:00.000Z');
  });
});
