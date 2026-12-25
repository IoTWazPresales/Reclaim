/** ROUTINE_AUDIT.md N-0086: weights come from what was lifted, also after ramped sets or a new rep range. */
import { afterEach, describe, expect, it } from 'vitest';
import { getExerciseById, suggestPrescription } from '../engine';
import { configureEquipmentSteps } from '../exerciseLoadingProfile';
import { completedPerformanceHistory, PERFORMANCE_HISTORY_SOURCE, type PerformanceHistoryItem } from '../performanceHistory';
import { hasOwnLoadHistory } from '../progression';
import { programmeWeekProposal } from '../programmeWeekProposal';
import { operatorPlan } from './fixtures/operatorProfile';
import { prescribedHistoryItem } from './fixtures/performanceHistory';

const goals = { build_muscle: 0.5, build_strength: 0.5, lose_fat: 0, get_fitter: 0 };
const ramp = (id: string, day: number, planned: number, reps: number, range: [number, number], weights: number[]): PerformanceHistoryItem => {
  const item = prescribedHistoryItem(id, `2026-12-${String(day).padStart(2, '0')}`, reps, planned, reps, range);
  item.planned!.sets = weights.map((_, index) => ({ setIndex: index + 1, targetReps: reps, suggestedWeight: planned, restSeconds: 90, ...(planned ? {} : { loadRequiresConfirmation: true }) }));
  item.performed!.sets = weights.map((weight, index) => ({ setIndex: index + 1, weight, reps, completedAt: item.performed!.sets![0].completedAt }));
  return item;
};
const state = (id: string, items: PerformanceHistoryItem[], extra = {}) => {
  const recent = completedPerformanceHistory(items, 6);
  return { experienceLevel: 'advanced' as const, performanceHistory: { source: PERFORMANCE_HISTORY_SOURCE, status: 'available' as const, requestedExerciseIds: [id] },
    lastSessionPerformance: { [id]: recent[id][0] }, recentSessionPerformance: recent, ...extra };
};
const next = (id: string, range: [number, number], reps: number, items: PerformanceHistoryItem[], extra = {}) =>
  suggestPrescription({ exercise: getExerciseById(id)!, goalWeights: goals, priority: 'accessory', plannedReps: reps, plannedSetCount: 3, repRange: range, userState: state(id, items, extra) }).weight;
afterEach(() => configureEquipmentSteps(null));

describe('N-0086 recent work sets the weight', () => {
  it('30, 50, 70 kg on a first hack squat day gives a real weight, not another question', () => {
    const items = [ramp('hack_squat', 8, 0, 9, [7, 12], [30, 50, 70])];
    expect(next('hack_squat', [6, 12], 8, items)).toBe(67.5);
    expect(hasOwnLoadHistory(getExerciseById('hack_squat')!, state('hack_squat', items))).toBe(true);
  });
  it('a ramped T-bar row looks at the two sessions before it and never passes the heaviest lift', () => {
    const items = [ramp('t_bar_row', 22, 45, 7, [6, 10], [50, 45, 45]), ramp('t_bar_row', 15, 45, 7, [6, 10], [45, 50, 55]), ramp('t_bar_row', 3, 45, 7, [6, 10], [50, 55, 55])];
    expect(next('t_bar_row', [6, 10], 7, items)).toBe(50);
    expect(next('t_bar_row', [6, 10], 7, items.slice(0, 1))).toBeLessThan(50);
  });
  it('a new rep range uses the work done, not an older baseline', () => {
    const items = [prescribedHistoryItem('barbell_row', '2026-12-21', 8, 90, 8, [6, 12])];
    const extra = { estimated1RM: { barbell_row: 80 }, baselineUpdatedAt: { barbell_row: '2026-11-05T00:00:00Z' } };
    expect(next('barbell_row', [8, 12], 10, items, extra)).toBeGreaterThan(75);
  });
  it('never loaded: still asks', () => {
    expect(hasOwnLoadHistory(getExerciseById('leg_curls')!, state('hack_squat', [ramp('hack_squat', 8, 0, 9, [7, 12], [30, 50, 70])]))).toBe(false);
  });
  it('a set saved after the workout closed does not mark the whole week as broken', () => {
    const plan = operatorPlan(5);
    const input = plan.programme!.input;
    const id = [...programmeWeekProposal(plan, 1, input).values()].flatMap((day) => day.exercises).find((item) => item.priority === 'isolation')!.exerciseId;
    const late = ramp(id, 21, 25, 12, [10, 15], [25, 25, 25]);
    late.performed!.sets!.forEach((set) => { set.completedAt = new Date(Date.parse(late.training_sessions!.ended_at!) + 60_000).toISOString(); });
    const history = state(id, [late]);
    expect(history.lastSessionPerformance[id].evidence!.reasons).toContain('completion_outside_session');
    const week = [...programmeWeekProposal(plan, 1, { ...input, ...history, performanceHistory: { ...history.performanceHistory } }).values()];
    expect(week[0].weeklyValidation!.issues.filter((entry) => entry.severity === 'error')).toEqual([]);
  });
});
