/** ROUTINE_AUDIT.md N-0085: P1 easy final set, P2 large equipment steps, P3 all-out final set. */
import { afterEach, describe, expect, it } from 'vitest';
import type { TrainingSessionItemRow } from '@/lib/api';
import { getExerciseById, suggestPrescription } from '../engine';
import { effortCheckTarget } from '../effortCheck';
import { configureEquipmentSteps } from '../exerciseLoadingProfile';
import { completedPerformanceHistory, PERFORMANCE_HISTORY_SOURCE, type PerformanceHistoryItem } from '../performanceHistory';
import { coarseStepRangeMaximum, loadedRestartReps } from '../progression';
import { prescribedHistoryItem } from './fixtures/performanceHistory';

const goals = { build_muscle: 0.5, build_strength: 0.5, lose_fat: 0, get_fitter: 0 };
function session(id: string, day: number, reps: number, weight: number, range: [number, number], rpes: Array<number | undefined>, done = reps): PerformanceHistoryItem {
  const item = prescribedHistoryItem(id, `2026-12-${String(day).padStart(2, '0')}`, done, weight, reps, range);
  item.performed!.sets!.forEach((set, index) => { if (rpes[index] === undefined) delete set.rpe; else set.rpe = rpes[index]; });
  return item;
}
function next(id: string, range: [number, number], items: PerformanceHistoryItem[]) {
  const recent = completedPerformanceHistory(items, 3);
  const { reps, weight, progression } = suggestPrescription({ exercise: getExerciseById(id)!, goalWeights: goals, priority: 'isolation', plannedReps: range[0], plannedSetCount: 3, repRange: range,
    userState: { experienceLevel: 'advanced', performanceHistory: { source: PERFORMANCE_HISTORY_SOURCE, status: 'available', requestedExerciseIds: [id] },
      lastSessionPerformance: { [id]: recent[id][0] }, recentSessionPerformance: recent } });
  return { reps, weight, action: progression?.action };
}
afterEach(() => { configureEquipmentSteps(null); });
const LATERAL: [number, number] = [9, 14];

describe('lateral raises with 2 kg dumbbells', () => {
  it('blank effort: reps climb to 14, then 14 kg at the same effort, never past the range', () => {
    configureEquipmentSteps({ dumbbellIncrementKg: 2 });
    let reps = 11, weight = 12; const path: string[] = [];
    for (let day = 1; day <= 12; day++) {
      ({ reps, weight } = next('lateral_raises', LATERAL, [session('lateral_raises', day, reps, weight, LATERAL, [])]));
      path.push(`${weight}x${reps}`);
      expect(reps).toBeLessThanOrEqual(14);
      expect(weight % 2).toBe(0);
    }
    expect(path).toEqual(['12x12', '12x13', '12x14', '14x7', '14x8', '14x9', '14x10', '14x11', '14x12', '14x13', '14x14', '16x8']);
  });
  it('easy: the heavier dumbbell comes straight away', () => {
    configureEquipmentSteps({ dumbbellIncrementKg: 2 });
    expect(next('lateral_raises', LATERAL, [session('lateral_raises', 1, 12, 12, LATERAL, [undefined, undefined, 6])])).toEqual({ reps: 7, weight: 14, action: 'increase' });
  });
  it('about right: one more rep; nothing left: repeat', () => {
    expect(next('lateral_raises', LATERAL, [session('lateral_raises', 1, 11, 12, LATERAL, [undefined, undefined, 8])])).toEqual({ reps: 12, weight: 12, action: 'progress_reps' });
    expect(next('lateral_raises', LATERAL, [session('lateral_raises', 1, 11, 12, LATERAL, [undefined, undefined, 10])])).toEqual({ reps: 11, weight: 12, action: 'hold' });
  });
  it('changing to 2 kg steps from an odd weight is not a dead end', () => {
    configureEquipmentSteps({ dumbbellIncrementKg: 2 });
    const item = session('lateral_raises', 1, 11, 13, LATERAL, []);
    expect(next('lateral_raises', LATERAL, [item])).toMatchObject({ weight: 13, action: 'hold' });
    item.performed!.sets!.forEach((set) => { set.weight = 14; });
    expect(next('lateral_raises', LATERAL, [item]).weight).toBeGreaterThanOrEqual(14);
  });
});

describe('P2 and P3 bounds', () => {
  it('very light loads earn a big jump with a few extra reps, capped', () => {
    expect(coarseStepRangeMaximum(12, 1, [9, 14])).toBe(14);
    expect(coarseStepRangeMaximum(4, 2, [9, 14])).toBe(19);
    expect(loadedRestartReps(100, 6, 102.5, [3, 6])).toBe(5);
  });
  it('two all-out final sets with every rep done repeat; two missed targets still deload', () => {
    const hard = (day: number) => session('barbell_curl', day, 10, 30, [8, 12], [undefined, undefined, 10]);
    expect(next('barbell_curl', [8, 12], [hard(8), hard(1)])).toEqual({ reps: 10, weight: 30, action: 'hold' });
    const missed = (day: number) => session('barbell_curl', day, 10, 30, [8, 12], [], 8);
    expect(next('barbell_curl', [8, 12], [missed(8), missed(1)]).action).toBe('deload');
  });
});

describe('the effort question', () => {
  const row = (id: string, exerciseId: string, minute: number, extra: Partial<TrainingSessionItemRow> = {}, rpe?: number, reps = 10): TrainingSessionItemRow => ({
    id, session_id: 's', exercise_id: exerciseId, order_index: 0, skipped: false, created_at: '', autoregulation_adjustments: null,
    planned: { sets: [1, 2].map((setIndex) => ({ setIndex, targetReps: 10, suggestedWeight: 20, restSeconds: 60 })), priority: 'isolation', intents: [], decisionTrace: {} },
    performed: { sets: [1, 2].map((setIndex) => ({ setIndex, weight: 20, reps, ...(setIndex === 2 && rpe ? { rpe } : {}), completedAt: `2026-12-25T10:${String(minute + setIndex).padStart(2, '0')}:00Z` })) }, ...extra } as TrainingSessionItemRow);
  const now = Date.parse('2026-12-25T10:12:00Z');
  const ask = (items: TrainingSessionItemRow[], dismissed: string[] = [], time = now) => effortCheckTarget(items, getExerciseById, new Set(dismissed), time);

  it('asks about the exercise just finished only', () => {
    expect(ask([row('a', 'barbell_curl', 1), row('b', 'tricep_pushdown', 8)])).toMatchObject({ itemId: 'b', setIndex: 2, weight: 20, reps: 10 });
  });
  it('stays quiet once answered, skipped, stale, unfinished, or for a skipped set or a timed hold', () => {
    expect(ask([row('a', 'barbell_curl', 8, {}, 8)])).toBeNull();
    expect(ask([row('a', 'barbell_curl', 8)], ['a'])).toBeNull();
    expect(ask([row('a', 'barbell_curl', 1), row('b', 'tricep_pushdown', 8)], ['b'])).toBeNull();
    expect(ask([row('a', 'barbell_curl', 8)], [], now + 15 * 60_000)).toBeNull();
    expect(ask([row('a', 'barbell_curl', 8, { performed: { sets: [{ setIndex: 1, weight: 20, reps: 10, completedAt: '2026-12-25T10:09:00Z' }] } })])).toBeNull();
    expect(ask([row('a', 'barbell_curl', 8, {}, undefined, 0)])).toBeNull();
    expect(ask([row('a', 'plank', 8)])).toBeNull();
  });
});
