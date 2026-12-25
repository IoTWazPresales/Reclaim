/** N-0087: a workout starts, runs, survives a restart and finishes on the phone alone, then arrives once. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  online: true, cache: new Map<string, string>(), storage: new Map<string, string>(),
  server: { sessions: new Map<string, any>(), items: new Map<string, any>(), calls: [] as string[] },
}));
const need = () => { if (!h.online) throw new Error('Network request failed'); };

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => h.storage.get(k) ?? null, setItem: async (k: string, v: string) => void h.storage.set(k, v), removeItem: async (k: string) => void h.storage.delete(k),
} }));
vi.mock('@react-native-community/netinfo', () => ({ default: { fetch: async () => ({ isConnected: h.online }), addEventListener: () => () => {} } }));
vi.mock('@/lib/authUser', () => ({ getSessionUser: async () => ({ id: 'user' }) }));
vi.mock('@/lib/localData/readCacheRepository', () => ({
  saveReadCache: async (_u: string, k: string, v: unknown) => void h.cache.set(k, JSON.stringify(v)),
  loadReadCache: async (_u: string, k: string) => (h.cache.has(k) ? JSON.parse(h.cache.get(k)!) : null), readCacheKeys: {},
}));
vi.mock('@/lib/localData/database', () => ({ initializeLocalDatabase: async () => ({ ok: false }) }));
vi.mock('@/lib/localData/smallModuleMirrors', () => ({ ASYNC_MIRROR_DOMAIN: {}, loadBlobMirrorForUser: async () => null, replaceTrainingOfflineQueueMirror: async () => {} }));
vi.mock('@/lib/logger', () => ({ logger: { debug() {}, info() {}, warn() {}, error() {} } }));
vi.mock('@/lib/api', () => {
  const api = {
    insertStartedSession: async (session: any, items: any[]) => {
      need(); h.server.calls.push(`start:${session.id}`);
      if (!h.server.sessions.has(session.id)) h.server.sessions.set(session.id, structuredClone(session));
      for (const item of items) if (!h.server.items.has(item.id)) h.server.items.set(item.id, structuredClone(item));
    },
    completeTrainingSet: async (input: any) => {
      need(); const item = h.server.items.get(input.sessionItemId);
      if (!item) throw new Error('item not found');
      h.server.calls.push(`set:${input.id}`);
      const sets = (item.performed?.sets ?? []).filter((s: any) => s.setIndex !== input.setIndex);
      item.performed = { sets: [...sets, { setIndex: input.setIndex, weight: input.weight, reps: input.reps, completedAt: input.completedAt }] };
      return { log: null, performed: item.performed };
    },
    getTrainingSession: async (id: string) => {
      need(); const session = h.server.sessions.get(id); if (!session) throw new Error('0 rows');
      return structuredClone({ session, items: [...h.server.items.values()].filter((i) => i.session_id === id) });
    },
    deleteTrainingSession: async (id: string) => { need(); h.server.calls.push(`delete:${id}`); h.server.sessions.delete(id); },
    updateTrainingSession: vi.fn(), logTrainingEvent: async () => {}, updateTrainingSessionItem: vi.fn(), updateTrainingSetLog: vi.fn(), createTrainingSession: vi.fn(), getTrainingSessionItemById: vi.fn(),
  };
  return api;
});
vi.mock('@/data/TrainingRepository', async () => await import('@/lib/api'));

import { queryClient } from '@/lib/queryClient';
import { applySetCompletion } from '../applySetCompletion';
import { openSession, readGuidedSession } from '../guidedSessionRead';
import { keepOpenSessionsOnPhone, listLocalSessions, loadLocalSession, markLocalSessionEnded, withLocalSessions } from '../localSessionStore';
import { loadOfflineQueue } from '../offlineQueue';
import { isValidOfflineQueuePayload } from '../offlineQueueSchema';
import { syncOfflineQueue } from '../offlineSync';
import { deleteSessionEverywhere, deliverSessionStart, startSessionOnPhone } from '../sessionStart';
import { patchSessionItemPerformedInCache } from '../sessionQueryPatch';

const START = '2026-12-28T16:00:00.000Z';
const planned = { sets: [1, 2].map((setIndex) => ({ setIndex, targetReps: 5, suggestedWeight: 100, restSeconds: 90 })), priority: 'primary', intents: [], decisionTrace: {} };
const start = () => startSessionOnPhone({ id: 's1', startedAt: START, goals: { build_muscle: 1 }, decisionTrace: { notificationMode: 'guided' },
  program: { id: 'p', dayId: 'd1', weekIndex: 1, dayIndex: 1, label: 'Upper' }, items: [{ id: 's1_item_0', exerciseId: 'barbell_bench_press', orderIndex: 0, planned }] });
const done = (setIndex: number) => {
  const completedAt = `2026-12-28T16:0${setIndex}:00.000Z`;
  patchSessionItemPerformedInCache(queryClient, 's1', 's1_item_0', { setIndex, weight: 100, reps: 5, completedAt });
  return applySetCompletion({ sessionId: 's1', sessionItemId: 's1_item_0', exerciseId: 'barbell_bench_press', setIndex, weight: 100, reps: 5, completedAt });
};
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 20)); };
const restart = () => queryClient.clear();

beforeEach(async () => {
  await settle();
  h.online = true; h.cache.clear(); h.storage.clear(); h.server.sessions.clear(); h.server.items.clear(); h.server.calls.length = 0; queryClient.clear();
  keepOpenSessionsOnPhone(queryClient);
});

describe('without a connection', () => {
  it('starts, logs, survives a restart, and everything arrives once and in order', async () => {
    h.online = false;
    await start();
    expect((await openSession('s1')).items).toHaveLength(1);
    expect((await done(1)).wroteOnline).toBe(false);
    restart();
    const reopened = await openSession('s1');
    expect(reopened.items[0].performed?.sets.map((set) => set.setIndex)).toEqual([1]);
    expect((await readGuidedSession('s1')).items[0].performed?.sets).toHaveLength(1);
    await done(2);
    h.online = true;
    for (const op of await loadOfflineQueue()) delete op.lastAttemptAt;
    await deliverSessionStart('s1');
    await syncOfflineQueue();
    expect(h.server.calls.filter((call) => call.startsWith('start'))).toHaveLength(1);
    expect(h.server.calls[0]).toBe('start:s1');
    expect(h.server.items.get('s1_item_0').performed.sets).toHaveLength(2);
    expect(h.server.sessions.get('s1')).toMatchObject({ started_at: START, program_day_id: 'd1', decision_trace: { notificationMode: 'guided' } });
    expect(await loadOfflineQueue()).toEqual([]);
    expect((await loadLocalSession('s1'))?.startWaiting).toBeUndefined();
  });
  it('sets are not sent before their workout, however the queue is ordered', async () => {
    h.online = false; await start(); await done(1); h.online = true;
    await syncOfflineQueue();
    expect(h.server.calls.map((call) => call.split(':')[0])).toEqual(['start', 'set']);
  });
});

describe('with a connection', () => {
  it('opens before the server answers and sends the start in the background', async () => {
    await start();
    expect(queryClient.getQueryData<any>(['training:session', 's1']).items).toHaveLength(1);
    await settle();
    expect(h.server.sessions.has('s1')).toBe(true);
    expect((await done(1)).wroteOnline).toBe(true);
  });
  it('a server failure in the middle of a workout falls back to the phone copy with every set', async () => {
    await start(); await settle(); await done(1); await settle();
    h.online = false; restart();
    expect((await openSession('s1')).items[0].performed?.sets).toHaveLength(1);
  });
  it('a workout deleted before it was sent never appears on the server', async () => {
    h.online = false; await start(); await done(1);
    await deleteSessionEverywhere('s1');
    h.online = true; await syncOfflineQueue(); await settle();
    expect(h.server.sessions.size).toBe(0);
    expect(await listLocalSessions()).toEqual([]);
    expect(await loadOfflineQueue()).toEqual([]);
  });
});

describe('the session list', () => {
  const row = (id: string, started_at: string, ended_at: string | null = null) => ({ id, started_at, ended_at }) as any;
  it('adds a waiting workout, ignores old copies when the server answered, and knows an offline finish', async () => {
    const waiting = { session: row('new', '2026-12-28'), items: [], startWaiting: true };
    const sent = { session: row('old', '2026-12-20', '2026-12-20T18:00'), items: [] };
    expect(withLocalSessions([row('a', '2026-12-21')], [waiting, { ...sent, session: row('gone', '2026-12-19') }], true).map((s) => s.id)).toEqual(['new', 'a']);
    expect(withLocalSessions([row('old', '2026-12-20')], [sent], false)[0].ended_at).toBe('2026-12-20T18:00');
  });
  it('keeps a finished workout until its start was sent', async () => {
    h.online = false; await start(); await markLocalSessionEnded('s1', '2026-12-28T17:00:00Z');
    expect((await listLocalSessions())[0].session.ended_at).toBe('2026-12-28T17:00:00Z');
  });
  it('accepts the new queue entry and rejects a broken one', () => {
    expect(isValidOfflineQueuePayload([{ type: 'startSession', id: 's', payload: { session: {}, items: [] }, timestamp: START }])).toBe(true);
    expect(isValidOfflineQueuePayload([{ type: 'startSession', id: 's', payload: { session: {} }, timestamp: START }])).toBe(false);
  });
});
