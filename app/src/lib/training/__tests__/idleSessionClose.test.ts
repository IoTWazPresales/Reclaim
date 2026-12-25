import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrainingSessionItemRow } from '@/lib/api';

const h = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  server: new Map<string, { session: any; items: any[] }>(),
  offline: false,
  queue: [] as any[],
  intents: new Map<string, any>(),
  hcWrites: [] as any[],
}));

vi.mock('@/lib/training/localSessionStore', () => ({
  forgetLocalSession: async () => {}, markLocalSessionEnded: async () => {}, markLocalSessionStarted: async () => {}, keepLocalSession: async () => {},
  loadLocalSession: async () => null, listLocalSessions: async () => [], keepOpenSessionsOnPhone: () => {}, withLocalSessions: (rows: unknown) => rows,
}));
vi.mock('@/lib/training/sessionStart', () => ({ deliverSessionStart: async () => true }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => h.disk.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => void h.disk.set(k, v)),
    removeItem: vi.fn(async (k: string) => void h.disk.delete(k)),
  },
}));
vi.mock('@/lib/api', () => {
  const online = () => {
    if (h.offline) throw new Error('Network request failed');
  };
  return {
    startOfDay: () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); },
    listOpenTrainingSessions: vi.fn(async () => { online(); return [...h.server.values()].map((r) => r.session).filter((s) => !s.ended_at); }),
    getTrainingSession: vi.fn(async (id: string) => { online(); const r = h.server.get(id); if (!r) throw new Error('not found'); return structuredClone(r); }),
    updateTrainingSession: vi.fn(async (id: string, u: any) => {
      online();
      const r = h.server.get(id)!;
      if (u.endedAt !== undefined) r.session.ended_at = u.endedAt;
      if (u.summary !== undefined) r.session.summary = u.summary;
      return r.session;
    }),
    reopenTrainingSession: vi.fn(async (id: string) => { online(); Object.assign(h.server.get(id)!.session, { ended_at: null, summary: null }); }),
    updateEndedSessionSummary: vi.fn(async () => undefined),
  };
});
vi.mock('@/data/TrainingRepository', () => ({ logTrainingEvent: vi.fn(async () => undefined) }));
vi.mock('@/lib/health/healthConnectService', () => ({
  mergeHealthConnectActiveEnergyIntoTrainingSummary: vi.fn(async (_s: string, _e: string, x: any) => x),
  healthConnectGetActiveEnergyForSessionWindow: vi.fn(async () => ({ activeCaloriesKcal: null, source: null })),
}));
vi.mock('@/lib/training/sessionCalorieReread', () => ({ scheduleSessionCalorieReread: vi.fn() }));
vi.mock('@/lib/training/sessionCalorieRereadRunner', () => ({ persistSessionCalorieSummary: vi.fn(async () => undefined) }));
vi.mock('@/lib/health/exerciseSessionWriter', () => ({
  consumeOpenTrainingSessionStart: vi.fn(() => null),
  writeTrainingExerciseSessionToHealthConnect: vi.fn(async (s: string, e: string, o: any) => { h.hcWrites.push({ s, e, ...o }); return { wrote: true }; }),
}));
vi.mock('@/lib/training/offlineQueue', () => ({
  enqueueOperation: vi.fn(async (op: any) => void h.queue.push(op)),
  loadOfflineQueue: vi.fn(async () => [...h.queue]),
  dequeueSessionClose: vi.fn(async (id: string) => { h.queue = h.queue.filter((op) => !(op.type === 'finalizeSession' && op.sessionId === id)); }),
}));
vi.mock('@/lib/training/sessionWriteBuffer', () => ({ TRAINING_SESSION_BUFFER_WRITES_ENABLED: false, flushBufferedSessionWrites: vi.fn() }));
vi.mock('@/lib/notifications/NotificationIntentStore', () => ({
  setIntent: vi.fn(async (k: string, d: any) => void h.intents.set(k, { data: d })),
  getIntent: vi.fn(async (k: string) => h.intents.get(k) ?? null),
  clearIntent: vi.fn(async (k: string) => void h.intents.delete(k)),
  clearIntentsByPrefix: vi.fn(async (p: string) => { for (const k of h.intents.keys()) if (k.startsWith(p)) h.intents.delete(k); }),
  acknowledgeIntentDelivery: vi.fn(async () => true),
}));
vi.mock('@/lib/notifications/NotificationScheduler', () => ({ reconcileNotifications: vi.fn(async () => undefined) }));
vi.mock('expo-notifications', () => ({ dismissNotificationAsync: vi.fn(async () => undefined) }));
vi.mock('@/lib/training/guidedSessionFgs', () => ({ stopGuidedSessionFgs: vi.fn(async () => undefined) }));
vi.mock('@/lib/training/guidedRestEndTimer', () => ({ cancelGuidedRestEndTimer: vi.fn(), armGuidedRestEndTimer: vi.fn() }));
vi.mock('@/lib/queryClient', () => ({ queryClient: { invalidateQueries: vi.fn(async () => undefined) } }));
vi.mock('@/lib/training/engine', () => ({ getExerciseById: (id: string) => ({ id, name: id }) }));

import { closeTrainingSession, replayQueuedClose, resolveIdleEndedAt } from '../closeTrainingSession';
import {
  FGS_IDLE_CHECK_GAP_MS,
  formatIdleClosedMessage,
  isIdle,
  listReopenableSessions,
  recordSetActivity,
  reopenIdleClosedSession,
  runIdleClosePass,
  tickIdleSessionClose,
} from '../idleSessionClose';
import { readSessionActivity, syncSessionActivity } from '../sessionActivityStore';
import { isDiscardedSession, sessionVisibleInHistory } from '../historySessionVisibility';
import { applyTrainingFinishAction } from '@/lib/notifications/trainingFinishNotificationActions';

const MIN = 60_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

function item(id: string, setsAt: string[], reps = 5): TrainingSessionItemRow {
  return {
    id, session_id: 's', exercise_id: `ex_${id}`, order_index: 0, skipped: false,
    planned: { sets: [1, 2, 3, 4].map((setIndex) => ({ setIndex, targetReps: 5, suggestedWeight: 100, restSeconds: 180 })) },
    performed: setsAt.length ? { sets: setsAt.map((completedAt, i) => ({ setIndex: i + 1, weight: 100, reps, completedAt })) } : null,
  } as unknown as TrainingSessionItemRow;
}

function open(id: string, startedAt: string, items: TrainingSessionItemRow[], trace: any = null) {
  h.server.set(id, { session: { id, started_at: startedAt, ended_at: null, summary: null, session_type_label: 'Upper', decision_trace: trace }, items });
}

beforeEach(() => {
  h.disk.clear(); h.server.clear(); h.intents.clear();
  h.queue = []; h.hcWrites = []; h.offline = false;
});

describe('idle rule', () => {
  const base = { run: false, nowMs: 1_000 * MIN, startOfTodayMs: 0, runThresholdMs: 300 * MIN };
  const at = (min: number) => new Date(min * MIN).toISOString();

  it('90 minutes after the last set, on the same day', () => {
    const facts = { startedAt: at(800), lastActionAt: at(910) };
    expect(isIdle({ ...base, facts })).toBe(true);
    expect(isIdle({ ...base, facts: { ...facts, lastActionAt: at(911) } })).toBe(false);
  });
  it('after the start when nothing was logged; a reopen restarts the clock', () => {
    const facts = { startedAt: at(900), lastActionAt: null };
    expect(isIdle({ ...base, facts })).toBe(true);
    expect(isIdle({ ...base, facts, reopenedAt: at(950) })).toBe(false);
  });
  it('a run keeps the next-day rule', () => {
    const facts = { startedAt: at(500), lastActionAt: null };
    expect(isIdle({ ...base, run: true, facts })).toBe(false);
    expect(isIdle({ ...base, run: true, facts, startOfTodayMs: 600 * MIN })).toBe(true);
  });
  it('never falls back to now', () => {
    expect(resolveIdleEndedAt(undefined, at(10))).toBe(at(10));
    expect(resolveIdleEndedAt(at(5), at(10))).toBe(at(10));
    expect(() => resolveIdleEndedAt(undefined, null)).toThrow();
  });
});

describe('idle close', () => {
  it('closes at the last set and leaves an active session alone', async () => {
    const last = iso(91 * MIN);
    open('old', iso(150 * MIN), [item('a', [iso(120 * MIN), last]), item('b', [])]);
    open('busy', iso(150 * MIN), [item('c', [iso(10 * MIN)])]);
    const { closed } = await runIdleClosePass();
    expect(closed.map((c) => c.sessionId)).toEqual(['old']);
    expect(h.server.get('old')!.session.ended_at).toBe(last);
    expect(h.server.get('old')!.session.summary).toMatchObject({ totalSets: 2, durationMinutes: 59 });
    expect(h.server.get('busy')!.session.ended_at).toBeNull();
    expect(h.hcWrites).toEqual([expect.objectContaining({ e: last, clientRecordId: 'old' })]);
  });

  it('a skipped set after the last logged set does not move the close time', async () => {
    const last = iso(100 * MIN);
    const skipped = item('a', [last]);
    skipped.performed!.sets.push({ setIndex: 2, weight: 0, reps: 0, completedAt: iso(95 * MIN) });
    open('s', iso(150 * MIN), [skipped]);
    await runIdleClosePass();
    expect(h.server.get('s')!.session.ended_at).toBe(last);
  });

  it('two passes at once close a session once', async () => {
    open('s', iso(200 * MIN), [item('a', [iso(180 * MIN)])]);
    const [a, b] = await Promise.all([runIdleClosePass(), runIdleClosePass()]);
    expect(a.closed.length + b.closed.length).toBe(1);
  });

  it('zero sets: closed as discarded, out of History, no Health Connect record', async () => {
    const started = iso(95 * MIN);
    open('empty', started, [item('a', [])]);
    const { closed } = await runIdleClosePass();
    const { session } = h.server.get('empty')!;
    expect(session.ended_at).toBe(started);
    expect(isDiscardedSession(session)).toBe(true);
    expect(sessionVisibleInHistory(session)).toBe(false);
    expect(h.hcWrites).toEqual([]);
    expect(formatIdleClosedMessage(closed[0])).toMatch(/no sets were logged/);
  });

  it('a skip alone is not a logged set', async () => {
    open('skips', iso(200 * MIN), [item('a', [iso(180 * MIN)], 0)]);
    await runIdleClosePass();
    expect(isDiscardedSession(h.server.get('skips')!.session)).toBe(true);
  });

  it('counts a set still in the offline queue and closes at its time', async () => {
    const queuedAt = iso(100 * MIN);
    open('s', iso(150 * MIN), [item('a', [iso(120 * MIN)])]);
    h.queue.push({ type: 'insertSetLog', id: 'log', sessionItemId: 'a', payload: { setIndex: 2, weight: 100, reps: 5, completedAt: queuedAt }, timestamp: queuedAt });
    await runIdleClosePass();
    expect(h.server.get('s')!.session).toMatchObject({ ended_at: queuedAt, summary: { totalSets: 2 } });
  });

  it('offline: queues the close at the last set, and the replay builds the real summary', async () => {
    const started = iso(150 * MIN);
    const last = iso(100 * MIN);
    open('s', started, [item('a', [iso(120 * MIN), last])]);
    await syncSessionActivity('s', { startedAt: started, lastSetAt: last, setCount: 2, label: 'Upper' });
    h.offline = true;
    const { closed } = await runIdleClosePass();
    expect(closed).toEqual([expect.objectContaining({ sessionId: 's', endedAt: last, setsSaved: 2 })]);
    expect(h.queue).toEqual([expect.objectContaining({ type: 'finalizeSession', payload: expect.objectContaining({ endedAt: last }) })]);
    expect((await runIdleClosePass()).closed).toEqual([]); // pending close: not closed twice

    h.offline = false;
    await replayQueuedClose(h.queue[0]);
    const { session } = h.server.get('s')!;
    expect(session).toMatchObject({ ended_at: last, summary: { totalSets: 2, energyRereadPending: true } });
    expect(session.summary.closedWithoutItems).toBeUndefined();
    expect(session.summary.discarded).toBeUndefined();
  });

  it('offline replay of an empty session discards it', async () => {
    open('s', iso(150 * MIN), [item('a', [])]);
    await replayQueuedClose({ sessionId: 's', payload: { endedAt: iso(150 * MIN - 1000), summary: { closedWithoutItems: true } } });
    expect(isDiscardedSession(h.server.get('s')!.session)).toBe(true);
  });

  it('a normal finish with no sets is discarded, a run is not', async () => {
    open('s', iso(10 * MIN), [item('a', [])]);
    open('r', iso(10 * MIN), [], { run: true });
    await closeTrainingSession({ sessionId: 's' });
    await closeTrainingSession({ sessionId: 'r' });
    expect(isDiscardedSession(h.server.get('s')!.session)).toBe(true);
    expect(isDiscardedSession(h.server.get('r')!.session)).toBe(false);
  });

  it('a close on an already closed session keeps its ended_at', async () => {
    open('s', iso(200 * MIN), [item('a', [iso(180 * MIN)])]);
    await runIdleClosePass();
    const endedAt = h.server.get('s')!.session.ended_at;
    expect((await closeTrainingSession({ sessionId: 's' })).endedAt).toBe(endedAt);
    expect(h.server.get('s')!.session.ended_at).toBe(endedAt);
  });

  it('the foreground-service tick closes without any screen, once a minute at most', async () => {
    const started = iso(200 * MIN);
    open('s', started, [item('a', [iso(180 * MIN)])]);
    const t0 = Date.now() + 10 * FGS_IDLE_CHECK_GAP_MS;
    await tickIdleSessionClose('other', t0).catch(() => undefined);
    await tickIdleSessionClose('s', t0 + 1);
    expect(h.server.get('s')!.session.ended_at).toBeNull();
    await tickIdleSessionClose('s', t0 + FGS_IDLE_CHECK_GAP_MS);
    expect(h.server.get('s')!.session.ended_at).not.toBeNull();
  });
});

describe('reopen', () => {
  it('stays open after a reopen, and closes again at the same last set', async () => {
    const last = iso(100 * MIN);
    open('s', iso(150 * MIN), [item('a', [last])]);
    await runIdleClosePass();
    expect(await listReopenableSessions()).toHaveLength(1);

    await reopenIdleClosedSession('s');
    expect(h.server.get('s')!.session).toMatchObject({ ended_at: null, summary: null });
    expect(await listReopenableSessions()).toEqual([]);
    expect((await runIdleClosePass()).closed).toEqual([]);
    expect((await readSessionActivity('s'))?.reopenedAt).toBeTruthy();
    expect(h.intents.get('training_finish:s')).toBeTruthy();
  });

  it('offline: drops the queued close', async () => {
    const started = iso(150 * MIN);
    open('s', started, [item('a', [iso(100 * MIN)])]);
    await syncSessionActivity('s', { startedAt: started, lastSetAt: iso(100 * MIN), setCount: 1 });
    h.offline = true;
    await runIdleClosePass();
    await reopenIdleClosedSession('s');
    expect(h.queue).toEqual([]);
    expect((await runIdleClosePass()).closed).toEqual([]);
  });

  it('is offered only on the day of the close', async () => {
    open('s', iso(150 * MIN), [item('a', [iso(100 * MIN)])]);
    await runIdleClosePass();
    expect(await listReopenableSessions(Date.now() + 25 * 60 * MIN)).toEqual([]);
  });
});

describe('"Finish workout?" prompt', () => {
  it('is due 20 minutes after the last set and moves with every set', async () => {
    const first = iso(5 * MIN);
    const second = iso(1 * MIN);
    await recordSetActivity('s', { completedAt: first, reps: 5 });
    await recordSetActivity('s', { completedAt: second, reps: 5 });
    const intent = h.intents.get('training_finish:s').data;
    expect(Date.parse(intent.scheduledAt)).toBe(Date.parse(second) + 20 * MIN);
    expect(intent.type).toBe('TRAINING_FINISH');
  });

  it('Finish closes at the last set and clears the prompt', async () => {
    const last = iso(21 * MIN);
    open('s', iso(60 * MIN), [item('a', [last])]);
    await syncSessionActivity('s', { startedAt: iso(60 * MIN), lastSetAt: last, setCount: 1 });
    await recordSetActivity('s', { completedAt: last, reps: 5 });
    const { issuedAt } = h.intents.get('training_finish:s').data;
    expect(await applyTrainingFinishAction('FINISH_WORKOUT', { type: 'TRAINING_FINISH', sessionId: 's', issuedAt })).toBe('finished');
    expect(h.server.get('s')!.session.ended_at).toBe(last);
    expect(h.intents.has('training_finish:s')).toBe(false);
  });

  it('Still training asks again in 20 minutes and leaves the session open', async () => {
    open('s', iso(60 * MIN), [item('a', [iso(21 * MIN)])]);
    await recordSetActivity('s', { completedAt: iso(21 * MIN), reps: 5 });
    const { issuedAt } = h.intents.get('training_finish:s').data;
    const now = Date.now();
    expect(await applyTrainingFinishAction('STILL_TRAINING', { type: 'TRAINING_FINISH', sessionId: 's', issuedAt }, now)).toBe('rearmed');
    expect(Date.parse(h.intents.get('training_finish:s').data.scheduledAt)).toBe(now + 20 * MIN);
    expect(h.server.get('s')!.session.ended_at).toBeNull();
  });

  it('a tap on a prompt replaced by a newer set does nothing', async () => {
    open('s', iso(60 * MIN), [item('a', [iso(21 * MIN)])]);
    await recordSetActivity('s', { completedAt: iso(1 * MIN), reps: 5 });
    expect(await applyTrainingFinishAction('FINISH_WORKOUT', { type: 'TRAINING_FINISH', sessionId: 's', issuedAt: '2026-01-01T00:00:00.000Z' })).toBe('stale');
    expect(h.server.get('s')!.session.ended_at).toBeNull();
  });
});
