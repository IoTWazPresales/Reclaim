import { describe, expect, it } from 'vitest';
import { getExerciseById } from '../engine';
import { bestsBySession, countBestsSince, describeBest, liftTrends, personalBests, type LoggedLift } from '../trainingRecords';

const lift = (sessionId: string, exerciseId: string, day: number, sets: Array<[number, number]>): LoggedLift => ({
  sessionId, exerciseId, startedAt: `2026-12-${String(day).padStart(2, '0')}T16:00:00Z`,
  sets: sets.map(([weight, reps], index) => ({ setIndex: index + 1, weight, reps, completedAt: `2026-12-${String(day).padStart(2, '0')}T16:0${index}:00Z` })),
});
const BENCH = 'barbell_bench_press';

describe('personal bests', () => {
  it('105 x 8 after 110 x 5 is a best; repeating it is not', () => {
    const bests = personalBests([lift('a', BENCH, 1, [[105, 5], [110, 5]]), lift('b', BENCH, 10, [[90, 8], [105, 8]]), lift('c', BENCH, 12, [[105, 8]])], getExerciseById);
    expect(bests).toHaveLength(1);
    expect(bests[0]).toMatchObject({ sessionId: 'b', kind: 'reps', weight: 105, reps: 8 });
    expect(describeBest(bests[0])).toBe('105 kg × 8, up from 5 reps');
  });
  it('a heavier weight counts once per workout; the first workout only sets the mark', () => {
    const bests = personalBests([lift('b', BENCH, 5, [[112.5, 5], [115, 3]]), lift('a', BENCH, 1, [[110, 5]])], getExerciseById);
    expect(bests.map((best) => [best.sessionId, best.kind, best.weight])).toEqual([['b', 'weight', 115]]);
    expect(bestsBySession(bests).get('b')).toHaveLength(1);
  });
  it('bodyweight work counts reps; long light sets do not fake strength', () => {
    expect(personalBests([lift('a', 'pull_ups', 1, [[0, 8]]), lift('b', 'pull_ups', 3, [[0, 10]])], getExerciseById)[0]).toMatchObject({ kind: 'bodyweight_reps', reps: 10 });
    expect(personalBests([lift('a', BENCH, 1, [[100, 5]]), lift('b', BENCH, 3, [[60, 30]])], getExerciseById)).toEqual([]);
  });
  it('counts bests since a date', () => {
    const lifts = [lift('a', BENCH, 1, [[100, 5]]), lift('b', BENCH, 10, [[110, 5]])];
    expect([countBestsSince(lifts, Date.parse('2026-12-08')), countBestsSince(lifts, Date.parse('2026-12-11')), countBestsSince(undefined, 0)]).toEqual([1, 0, 0]);
  });
});

describe('strength trends', () => {
  it('uses the best set of each workout and compares like with like', () => {
    const [trend] = liftTrends([1, 3, 8, 10, 15, 17].map((day, index) => lift(`s${day}`, BENCH, day, [index % 2 ? [90, 8] : [100 + index * 2.5, 5]])), getExerciseById);
    expect(trend.points).toHaveLength(6);
    expect(trend.best.weight).toBe(110);
    expect(trend.change).toBe(5.8);
  });
  it('leaves a try-out far below real work out of the line', () => {
    const [trend] = liftTrends([lift('try', BENCH, 1, [[12.5, 5]]), lift('a', BENCH, 3, [[100, 5]]), lift('b', BENCH, 8, [[105, 5]])], getExerciseById);
    expect(trend.points.map((point) => point.sessionId)).toEqual(['a', 'b']);
  });
});
