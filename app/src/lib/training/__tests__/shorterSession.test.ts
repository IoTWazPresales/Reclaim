import { describe, expect, it } from 'vitest';
import { shorterSession } from '../shorterSession';
import { estimateSessionMinutes } from '../sessionDurationEstimate';
import type { PlannedExercise, SessionPlan } from '../types';

const item = (exerciseId: string, priority: PlannedExercise['priority'], orderIndex: number, sets = 3) => ({
  exerciseId, exercise: { id: exerciseId, name: exerciseId, musclesPrimary: [], intents: [], equipment: [] }, orderIndex, priority, intents: [],
  plannedSets: Array.from({ length: sets }, (_, index) => ({ setIndex: index + 1, targetReps: 8, suggestedWeight: 60, restSeconds: 120 })),
}) as unknown as PlannedExercise;

const planOf = (exercises: PlannedExercise[], template = 'push') => ({
  id: 'p', template, goals: {}, constraints: { timeBudgetMinutes: 60 }, exercises, estimatedDurationMinutes: estimateSessionMinutes(exercises), createdAt: '',
}) as unknown as SessionPlan;

describe('shorterSession', () => {
  const full = planOf([item('bench', 'primary', 0), item('fly', 'isolation', 1), item('press', 'primary', 2), item('row', 'accessory', 3), item('curl', 'isolation', 4)]);

  it('keeps the most important lifts, in session order, two sets each at the planned weight', () => {
    const short = shorterSession(full)!;
    expect(short.exercises.map((entry) => [entry.exerciseId, entry.orderIndex])).toEqual([['bench', 0], ['press', 1], ['row', 2]]);
    for (const entry of short.exercises) expect(entry.plannedSets).toEqual(full.exercises.find((other) => other.exerciseId === entry.exerciseId)!.plannedSets.slice(0, 2));
    expect(short.estimatedDurationMinutes).toBeLessThan(full.estimatedDurationMinutes);
    expect(short.shortSession).toBe(true);
  });

  it('leaves the full session untouched', () => {
    shorterSession(full);
    expect(full.exercises).toHaveLength(5);
    expect(full.exercises.every((entry) => entry.plannedSets.length === 3)).toBe(true);
    expect(full.shortSession).toBeUndefined();
  });

  it('offers nothing for a run or a session that is already this small', () => {
    expect(shorterSession(planOf([item('run', 'primary', 0)], 'run'))).toBeNull();
    expect(shorterSession(planOf([item('bench', 'primary', 0, 2)]))).toBeNull();
    expect(shorterSession(planOf([]))).toBeNull();
  });
});
