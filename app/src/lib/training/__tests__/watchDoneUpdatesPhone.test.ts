/** Without polling, Done on the watch reaches the phone screen through the session query (N-0080). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryObserver } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  apply: vi.fn(),
  getTrainingSession: vi.fn(),
  schedule: vi.fn(),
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
vi.mock('@/lib/api', () => ({
  getTrainingSession: mocks.getTrainingSession,
  updateSessionCursorState: vi.fn(async () => undefined),
}));
vi.mock('@/lib/training/offlineQueue', () => ({ loadOfflineQueue: async () => [] }));
vi.mock('@/lib/training/idleSessionClose', () => ({ recordSetActivity: vi.fn(async () => undefined) }));
vi.mock('@/lib/notifications/trainingFinishNotificationActions', () => ({ applyTrainingFinishAction: vi.fn() }));
vi.mock('@/lib/training/applySetCompletion', () => ({ applySetCompletion: mocks.apply, applySetSkip: mocks.apply }));
vi.mock('@/lib/training/finalizeTrainingSession', () => ({ finalizeTrainingSessionAndCleanup: vi.fn() }));
vi.mock('@/lib/notifications/NotificationIntentStore', () => ({
  setIntent: vi.fn(), clearIntent: vi.fn(), hasIntent: vi.fn(async () => true), getIntent: vi.fn(async () => null),
}));
vi.mock('@/lib/notifications/trainingNotificationScheduler', () => ({ clearTrainingIntentsForSession: vi.fn() }));
vi.mock('@/lib/notifications/NotificationScheduler', () => ({ reconcileNotifications: vi.fn(async () => undefined) }));
vi.mock('@/lib/training/scheduleGuidedTrainingAfterSetPersist', () => ({
  loadGuidedTrainingNotificationWorkChain: async () => ({
    pending: [], sessionComplete: false,
    next: { sessionItemId: 'i1', exerciseId: 'bench', exerciseName: 'Bench', setIndex: 1, suggestedWeight: 100, targetReps: 5, restSeconds: 120 },
  }),
  scheduleGuidedTrainingAfterSetPersist: mocks.schedule,
  scheduleGuidedTrainingNextSetFromDb: vi.fn(),
}));
vi.mock('@/navigation/nav', () => ({ safeNavigate: vi.fn() }));

import { handleGuidedTrainingNotificationAction } from '@/lib/notifications/guidedTrainingNotificationActions';
import { queryClient } from '@/lib/queryClient';
import { readSessionWithLocalWork } from '@/lib/training/guidedSessionRead';

const KEY = ['training:session', 's1'];
const rows = () => ({
  session: { id: 's1', ended_at: null },
  items: [{ id: 'i1', exercise_id: 'bench', planned: { sets: [{ setIndex: 1 }, { setIndex: 2 }] }, performed: null }],
});
const doneOnWatch = () =>
  handleGuidedTrainingNotificationAction({
    action: 'SET_DONE',
    key: `watch-${Math.random()}`,
    response: {} as any,
    data: { type: 'TRAINING_SET', sessionId: 's1' } as any,
    trainingNotifLog: vi.fn() as any,
    guidedDelivery: 'background' as any,
  });

beforeEach(() => {
  mocks.disk.clear();
  queryClient.clear();
  mocks.apply.mockReset().mockResolvedValue({ wroteOnline: true, completedAt: '', setLogId: 'x' });
  mocks.getTrainingSession.mockReset().mockImplementation(async () => rows());
  mocks.schedule.mockReset().mockResolvedValue({ sessionComplete: false, restSecondsAfterCompleted: 120 });
});

/** What the Training screen does: observe the session query without an interval. */
async function openPhoneScreen() {
  const seen: number[][] = [];
  const observer = new QueryObserver<any>(queryClient, { queryKey: KEY, queryFn: () => readSessionWithLocalWork('s1'), retry: false, staleTime: 2000 });
  const close = observer.subscribe(({ data }) => {
    if (data) seen.push((data.items[0].performed?.sets ?? []).map((s: { setIndex: number }) => s.setIndex));
  });
  await vi.waitFor(() => expect(seen.at(-1)).toEqual([]));
  return { seen, close };
}

describe('Done on the watch while the phone shows the session', () => {
  it('shows the set on the phone before it is saved, without reading the server again', async () => {
    const { seen, close } = await openPhoneScreen();
    let release!: () => void;
    mocks.apply.mockImplementation(() => new Promise((done) => { release = () => done({ wroteOnline: true }); }));
    const handled = doneOnWatch();
    await vi.waitFor(() => expect(seen.at(-1)).toEqual([1]));
    await vi.waitFor(() => expect(mocks.apply).toHaveBeenCalled());
    release();
    await handled;
    expect(seen.at(-1)).toEqual([1]);
    expect(mocks.getTrainingSession).toHaveBeenCalledTimes(1);
    close();
  });

  it('a server read that started before Done cannot take the set away again', async () => {
    const { seen, close } = await openPhoneScreen();
    let answer!: () => void;
    mocks.getTrainingSession.mockImplementation(() => new Promise((done) => { answer = () => done(rows()); }));
    void queryClient.invalidateQueries({ queryKey: KEY });
    await vi.waitFor(() => expect(mocks.getTrainingSession).toHaveBeenCalledTimes(2));
    await doneOnWatch();
    answer();
    await new Promise((done) => setTimeout(done, 30));
    expect(seen.at(-1)).toEqual([1]);
    close();
  });

  it('the screen does not poll and reads again when the app comes back', () => {
    const screen = readFileSync(resolve(__dirname, '../../../screens/TrainingScreen.tsx'), 'utf8');
    expect(screen).not.toContain('refetchInterval');
    expect(screen).toMatch(/next === 'active'\) void qc\.invalidateQueries\(\{ queryKey: \['training:session', activeSessionId\] \}\)/);
  });
});
