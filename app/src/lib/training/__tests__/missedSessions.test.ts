import { describe, expect, it } from 'vitest';
import { FULL_GYM_IDS } from '../equipmentOptions';
import { addDaysYMD, HARD_SETS_PER_MUSCLE, MAX_SETS_PER_MUSCLE, MAX_SETS_WITH_ADDED_WORK, suggestCatchUp, withCatchUpWork, type CatchUpDay } from '../missedSessions';
import { materializePlannedSessionItems } from '../buildProgramDaySession';
import { programmeWeekProposal } from '../programmeWeekProposal';
import { operatorPlan } from './fixtures/operatorProfile';
import { buildFourWeekPlan } from '../programPlanner';
import type { TrainingProfileRow } from '../../api';

const MONDAY = '2026-12-28';
/** Two weeks of days, so Sunday can be checked against the next Monday. */
function days(weekdays: number[], done: number[] = []): CatchUpDay[] {
  const base = operatorPlan(2, { equipment: FULL_GYM_IDS });
  const input = base.programme!.input;
  const plan = buildFourWeekPlan({ ...input, constraints: { ...input.constraints, trainingMode: 'strength', experienceLevel: 'advanced' } } as unknown as TrainingProfileRow, weekdays, new Date(`${MONDAY}T00:00:00Z`));
  const week = programmeWeekProposal(plan, 1, input);
  return [0, 7].flatMap((offset) => weekdays.map((weekday) => ({
    id: `${offset ? 'next' : 'this'}-${weekday}`, date: addDaysYMD(MONDAY, offset + weekday - 1), label: plan.weeks[0].days[weekday].label,
    done: !offset && done.includes(weekday), plan: week.get(weekday)!,
  })));
}
const suggest = (list: CatchUpDay[], todayWeekday: number, resolvedDayIds: string[] = []) =>
  suggestCatchUp({ days: list, today: addDaysYMD(MONDAY, todayWeekday - 1), weekStart: MONDAY, weekEnd: addDaysYMD(MONDAY, 6), resolvedDayIds });

describe('missed-session suggestions', () => {
  it('five days, Tuesday legs missed: moves to Sunday, not next to Friday legs', () => {
    const result = suggest(days([1, 2, 3, 4, 5], [1]), 3)!;
    expect(result.missed.id).toBe('this-2');
    expect(result.reschedule).toEqual({ kind: 'move', moves: [{ dayId: 'this-2', label: 'Lower (Squat)', from: '2026-12-29', to: '2027-01-03' }] });
  });
  it('five days, Friday legs missed: Saturday', () => {
    expect(suggest(days([1, 2, 3, 4, 5], [1, 2, 3, 4]), 6)!.reschedule!.moves[0].to).toBe('2027-01-02');
  });
  it('nothing missed, already answered, or last week: no suggestion', () => {
    expect(suggest(days([1, 2, 3, 4, 5], [1, 2]), 3)).toBeNull();
    expect(suggest(days([1, 2, 3, 4, 5], [1]), 3, ['this-2'])).toBeNull();
    expect(suggest(days([1, 2, 3, 4, 5]), 1)).toBeNull();
  });
  it('today is never missed, and a second missed session follows the first', () => {
    const list = days([1, 2, 3, 4, 5]);
    expect(suggest(list, 3)!.missed.id).toBe('this-1');
    expect(suggest(list, 3, ['this-1'])!.missed.id).toBe('this-2');
  });

  for (const weekdays of [[1, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], [2, 4, 6], [6, 7]]) it(`every missed/today pair for weekdays ${weekdays} respects recovery, dates and limits`, () => {
    for (const missedDay of weekdays) for (let today = missedDay + 1; today <= 7; today++) {
      const list = days(weekdays, weekdays.filter((weekday) => weekday < today && weekday !== missedDay));
      const before = JSON.stringify(list);
      const result = suggest(list, today);
      expect(JSON.stringify(list)).toBe(before);
      if (!result) continue;
      const todayDate = addDaysYMD(MONDAY, today - 1);
      if (result.reschedule) {
        const dates = new Map(list.map((day) => [day.id, day.date]));
        for (const move of result.reschedule.moves) {
          // One session per date holds after every single write, as the database requires.
          expect([...dates.values()]).not.toContain(move.to);
          dates.set(move.dayId, move.to);
          expect(move.to >= todayDate && move.to <= addDaysYMD(MONDAY, 6)).toBe(true);
          expect(list.find((day) => day.id === move.dayId)!.done).toBe(false);
        }
      }
      for (const lift of result.spread ?? []) {
        const target = list.find((day) => day.id === lift.dayId)!;
        expect(target.done).toBe(false);
        expect(target.date >= todayDate).toBe(true);
        const missed = list.find((day) => day.id === result.missed.id)!;
        const work = result.spread!.filter((entry) => entry.dayId === lift.dayId)
          .map((entry) => ({ item: missed.plan!.exercises.find((item) => item.exerciseId === entry.exerciseId)!, sets: entry.sets, fromLabel: missed.label }));
        const plan = withCatchUpWork(target.plan!, work);
        const total = plan.exercises.reduce((sum, item) => sum + item.plannedSets.length, 0);
        expect(total).toBeLessThanOrEqual(MAX_SETS_WITH_ADDED_WORK);
        const lead = plan.exercises.find((item) => item.exerciseId === lift.exerciseId)!.exercise.musclesPrimary[0];
        expect(plan.exercises.filter((item) => item.exercise.musclesPrimary[0] === lead).reduce((sum, item) => sum + item.plannedSets.length, 0)).toBeLessThanOrEqual(MAX_SETS_PER_MUSCLE);
      }
    }
  });

  it('a six-day week with no recovery gap offers the main lifts instead', () => {
    // Wednesday legs, seen on Friday: Sunday, the only free day, follows Saturday legs.
    const result = suggest(days([1, 2, 3, 4, 5, 6], [1, 2, 4]), 5)!;
    expect(result.reschedule).toBeNull();
    expect(result.spread!.length).toBeGreaterThan(0);
    expect(HARD_SETS_PER_MUSCLE).toBe(4);
  });

  it('accepted lifts follow the main lifts, are unique, keep the source plan and can be started', () => {
    const list = days([1, 3, 5]);
    const result = suggest(list, 2)!;
    const [lift] = result.spread!;
    const target = list.find((day) => day.id === lift.dayId)!.plan!;
    const item = list[0].plan!.exercises.find((entry) => entry.exerciseId === lift.exerciseId)!;
    const copy = JSON.stringify(target);
    const plan = withCatchUpWork(target, [{ item, sets: lift.sets, fromLabel: 'Full Body' }]);
    expect(JSON.stringify(target)).toBe(copy);
    expect(plan.exercises.map((entry) => entry.orderIndex)).toEqual(plan.exercises.map((_, index) => index));
    const index = plan.exercises.findIndex((entry) => entry.exerciseId === lift.exerciseId);
    expect(plan.exercises[index - 1].priority).toBe('primary');
    expect(plan.exercises[index].plannedSets).toHaveLength(lift.sets);
    expect(plan.estimatedDurationMinutes).toBeGreaterThan(target.estimatedDurationMinutes);
    expect(withCatchUpWork(plan, [{ item, sets: lift.sets, fromLabel: 'Full Body' }])).toBe(plan);
    expect(materializePlannedSessionItems('s', plan)).toHaveLength(target.exercises.length + 1);
  });
});
