import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfflineOperation } from '@/lib/training/offlineQueueSchema';

const mocks = vi.hoisted(() => ({
  completeTrainingSet: vi.fn(),
  updateTrainingSetLog: vi.fn(),
  logTrainingEvent: vi.fn(),
  merge: vi.fn(),
  isNetworkAvailable: vi.fn(),
  storageFull: false,
  disk: new Map<string, string>(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => mocks.disk.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (mocks.storageFull) throw new Error('disk full');
      mocks.disk.set(key, value);
    },
  },
}));
vi.mock('@/lib/authUser', () => ({ getSessionUser: async () => null }));
vi.mock('@/lib/localData/database', () => ({ initializeLocalDatabase: async () => ({ ok: false }) }));
vi.mock('@/lib/localData/smallModuleMirrors', () => ({
  ASYNC_MIRROR_DOMAIN: { trainingOfflineQueue: 'q' },
  loadBlobMirrorForUser: vi.fn(),
  replaceTrainingOfflineQueueMirror: vi.fn(),
}));
vi.mock('@/data/TrainingRepository', () => ({
  completeTrainingSet: mocks.completeTrainingSet,
  updateTrainingSetLog: mocks.updateTrainingSetLog,
  logTrainingEvent: mocks.logTrainingEvent,
}));
vi.mock('@/lib/api', () => ({
  completeTrainingSet: mocks.completeTrainingSet,
  updateTrainingSetLog: mocks.updateTrainingSetLog,
  logTrainingEvent: mocks.logTrainingEvent,
  createTrainingSession: vi.fn(),
  updateTrainingSessionItem: vi.fn(),
}));
vi.mock('@/lib/training/trainingSetCompletionPersistence', () => ({
  mergePerformedSetsIntoSessionItemFromDb: mocks.merge,
}));
vi.mock('@react-native-community/netinfo', () => ({
  default: { fetch: async () => ({ isConnected: await mocks.isNetworkAvailable() }), addEventListener: vi.fn() },
}));

import { applySetCompletion, applySetSkip } from '@/lib/training/applySetCompletion';
import { applySetEdit } from '@/lib/training/applySetEdit';
import { enqueueOperation, isRetryReady, loadOfflineQueue } from '@/lib/training/offlineQueue';
import { syncOfflineQueue } from '@/lib/training/offlineSync';

const baseInput = {
  sessionId: 'sess-1',
  sessionItemId: 'item-1',
  exerciseId: 'bench',
  setIndex: 2,
  weight: 60,
  reps: 8,
  completedAt: '2026-12-24T10:00:00.000Z',
};
const queuedSet = (id: string, setIndex: number): OfflineOperation => ({
  type: 'insertSetLog',
  id,
  sessionItemId: 'item-1',
  exerciseId: 'bench',
  payload: { setIndex, weight: 60, reps: 8 },
  timestamp: `2026-12-24T09:0${setIndex}:00.000Z`,
});
const gate = () => {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.disk.clear();
  mocks.storageFull = false;
  mocks.completeTrainingSet.mockReset().mockResolvedValue({ log: null, performed: { sets: [] } });
  mocks.updateTrainingSetLog.mockResolvedValue({});
  mocks.logTrainingEvent.mockResolvedValue(undefined);
  mocks.merge.mockResolvedValue(undefined);
  mocks.isNetworkAvailable.mockResolvedValue(true);
});

describe('applySetCompletion', () => {
  it('saves a set with one request and leaves nothing queued', async () => {
    const result = await applySetCompletion(baseInput);
    expect(mocks.completeTrainingSet).toHaveBeenCalledTimes(1);
    expect(mocks.completeTrainingSet).toHaveBeenCalledWith({
      id: result.setLogId, sessionItemId: 'item-1', exerciseId: 'bench', setIndex: 2, weight: 60, reps: 8,
      rpe: undefined, completedAt: baseInput.completedAt,
    });
    expect(mocks.merge).not.toHaveBeenCalled();
    expect(result.wroteOnline).toBe(true);
    expect(result.setLogId).toContain('item-1_set_2');
    expect(await loadOfflineQueue()).toEqual([]);
  });

  it('has the set on the phone before the request is sent', async () => {
    let queuedDuringRequest: OfflineOperation[] = [];
    mocks.completeTrainingSet.mockImplementation(async () => {
      queuedDuringRequest = await loadOfflineQueue();
      return {};
    });
    const { setLogId } = await applySetCompletion(baseInput);
    expect(queuedDuringRequest).toMatchObject([{ id: setLogId }]);
  });

  it('offline: keeps the set with its time and sends nothing', async () => {
    mocks.isNetworkAvailable.mockResolvedValue(false);
    const result = await applySetCompletion(baseInput);
    expect(result.wroteOnline).toBe(false);
    expect(mocks.completeTrainingSet).not.toHaveBeenCalled();
    expect(await loadOfflineQueue()).toMatchObject([
      { type: 'insertSetLog', id: result.setLogId, payload: { setIndex: 2, weight: 60, reps: 8, completedAt: baseInput.completedAt } },
    ]);
  });

  it('a final failure keeps the set under the same id, and the replay sends that id', async () => {
    mocks.completeTrainingSet.mockRejectedValue(new Error('network blip'));
    const result = await applySetCompletion(baseInput);
    expect(mocks.completeTrainingSet).toHaveBeenCalledTimes(3);
    expect(result.wroteOnline).toBe(false);
    mocks.completeTrainingSet.mockReset().mockResolvedValue({});
    expect(await syncOfflineQueue()).toMatchObject({ success: 1, failed: 0 });
    expect(mocks.completeTrainingSet).toHaveBeenCalledWith(
      expect.objectContaining({ id: result.setLogId, completedAt: baseInput.completedAt }),
    );
    expect(await loadOfflineQueue()).toEqual([]);
  });

  it('a replaced exercise is not retried and the set is not dropped', async () => {
    mocks.completeTrainingSet.mockRejectedValue(Object.assign(new Error('changed'), { code: 'TS409' }));
    expect((await applySetCompletion(baseInput)).wroteOnline).toBe(false);
    expect(mocks.completeTrainingSet).toHaveBeenCalledTimes(1);
    expect(await loadOfflineQueue()).toHaveLength(1);
  });

  it('sends the sets of a session in order, one at a time', async () => {
    const first = gate();
    const order: number[] = [];
    mocks.completeTrainingSet.mockImplementation(async ({ setIndex }: { setIndex: number }) => {
      order.push(setIndex);
      if (setIndex === 1) await first.opened;
      return {};
    });
    const one = applySetCompletion({ ...baseInput, setIndex: 1 });
    const two = applySetCompletion({ ...baseInput, setIndex: 2 });
    await vi.waitFor(() => expect(order).toEqual([1]));
    first.open();
    await Promise.all([one, two]);
    expect(order).toEqual([1, 2]);
  });

  it('full storage: saves online, and reports a failure only when that fails too', async () => {
    mocks.storageFull = true;
    expect((await applySetCompletion(baseInput)).wroteOnline).toBe(true);
    mocks.completeTrainingSet.mockRejectedValue(new Error('down'));
    await expect(applySetCompletion(baseInput)).rejects.toThrow('down');
  });

  it('does not wait for the event log', async () => {
    mocks.logTrainingEvent.mockReturnValue(new Promise(() => undefined));
    expect((await applySetCompletion(baseInput)).wroteOnline).toBe(true);
  });
});

describe('applySetSkip', () => {
  it('writes a set of zero weight and reps and reports the skip', async () => {
    await applySetSkip({ sessionId: 'sess-1', sessionItemId: 'item-1', exerciseId: 'bench', setIndex: 1 });
    expect(mocks.completeTrainingSet).toHaveBeenCalledWith(expect.objectContaining({ setIndex: 1, weight: 0, reps: 0 }));
    expect(mocks.logTrainingEvent).toHaveBeenCalledWith('training_set_skipped', {
      exerciseId: 'bench', sessionId: 'sess-1', setIndex: 1,
    });
  });
});

describe('offline queue', () => {
  it('keeps every set when several are queued at once', async () => {
    await Promise.all([1, 2, 3, 4].map((n) => enqueueOperation(queuedSet(`log-${n}`, n))));
    expect((await loadOfflineQueue()).map((op) => (op as { id: string }).id)).toEqual(['log-1', 'log-2', 'log-3', 'log-4']);
  });

  it('keeps a set that is queued while a sync is running', async () => {
    await enqueueOperation(queuedSet('log-1', 1));
    const request = gate();
    mocks.completeTrainingSet.mockImplementation(async () => { await request.opened; return {}; });
    const syncing = syncOfflineQueue();
    await vi.waitFor(() => expect(mocks.completeTrainingSet).toHaveBeenCalled());
    await enqueueOperation(queuedSet('log-2', 2));
    request.open();
    await syncing;
    expect(await loadOfflineQueue()).toMatchObject([{ id: 'log-2' }]);
  });

  it('never gives a set up, however often it failed', () => {
    const longAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    expect(isRetryReady({ ...queuedSet('log-1', 1), retryCount: 500, lastAttemptAt: longAgo })).toBe(true);
    expect(isRetryReady({ ...queuedSet('log-1', 1), retryCount: 500, lastAttemptAt: new Date().toISOString() })).toBe(false);
  });
});

describe('applySetEdit', () => {
  const edit = { ...baseInput, weight: 65, reps: 6, setLogId: '' };

  it('changes a set that is still queued in place, so it is sent once with the new values', async () => {
    mocks.isNetworkAvailable.mockResolvedValue(false);
    const { setLogId } = await applySetCompletion(baseInput);
    expect(await applySetEdit({ ...edit, setLogId })).toEqual({ wroteOnline: false, createdNewLog: false });
    expect(await loadOfflineQueue()).toMatchObject([{ id: setLogId, payload: { weight: 65, reps: 6 } }]);
  });

  it('an edit made while the set is being sent arrives after it', async () => {
    const request = gate();
    mocks.completeTrainingSet.mockImplementation(async () => { await request.opened; return {}; });
    const done = applySetCompletion({ ...baseInput, setLogId: 'log-x' });
    await vi.waitFor(() => expect(mocks.completeTrainingSet).toHaveBeenCalled());
    const edited = applySetEdit({ ...edit, setLogId: 'log-x' });
    request.open();
    await Promise.all([done, edited]);
    expect(mocks.updateTrainingSetLog).toHaveBeenCalledWith('log-x', { weight: 65, reps: 6, rpe: null });
    expect(await loadOfflineQueue()).toEqual([]);
  });

  it('a failed edit is queued and replayed onto the log row and the item', async () => {
    mocks.updateTrainingSetLog.mockRejectedValueOnce(new Error('timeout'));
    expect((await applySetEdit({ ...edit, setLogId: 'log-x' })).wroteOnline).toBe(false);
    expect(await syncOfflineQueue()).toMatchObject({ success: 1, failed: 0 });
    expect(mocks.updateTrainingSetLog).toHaveBeenLastCalledWith('log-x', { weight: 65, reps: 6, rpe: null });
    expect(mocks.merge).toHaveBeenLastCalledWith('item-1', [expect.objectContaining({ setIndex: 2, weight: 65 })], 'bench');
    expect(await loadOfflineQueue()).toEqual([]);
  });
});
