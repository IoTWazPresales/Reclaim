/**
 * N-0076 acceptance: progression from real logged work (capacity evidence,
 * uniform different load, load confirmation, equipment steps).
 *
 * History rows are PerformanceHistoryItem records projected through the real
 * completedPerformanceHistory, exactly as the app reads training_session_items.
 * The operator's numbers are fixtures only; production code has no user ids,
 * weekdays or expected outputs. Each fixture prints expected vs actual for the
 * evidence record (docs/training/recovery/evidence/progression-logged-work-20261203.md).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { getExerciseById, getRepRange, suggestPrescription } from '../engine';
import { completedPerformanceHistory, PERFORMANCE_HISTORY_SOURCE, type PerformanceHistoryItem } from '../performanceHistory';
import {
  ABOVE_PRESCRIPTION_UNLOGGED_RIR, CAPACITY_OUTLIER_RATIO, HISTORY_SESSIONS_PER_EXERCISE, capacityTraceField,
  epleyRpe8WorkingWeight, getWeightStep, mostCommonLoggedLoad, prescriptionContext, type ExposureContext,
} from '../progression';
import { EXPOSURE_ROLE_POLICY } from '../weeklyProgramme';
import { slotExposureContext, weekExposureBenchmarks } from '../exposureBenchmark';
import { requiresLoadConfirmation } from '../loadConfirmation';
import {
  configureEquipmentSteps, DEFAULT_DUMBBELL_INCREMENT_KG, DEFAULT_PLATE_STEP_KG, DUMBBELL_INCREMENT_OPTIONS_KG,
  getExerciseIncrementKg, PLATE_STEP_OPTIONS_KG,
} from '../exerciseLoadingProfile';
import { OPERATOR_BASELINES } from './fixtures/operatorProfile';
import type { ExercisePrescription, GoalWeights, UserState } from '../types';
import type { ExposureRole } from '../weeklyProgrammeTypes';

const GOALS: GoalWeights = { build_muscle: 0.5, build_strength: 0.5, lose_fat: 0, get_fitter: 0 };
const BASELINE_AT = '2026-11-01T00:00:00Z';
const range = (role: ExposureRole) => getRepRange('primary', EXPOSURE_ROLE_POLICY[role].goals);
const ex = (id: string) => { const value = getExerciseById(id); if (!value) throw new Error(id); return value; };
const BENCH = 'barbell_bench_press';

type Logged = [weight: number, reps: number, rpe?: number];
type Planned = { sets: number; reps: number; weight: number; repRange: [number, number]; exposure?: ExposureRole; confirm?: boolean };

function item(exerciseId: string, sequence: number, planned: Planned, logged: Logged[]): PerformanceHistoryItem {
  const day = new Date(Date.UTC(2026, 10, 2 + sequence)).toISOString().slice(0, 10);
  return {
    id: `${exerciseId}-item-${sequence}`, session_id: `session-${exerciseId}-${sequence}`, exercise_id: exerciseId, skipped: false,
    planned: {
      sets: Array.from({ length: planned.sets }, (_, index) => ({ setIndex: index + 1, targetReps: planned.reps, suggestedWeight: planned.weight, restSeconds: 120,
        ...(planned.confirm ? { loadRequiresConfirmation: true } : {}) })),
      decisionTrace: { prescriptionContext: prescriptionContext(planned.repRange, planned.exposure) },
    },
    performed: { sets: logged.map(([weight, reps, rpe], index) => ({ setIndex: index + 1, weight, reps, ...(rpe == null ? {} : { rpe }), completedAt: `${day}T10:${10 + index}:00Z` })) },
    autoregulation_adjustments: null,
    training_sessions: { started_at: `${day}T10:00:00Z`, ended_at: `${day}T11:00:00Z` },
  };
}

function state(exerciseId: string, items: PerformanceHistoryItem[], baseline?: number): UserState {
  const recent = completedPerformanceHistory(items, HISTORY_SESSIONS_PER_EXERCISE);
  return {
    experienceLevel: 'advanced',
    estimated1RM: baseline ? { [exerciseId]: baseline } : {},
    baselineUpdatedAt: baseline ? { [exerciseId]: BASELINE_AT } : {},
    performanceHistory: { source: PERFORMANCE_HISTORY_SOURCE, status: items.length ? 'available' : 'missing', requestedExerciseIds: [exerciseId] },
    lastSessionPerformance: recent[exerciseId]?.length ? { [exerciseId]: recent[exerciseId][0] } : {},
    recentSessionPerformance: recent,
  };
}

function exposureFor(exerciseId: string, role: ExposureRole): ExposureContext {
  const benchmarks = weekExposureBenchmarks([{ dayKey: '1', slots: [{ exerciseId, exposure: 'strength', repRange: range('strength') }] }]);
  return slotExposureContext({ exerciseId, exposure: role, repRange: range(role), reps: EXPOSURE_ROLE_POLICY[role].targetReps }, benchmarks)!;
}

function next(exerciseId: string, items: PerformanceHistoryItem[], opts: { repRange: [number, number]; reps: number; sets: number; role?: ExposureRole; baseline?: number }): ExercisePrescription {
  return suggestPrescription({ exercise: ex(exerciseId), plannedReps: opts.reps, priority: 'primary', plannedSetCount: opts.sets, goalWeights: GOALS,
    repRange: opts.repRange, userState: state(exerciseId, items, opts.baseline), ...(opts.role ? { exposure: exposureFor(exerciseId, opts.role) } : {}) });
}

const report: string[] = [];
const row = (fixture: string, expected: string, actual: string) => { report.push(`${fixture} | expected ${expected} | actual ${actual}`); };

describe('N-0076 policy constants (named once, cited in ROUTINE_AUDIT.md)', () => {
  it('uses the approved defaults', () => {
    expect([ABOVE_PRESCRIPTION_UNLOGGED_RIR, CAPACITY_OUTLIER_RATIO]).toEqual([0, 1.5]);
    expect([DEFAULT_DUMBBELL_INCREMENT_KG, DEFAULT_PLATE_STEP_KG]).toEqual([1, 2.5]);
  });
  it('most common logged load; a tie resolves to the lower load', () => {
    expect(mostCommonLoggedLoad([{ weight: 105, reps: 12 }, { weight: 106, reps: 12 }, { weight: 105, reps: 12 }])).toBe(105);
    expect(mostCommonLoggedLoad([{ weight: 30, reps: 12 }, { weight: 35, reps: 12 }])).toBe(30);
    expect(mostCommonLoggedLoad([{ weight: 0, reps: 12 }])).toBe(0);
  });
});

describe('N-0076 B1 capacity evidence', () => {
  const strength = range('strength');

  it('bench benchmark 4×5 @97.5, logged 100×5, 105×5, 110×5@8, 110×5@10 → 102.5×5; Wednesday follows the capacity estimate', () => {
    const baseline = OPERATOR_BASELINES.barbell_bench_press;
    const first = next(BENCH, [], { repRange: strength, reps: 5, sets: 4, role: 'strength', baseline });
    expect([first.reps, first.weight]).toEqual([5, 97.5]);
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 97.5, repRange: strength, exposure: 'strength' }, [[100, 5], [105, 5], [110, 5, 8], [110, 5, 10]])];
    expect(completedPerformanceHistory(logged, HISTORY_SESSIONS_PER_EXERCISE)[BENCH][0].evidence?.reasons).toEqual(['mixed_loads']);
    const monday = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4, role: 'strength', baseline });
    row('bench benchmark (Mon)', '102.5×5, governing 110×5@10', `${monday.weight}×${monday.reps}, governing ${monday.progression?.capacity?.governingSet?.weight}×${monday.progression?.capacity?.governingSet?.reps}@${monday.progression?.capacity?.governingSet?.rpe}`);
    expect([monday.weight, monday.reps]).toEqual([102.5, 5]);
    expect(monday.progression?.action).toBe('increase');
    expect(monday.progression?.capacity?.governingSet).toMatchObject({ setIndex: 4, weight: 110, reps: 5, rpe: 10, rir: 0 });
    expect(monday.progression?.capacity?.heaviestTargetLoad).toBe(110);
    expect(monday.reason).toContain('110kg × 5 (RPE 10)');

    const hypertrophy = range('hypertrophy');
    const wednesday = next(BENCH, logged, { repRange: hypertrophy, reps: EXPOSURE_ROLE_POLICY.hypertrophy.targetReps, sets: 4, role: 'hypertrophy', baseline });
    const derived = epleyRpe8WorkingWeight(110 * (1 + 5 / 30), EXPOSURE_ROLE_POLICY.hypertrophy.targetReps, getWeightStep(ex(BENCH)));
    row('bench follower (Wed)', 'report', `${wednesday.weight}×${wednesday.reps} (${wednesday.progression?.action})`);
    expect(wednesday.progression?.action).toBe('follow_benchmark');
    expect([wednesday.weight, wednesday.reps]).toEqual([derived, EXPOSURE_ROLE_POLICY.hypertrophy.targetReps]);
  });

  it('t_bar_row 3×7 @45, logged 45×7, 50×7, 60×7@9 → 57.5×7', () => {
    const hypertrophy = range('hypertrophy');
    expect(7).toBeGreaterThanOrEqual(hypertrophy[0]);
    const logged = [item('t_bar_row', 0, { sets: 3, reps: 7, weight: 45, repRange: hypertrophy }, [[45, 7], [50, 7], [60, 7, 9]])];
    const result = next('t_bar_row', logged, { repRange: hypertrophy, reps: 7, sets: 3 });
    row('t_bar_row', '57.5×7', `${result.weight}×${result.reps}`);
    expect([result.weight, result.reps]).toEqual([57.5, 7]);
  });

  it('barbell_curl 3×12 @20, logged 25×12, 30×12, 20×12 (no RPE) → 27.5×12: unrated set above the prescription counts as all-out', () => {
    const hypertrophy = range('hypertrophy');
    expect(hypertrophy[1]).toBeGreaterThanOrEqual(12);
    const logged = [item('barbell_curl', 0, { sets: 3, reps: 12, weight: 20, repRange: hypertrophy }, [[25, 12], [30, 12], [20, 12]])];
    const result = next('barbell_curl', logged, { repRange: hypertrophy, reps: 12, sets: 3 });
    row('barbell_curl', '27.5×12', `${result.weight}×${result.reps}`);
    expect([result.weight, result.reps]).toEqual([27.5, 12]);
    expect(result.progression?.capacity?.governingSet).toMatchObject({ weight: 30, reps: 12, rir: ABOVE_PRESCRIPTION_UNLOGGED_RIR });
    expect(result.weight).toBeLessThanOrEqual(30);
  });

  it('typo 600×5 among 100×5 sets is ignored and flagged in the decision and decision trace', () => {
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 100, repRange: strength }, [[100, 5], [100, 5], [600, 5], [100, 5]])];
    const result = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4 });
    const ignored = result.progression?.capacity?.ignoredSets ?? [];
    row('typo set', 'ignored and flagged', `ignored ${ignored.map((set) => `${set.weight}×${set.reps}`).join(',')}; next ${result.weight}×${result.reps} (${result.progression?.action})`);
    expect(ignored.map((set) => [set.setIndex, set.weight, set.reps])).toEqual([[3, 600, 5]]);
    expect(result.weight).toBe(100);
    expect(result.progression?.action).toBe('hold');
    expect(result.reason).toContain('Ignored a logged set of 600kg × 5');
    expect(capacityTraceField(result.progression).capacityEvidence?.ignoredSets).toHaveLength(1);
  });

  it('upward only: capacity that implies a lower load falls through to the existing repeat', () => {
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 100, repRange: strength }, [[100, 5, 8], [100, 5, 9], [102.5, 5, 10], [100, 5, 9]])];
    const result = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4 });
    expect(result.progression?.capacity).toBeUndefined();
    expect([result.progression?.action, result.weight, result.reps]).toEqual(['hold', 100, 5]);
  });

  it('capacity sessions never count toward hold streaks or deload', () => {
    const missed: Logged[] = [[100, 5, 9], [100, 5, 9], [100, 4, 10], [100, 4, 10]];
    const items = [
      item(BENCH, 0, { sets: 4, reps: 5, weight: 100, repRange: strength }, missed),
      item(BENCH, 1, { sets: 4, reps: 5, weight: 100, repRange: strength }, [[100, 5, 9], [95, 5, 9], [100, 4, 10], [95, 4, 10]]),
    ];
    const result = next(BENCH, items, { repRange: strength, reps: 5, sets: 4 });
    expect(result.progression?.action).toBe('hold');
    expect(result.weight).toBe(100);
  });
});

describe('N-0076 B2 uniform different load', () => {
  const strength = range('strength');
  it.each([[undefined], [8]])('97.5 prescription, 4×5 @100 (RPE %s) → 100×6', (rpe) => {
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 97.5, repRange: strength, exposure: 'strength' }, Array.from({ length: 4 }, (): Logged => [100, 5, rpe]))];
    const result = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4, role: 'strength' });
    row(`uniform load (RPE ${rpe ?? 'none'})`, '100×6', `${result.weight}×${result.reps}`);
    expect([result.weight, result.reps]).toEqual([100, 6]);
    expect(result.progression?.action).toBe('progress_reps');
  });

  it('a uniform lighter load becomes the basis without progression', () => {
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 100, repRange: strength }, Array.from({ length: 4 }, (): Logged => [95, 5, 8]))];
    const result = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4 });
    expect([result.progression?.action, result.weight, result.reps]).toEqual(['hold', 95, 5]);
  });

  it('heavier but a target missed: the heavier load is the basis, no progression', () => {
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 97.5, repRange: strength }, [[100, 5, 9], [100, 5, 9], [100, 4, 10], [100, 4, 10]])];
    const result = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4 });
    expect([result.progression?.action, result.weight, result.reps]).toEqual(['hold', 100, 5]);
  });
});

describe('N-0076 B3 load confirmation', () => {
  const hypertrophy = range('hypertrophy');
  it('cable_crunch, confirmation needed, logged 30×12, 30×12 (2 of 3) → 30, no confirmation', () => {
    const logged = [item('cable_crunch', 0, { sets: 3, reps: 12, weight: 0, repRange: hypertrophy, confirm: true }, [[30, 12], [30, 12]])];
    const result = next('cable_crunch', logged, { repRange: hypertrophy, reps: 12, sets: 3 });
    row('cable_crunch', '30, no confirmation', `${result.weight}×${result.reps}, confirmation ${requiresLoadConfirmation(ex('cable_crunch'), result.weight) ? 'asked' : 'not asked'}`);
    expect(result.weight).toBe(30);
    expect(requiresLoadConfirmation(ex('cable_crunch'), result.weight)).toBe(false);
  });

  it('calf_raises, confirmation needed, logged 105×12, 106×12, 105×12 → 105, no confirmation', () => {
    const logged = [item('calf_raises', 0, { sets: 3, reps: 12, weight: 0, repRange: hypertrophy, confirm: true }, [[105, 12], [106, 12], [105, 12]])];
    const result = next('calf_raises', logged, { repRange: hypertrophy, reps: 12, sets: 3 });
    row('calf_raises', '105, no confirmation', `${result.weight}×${result.reps}, confirmation ${requiresLoadConfirmation(ex('calf_raises'), result.weight) ? 'asked' : 'not asked'}`);
    expect(result.weight).toBe(105);
    expect(requiresLoadConfirmation(ex('calf_raises'), result.weight)).toBe(false);
  });
});

describe('N-0076 B5 exact prescription keeps double progression', () => {
  it('lateral_raises at the exact prescription: reps to the range maximum, then +step at the Epley restart', () => {
    const id = 'lateral_raises';
    const isolation = getRepRange('isolation', GOALS);
    const items: PerformanceHistoryItem[] = [];
    const seen: Array<[number, number]> = [];
    let weight = 10;
    for (let n = 0; n < isolation[1] - isolation[0] + 3; n++) {
      const p = suggestPrescription({ exercise: ex(id), goalWeights: GOALS, priority: 'isolation', plannedReps: isolation[0], plannedSetCount: 3, repRange: isolation, userState: state(id, items) });
      if (n > 0) weight = p.weight;
      seen.push([p.reps, weight]);
      items.unshift(item(id, n, { sets: 3, reps: p.reps, weight, repRange: isolation }, Array.from({ length: 3 }, (): Logged => [weight, p.reps, 8])));
    }
    const step = getWeightStep(ex(id));
    const top = seen.findIndex(([reps]) => reps === isolation[1]);
    expect(seen.slice(0, top + 1).map(([reps]) => reps)).toEqual(Array.from({ length: isolation[1] - isolation[0] + 1 }, (_, i) => isolation[0] + i));
    expect(seen.slice(0, top + 1).every(([, kg]) => kg === 10)).toBe(true);
    expect(seen[top + 1][1]).toBe(10 + step);
    expect(seen[top + 1][0]).toBeLessThan(isolation[1]);
    row('lateral_raises (exact)', 'unchanged double progression', seen.map(([reps, kg]) => `${reps}@${kg}`).join(' → '));
  });
});

describe('N-0076 B4 equipment steps', () => {
  afterEach(() => { configureEquipmentSteps(null); });
  it('defaults equal the existing increments', () => {
    configureEquipmentSteps(null);
    expect(getExerciseIncrementKg(ex('lateral_raises'))).toBe(1);
    expect(getExerciseIncrementKg(ex(BENCH))).toBe(2.5);
    expect(getExerciseIncrementKg(ex('squat'))).toBe(5);
    expect(getExerciseIncrementKg(ex('cable_crunch'))).toBe(2.5);
  });
  it('the user steps govern dumbbell and barbell rounding; cable stacks keep their step', () => {
    configureEquipmentSteps({ dumbbellIncrementKg: 2, plateStepKg: 1 });
    expect(getExerciseIncrementKg(ex('lateral_raises'))).toBe(2);
    expect(getExerciseIncrementKg(ex(BENCH))).toBe(1);
    expect(getExerciseIncrementKg(ex('squat'))).toBe(2);
    expect(getExerciseIncrementKg(ex('cable_crunch'))).toBe(2.5);
  });
  it('values outside the offered options fall back to the defaults', () => {
    expect(configureEquipmentSteps({ dumbbellIncrementKg: 7, plateStepKg: Number.NaN })).toEqual({ dumbbellIncrementKg: 1, plateStepKg: 2.5 });
    expect(DUMBBELL_INCREMENT_OPTIONS_KG).toContain(DEFAULT_DUMBBELL_INCREMENT_KG);
    expect(PLATE_STEP_OPTIONS_KG).toContain(DEFAULT_PLATE_STEP_KG);
  });
  it('a finer plate step changes the next capacity load only through rounding', () => {
    configureEquipmentSteps({ plateStepKg: 1 });
    const strength = range('strength');
    const logged = [item(BENCH, 0, { sets: 4, reps: 5, weight: 97, repRange: strength }, [[100, 5], [105, 5], [110, 5, 8], [110, 5, 10]])];
    const result = next(BENCH, logged, { repRange: strength, reps: 5, sets: 4 });
    expect(result.weight).toBe(epleyRpe8WorkingWeight(110 * (1 + 5 / 30), 5, 1));
  });
});

describe('N-0076 report', () => {
  it('prints expected vs actual for the evidence record', () => {
    for (const line of report) console.log(`[N-0076] ${line}`);
    expect(report.length).toBeGreaterThan(0);
  });
});
