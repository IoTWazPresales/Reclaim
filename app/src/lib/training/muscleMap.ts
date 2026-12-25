/** This week's sets per body region: done against planned. Counting follows muscleTaxonomy: once per region of an exercise's primary muscles. */
import type { ExerciseLookup, LoggedLift } from './trainingRecords';
import type { SessionPlan } from './types';

export const BODY_REGIONS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'core', 'glutes', 'quads', 'hamstrings', 'calves'] as const;
export type BodyRegion = (typeof BODY_REGIONS)[number];
export const REGION_LABELS: Record<BodyRegion, string> = {
  chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', core: 'Core', glutes: 'Glutes', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves',
};

const REGION_OF: Record<string, BodyRegion> = {
  pectorals: 'chest', upper_pectorals: 'chest', lower_pectorals: 'chest', serratus_anterior: 'chest',
  lats: 'back', rhomboids: 'back', middle_traps: 'back', traps: 'back', upper_traps: 'back', upper_back: 'back', erector_spinae: 'back',
  anterior_deltoids: 'shoulders', lateral_deltoids: 'shoulders', rear_deltoids: 'shoulders', shoulders: 'shoulders',
  biceps: 'biceps', brachialis: 'biceps', forearms: 'biceps', triceps: 'triceps',
  core: 'core', rectus_abdominis: 'core', obliques: 'core', transverse_abdominis: 'core',
  glutes: 'glutes', hip_abductors: 'glutes', quadriceps: 'quads', quads: 'quads', hip_adductors: 'quads', adductors: 'quads', hamstrings: 'hamstrings', calves: 'calves',
};

export type RegionSets = { region: BodyRegion; done: number; planned: number };

export function weeklyMuscleMap(input: { plans: SessionPlan[]; lifts: LoggedLift[]; weekStartMs: number; weekEndMs: number; getExercise: ExerciseLookup }): RegionSets[] {
  const totals = new Map<BodyRegion, { done: number; planned: number }>(BODY_REGIONS.map((region) => [region, { done: 0, planned: 0 }]));
  const add = (exerciseId: string, sets: number, field: 'done' | 'planned') => {
    const regions = new Set((input.getExercise(exerciseId)?.musclesPrimary ?? []).flatMap((muscle) => (REGION_OF[muscle] ? [REGION_OF[muscle]] : [])));
    for (const region of regions) totals.get(region)![field] += sets;
  };
  for (const plan of input.plans) for (const item of plan.exercises) add(item.exerciseId, item.plannedSets.length, 'planned');
  for (const lift of input.lifts) {
    const at = Date.parse(lift.startedAt);
    if (at >= input.weekStartMs && at <= input.weekEndMs) add(lift.exerciseId, lift.sets.length, 'done');
  }
  return BODY_REGIONS.map((region) => ({ region, ...totals.get(region)! }));
}

/** 0 untouched, 1 everything planned is done. Work outside the plan counts as done. */
export function regionProgress({ done, planned }: Pick<RegionSets, 'done' | 'planned'>): number {
  if (done <= 0) return 0;
  return planned > 0 ? Math.min(1, done / planned) : 1;
}

/** Planned regions with work left, the furthest behind first. */
export function regionsBehind(map: RegionSets[]): RegionSets[] {
  return map.filter((entry) => entry.planned > entry.done).sort((a, b) => regionProgress(a) - regionProgress(b) || b.planned - a.planned);
}
