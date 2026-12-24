/** N-0078: retry, saved history, "unavailable", and the close -> history -> plan order. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ cache: new Map<string, string>(), read: vi.fn(), owner: 'u1' as string | null }));
vi.mock('@/lib/api', () => ({ getRecentExercisePerformances: h.read }));
vi.mock('@/lib/supabase', () => ({ readPersistedSession: vi.fn(async () => (h.owner ? { user: { id: h.owner } } : null)) }));
vi.mock('@/lib/userSettings', () => ({ getUserSettings: vi.fn(async () => ({})) }));
vi.mock('@/lib/localData/readCacheRepository', () => ({
  saveReadCache: vi.fn(async (u: string, k: string, v: unknown) => void h.cache.set(`${u}:${k}`, JSON.stringify(v))),
  loadReadCache: vi.fn(async (u: string, k: string) => JSON.parse(h.cache.get(`${u}:${k}`) ?? 'null')),
}));

import { completedPerformanceHistory } from '../performanceHistory';
import { repeatPreviousPrescriptions } from '../previousPrescription';
import { closedSinceLaunch, noteSessionClosed, noteSessionOpenAgain, sessionCloseCount } from '../sessionCloseSignal';
import { HISTORY_RETRY_DELAYS_MS, loadTrainingPerformanceSeed } from '../trainingProgramPerformanceSeed';
import { historyToken, trainingPlanGate } from '../trainingPlanGate';
import { getExerciseById } from '../engine';
import type { SessionPlan } from '../types';
import { decemberItems } from './fixtures/december2026';

const quick = { retryDelaysMs: [0, 0, 0] };
const recent = completedPerformanceHistory(decemberItems(), 6);
beforeEach(() => { h.cache.clear(); h.read.mockReset(); h.owner = 'u1'; });

describe('history read', () => {
  it('retries three times with growing waits', async () => {
    expect(HISTORY_RETRY_DELAYS_MS).toHaveLength(3);
    expect([...HISTORY_RETRY_DELAYS_MS]).toEqual([...HISTORY_RETRY_DELAYS_MS].sort((a, b) => a - b));
    h.read.mockRejectedValueOnce(new Error('1')).mockRejectedValueOnce(new Error('2')).mockRejectedValueOnce(new Error('3')).mockResolvedValue(recent);
    expect((await loadTrainingPerformanceSeed(undefined, quick)).status).toBe('available');
    expect(h.read).toHaveBeenCalledTimes(4);
  });

  it('uses the last good history when every try fails', async () => {
    h.read.mockResolvedValueOnce(recent);
    const good = await loadTrainingPerformanceSeed(undefined, quick);
    h.read.mockRejectedValue(new Error('offline'));
    const saved = await loadTrainingPerformanceSeed(undefined, quick);
    expect(saved).toEqual(JSON.parse(JSON.stringify(good)));
    // One exercise is served from the same saved history (exercise replacement).
    expect((await loadTrainingPerformanceSeed(['shrugs'], quick)).recentSessionPerformance.shrugs).toHaveLength(2);
  });

  it('a single-exercise read never replaces the saved history', async () => {
    h.read.mockResolvedValue({ shrugs: recent.shrugs });
    await loadTrainingPerformanceSeed(['shrugs'], quick);
    expect(h.cache.size).toBe(0);
  });

  it('another account cannot read it; no read and no saved history is "unavailable"', async () => {
    h.read.mockResolvedValueOnce(recent);
    await loadTrainingPerformanceSeed(undefined, quick);
    h.owner = 'u2';
    h.read.mockRejectedValue(new Error('offline'));
    expect(await loadTrainingPerformanceSeed(undefined, quick)).toMatchObject({ status: 'unavailable', lastSessionPerformance: {} });
  });
});

describe('order: close, then history, then plan', () => {
  it('a plan cannot be frozen from history read before the idle close', async () => {
    h.read.mockResolvedValue(recent);
    const seed = await loadTrainingPerformanceSeed(undefined, quick);
    const before = historyToken(1000, sessionCloseCount());
    // Nothing is ready until the idle-close pass for this list has finished.
    expect(trainingPlanGate({ token: before, closedFor: null, read: undefined })).toBe('waiting');
    expect(trainingPlanGate({ token: before, closedFor: null, read: { token: before, seed } })).toBe('waiting');
    expect(trainingPlanGate({ token: before, closedFor: before, read: { token: before, seed } })).toBe('ready');

    noteSessionClosed('dec21'); // what closeTrainingSession does
    const after = historyToken(1000, sessionCloseCount());
    expect(after).not.toBe(before);
    expect(trainingPlanGate({ token: after, closedFor: before, read: { token: before, seed } })).toBe('waiting');
    expect(trainingPlanGate({ token: after, closedFor: after, read: { token: before, seed } })).toBe('waiting');
    expect(trainingPlanGate({ token: after, closedFor: after, read: { token: after, seed } })).toBe('ready');
  });

  it('remembers what was closed until it is reopened', () => {
    noteSessionClosed('s');
    expect(closedSinceLaunch('s')).toBe(true);
    noteSessionOpenAgain('s');
    expect(closedSinceLaunch('s')).toBe(false);
  });

  it('unavailable history blocks planning', async () => {
    h.read.mockRejectedValue(new Error('offline'));
    h.owner = null;
    const seed = await loadTrainingPerformanceSeed(undefined, quick);
    expect(trainingPlanGate({ token: 't', closedFor: 't', read: { token: 't', seed } })).toBe('history_unavailable');
  });
});

describe('repeat the last prescriptions', () => {
  const plan = (id: string, weight: number) => {
    const exercise = getExerciseById(id)!;
    return { exercises: [{ exerciseId: id, exercise, orderIndex: 0, priority: 'primary', intents: exercise.intents,
      plannedSets: [1, 2, 3].map(setIndex => ({ setIndex, targetReps: 8, suggestedWeight: weight, restSeconds: 90 })),
      warmupSets: [{ weight: 30, reps: 5 }], decisionTrace: {} }] } as unknown as SessionPlan;
  };
  const sets = (suggestedWeight: number, targetReps: number) => [{ targetReps, suggestedWeight }];

  it('uses the earlier load and reps, not the baseline', () => {
    const item = repeatPreviousPrescriptions(plan('overhead_press', 72.5), { overhead_press: { sets: sets(77.5, 5), performed: [] } }).exercises[0];
    expect(item.plannedSets.map(s => [s.suggestedWeight, s.targetReps])).toEqual([[77.5, 5], [77.5, 5], [77.5, 5]]);
    expect(item.warmupSets!.map(w => w.weight)).toEqual([30, 47.5, 62.5]);
  });
  it('a prescription that asked for a load repeats the load then logged', () => {
    const item = repeatPreviousPrescriptions(plan('lateral_raises', 0), { lateral_raises: { sets: sets(0, 12), performed: [{ weight: 10, reps: 12 }, { weight: 12, reps: 12 }, { weight: 12, reps: 12 }] } }).exercises[0];
    expect(item.plannedSets[0]).toMatchObject({ suggestedWeight: 12 });
    expect(item.plannedSets[0].loadRequiresConfirmation).toBeUndefined();
  });
  it('an exercise with no earlier prescription asks for a load; bodyweight work does not', () => {
    const unknown = repeatPreviousPrescriptions(plan('overhead_press', 72.5), {}).exercises[0];
    expect(unknown.plannedSets[0]).toMatchObject({ suggestedWeight: 0, loadRequiresConfirmation: true });
    expect(unknown.warmupSets).toBeUndefined();
    expect(repeatPreviousPrescriptions(plan('pull_ups', 0), {}).exercises[0].plannedSets[0].loadRequiresConfirmation).toBeUndefined();
  });
});
