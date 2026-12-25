/** Weekly policy v6 (ROUTINE_AUDIT.md, weekly policy v6 2026-12-25). New builds, every goal and day count. */
import { describe, expect, it } from 'vitest';
import type { TrainingProfileRow } from '../../api';
import { FULL_GYM_IDS } from '../equipmentOptions';
import { buildFourWeekPlan } from '../programPlanner';
import { programmeWeekProposal } from '../programmeWeekProposal';
import { v6IsolationRange, V5_BALANCED_WEEKLY_OBJECTIVES, V6_BALANCED_WEEKLY_OBJECTIVES, weeklyObjectivesFor } from '../weeklyProgrammePolicy';
import { V5_WEEKLY_POLICY_VERSION, WEEKLY_POLICY_VERSION } from '../weeklyProgrammeTypes';
import { OPERATOR_EQUIPMENT, operatorPlan, operatorSnapshot, operatorWeekdays } from './fixtures/operatorProfile';

const GOALS = {
  mixed: { build_muscle: 0.5, build_strength: 0.5, lose_fat: 0, get_fitter: 0 },
  muscle: { build_muscle: 1, build_strength: 0, lose_fat: 0, get_fitter: 0 },
  strength: { build_muscle: 0, build_strength: 1, lose_fat: 0, get_fitter: 0 },
  fatLoss: { build_muscle: 0.3, build_strength: 0.1, lose_fat: 0.5, get_fitter: 0.1 },
  fitness: { build_muscle: 0.1, build_strength: 0.1, lose_fat: 0.2, get_fitter: 0.6 },
};
const EQUIPMENT = { fullGym: FULL_GYM_IDS, operator: OPERATOR_EQUIPMENT };

function build(days: number, goals: Record<string, number>, equipment: string[], experienceLevel: 'beginner' | 'intermediate' | 'advanced' = 'intermediate') {
  const profile = { ...operatorSnapshot({ equipment }), goals, experienceLevel };
  const row = { ...profile, constraints: { ...profile.constraints, trainingMode: 'strength', experienceLevel } } as unknown as TrainingProfileRow;
  const plan = buildFourWeekPlan(row, operatorWeekdays(days), new Date('2026-12-28T00:00:00Z'));
  return { plan, proposals: programmeWeekProposal(plan, 1, plan.programme!.input), slots: Object.values(plan.weeks[0].days).flatMap((day) => day.allocation!.slots) };
}

describe('v6 identity', () => {
  it('new builds use v6; two, three and six days keep the v5 tables', () => {
    expect(operatorPlan(5).programme!.policyVersion).toBe('weekly-20261225-v6');
    for (const days of [2, 3, 6]) expect(weeklyObjectivesFor(`balanced-v1:${days}`, WEEKLY_POLICY_VERSION)).toBe(V5_BALANCED_WEEKLY_OBJECTIVES[days]);
    for (const days of [4, 5]) expect(weeklyObjectivesFor(`balanced-v1:${days}`, WEEKLY_POLICY_VERSION)).toBe(V6_BALANCED_WEEKLY_OBJECTIVES[days]);
    expect(weeklyObjectivesFor('balanced-v1:5', V5_WEEKLY_POLICY_VERSION)).toBe(V5_BALANCED_WEEKLY_OBJECTIVES[5]);
  });
});

describe('every goal, day count, level and equipment set', () => {
  for (const [goal, goals] of Object.entries(GOALS)) for (const days of [2, 3, 4, 5, 6]) for (const [gym, equipment] of Object.entries(EQUIPMENT)) {
    it(`${goal}, ${days} days, ${gym}: feasible, valid and trains the whole body`, () => {
      for (const level of ['beginner', 'intermediate', 'advanced'] as const) {
        const { proposals } = build(days, goals, equipment, level);
        expect(proposals.size).toBe(days);
        const muscles: Record<string, number> = {};
        for (const session of proposals.values()) {
          expect(session.programmeValidation?.status ?? 'feasible').toBe('feasible');
          expect(session.weeklyValidation?.issues.filter((issue) => issue.severity === 'error') ?? []).toEqual([]);
          expect(session.exercises.length).toBeGreaterThan(0);
          for (const item of session.exercises) {
            muscles[item.exercise.musclesPrimary[0]] = (muscles[item.exercise.musclesPrimary[0]] ?? 0) + item.plannedSets.length;
            expect(item.plannedSets.length).toBeLessThanOrEqual(5);
            const range = item.decisionTrace.prescriptionContext?.repRange;
            if (range) {
              expect(item.plannedSets[0].targetReps).toBeGreaterThanOrEqual(range[0]);
              expect(item.plannedSets[0].targetReps).toBeLessThanOrEqual(range[1]);
            }
          }
        }
        if (goal === 'mixed' || goal === 'muscle' || goal === 'strength') {
          for (const muscle of ['quadriceps', 'hamstrings', 'lats']) expect(muscles[muscle] ?? 0, muscle).toBeGreaterThanOrEqual(6);
        }
      }
    });
  }
});

describe('V6-1 isolation ranges', () => {
  it('follow the goal: heavier for muscle and strength, higher for fat loss and fitness', () => {
    expect(v6IsolationRange('curl', GOALS.mixed)).toEqual([8, 12]);
    expect(v6IsolationRange('lateral', GOALS.mixed)).toEqual([9, 14]);
    expect(v6IsolationRange('lateral', GOALS.muscle)).toEqual([10, 15]);
    expect(v6IsolationRange('lateral', GOALS.strength)).toEqual([8, 12]);
    expect(v6IsolationRange('curl', GOALS.fitness)[1]).toBeGreaterThan(12);
    expect(v6IsolationRange('curl', { build_muscle: 0, build_strength: 0, lose_fat: 0, get_fitter: 0 })).toEqual([8, 12]);
  });
});

describe('V6-2 row, V6-3 incline press, V6-4 tables', () => {
  it('the heavy row is a 6-12 exposure for mixed goals', () => {
    const row = build(5, GOALS.mixed, FULL_GYM_IDS).slots.find((slot) => slot.requirementId === 'row-heavy')!;
    expect([row.exposure, row.reps, row.repRange]).toEqual(['hypertrophy', 8, [6, 12]]);
  });
  it('one incline press on four and five days with an incline bench; a fly without one', () => {
    for (const days of [4, 5]) {
      const full = build(days, GOALS.mixed, FULL_GYM_IDS).slots;
      expect(full.filter((slot) => slot.exerciseId === 'incline_bench_press')).toHaveLength(1);
      expect(full.filter((slot) => slot.requirementId === 'fly')).toHaveLength(1);
      const none = build(days, GOALS.mixed, OPERATOR_EQUIPMENT).slots;
      expect(none.some((slot) => slot.exerciseId === 'incline_bench_press')).toBe(false);
      expect(none.filter((slot) => slot.requirementId === 'fly')).toHaveLength(2);
    }
  });
  it('five-day Wednesday has six exercises and core moves to two other days', () => {
    const { plan } = build(5, GOALS.mixed, FULL_GYM_IDS);
    const days = plan.weeks[0].days;
    expect(days[3].allocation!.slots).toHaveLength(6);
    expect(Object.entries(days).filter(([, day]) => day.allocation!.slots.some((slot) => slot.owner === 'core')).map(([key]) => key)).toEqual(['1', '4']);
  });
});
