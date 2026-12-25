import { describe, expect, it } from 'vitest';
import { BODY_REGIONS, regionProgress, regionsBehind, weeklyMuscleMap } from '../muscleMap';
import { BACK_MUSCLES, FRONT_MUSCLES } from '../bodyShapes';
import { getExerciseById, listExercises } from '../engine';
import type { SessionPlan } from '../types';

const monday = Date.parse('2026-12-21T00:00:00');
const sunday = Date.parse('2026-12-27T23:59:59');
const lift = (exerciseId: string, startedAt: string, sets: number) => ({ sessionId: startedAt, exerciseId, startedAt, sets: Array.from({ length: sets }, () => ({ weight: 50, reps: 8 })) }) as never;
const plan = (exerciseId: string, sets: number) => ({ exercises: [{ exerciseId, plannedSets: Array.from({ length: sets }, () => ({})) }] }) as unknown as SessionPlan;
const read = (map: ReturnType<typeof weeklyMuscleMap>, region: string) => map.find((entry) => entry.region === region)!;

describe('weekly muscle map', () => {
  it('counts done sets of this week only, against what is planned', () => {
    const map = weeklyMuscleMap({
      plans: [plan('barbell_bench_press', 4)], weekStartMs: monday, weekEndMs: sunday, getExercise: getExerciseById,
      lifts: [lift('barbell_bench_press', '2026-12-22T17:00:00', 2), lift('barbell_bench_press', '2026-12-18T17:00:00', 3)],
    });
    expect(read(map, 'chest')).toEqual({ region: 'chest', done: 2, planned: 4 });
    expect(regionProgress(read(map, 'chest'))).toBe(0.5);
    expect(regionsBehind(map)[0].region).toBe('chest');
  });

  // Runs, bikes and whole-body conditioning have no single region to colour.
  const conditioning = (muscles: string[]) => muscles.some((muscle) => muscle === 'cardiovascular' || muscle === 'full_body');

  it('puts every strength exercise in the catalogue on the body', () => {
    const missing = listExercises().filter((exercise) => {
      const map = weeklyMuscleMap({ plans: [plan(exercise.id, 1)], lifts: [], weekStartMs: monday, weekEndMs: sunday, getExercise: getExerciseById });
      return exercise.musclesPrimary.length > 0 && !conditioning(exercise.musclesPrimary) && map.every((entry) => entry.planned === 0);
    });
    expect(missing.map((exercise) => `${exercise.id}: ${exercise.musclesPrimary.join()}`)).toEqual([]);
  });

  it('draws every region', () => {
    const drawn = new Set([...FRONT_MUSCLES, ...BACK_MUSCLES].map((shape) => shape.region));
    expect(BODY_REGIONS.filter((region) => !drawn.has(region))).toEqual([]);
  });

  it('counts work outside the plan as done', () => {
    expect(regionProgress({ done: 3, planned: 0 })).toBe(1);
    expect(regionProgress({ done: 9, planned: 6 })).toBe(1);
  });
});
