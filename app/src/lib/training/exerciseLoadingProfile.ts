/**
 * Exercise loading & prescription metadata (Phase 1 quality hotfix).
 *
 * Centralizes semantics that the legacy catalog could not express cleanly:
 * which intent row drives default kg, prescription type (reps vs carry distance),
 * load display meaning, and sensible weight increments.
 *
 * Prefer extending BY_ID for exceptional exercises; infer defaults from equipment + intents.
 */
import type { Exercise, MovementIntent } from './types';

/** Which movement-intent default row in suggestLoading() applies to this exercise */
export type LoadingIntentKey = MovementIntent | 'thruster_blend';

export type PrescriptionType =
  | 'reps'
  | 'carry_distance'
  | 'time_hold'
  | 'complex_reps';

export type LoadDisplayMode =
  | 'total_bar'
  | 'per_dumbbell'
  | 'per_hand'
  | 'per_leg'
  | 'cable_stack'
  | 'bodyweight'
  | 'added_bodyweight'
  | 'assisted_bodyweight'
  | 'machine_total'
  | 'unspecified';

export type CompoundClassification = 'infer' | 'isolation' | 'compound';

export type DefaultSelectionTier = 'normal' | 'avoid_default_progression';

export interface ExerciseLoadingProfile {
  loadingIntentKey: LoadingIntentKey;
  prescriptionType: PrescriptionType;
  loadDisplayMode: LoadDisplayMode;
  fixedIncrementKg?: number;
  defaultSelectionTier: DefaultSelectionTier;
  compoundClassification: CompoundClassification;
}

/** Mirrors engine getEquipmentClass — duplicated here to avoid import cycles with engine/index. */
function equipmentClass(eq: string): 'machine' | 'free_weight' | 'bodyweight' | 'other' {
  const e = eq.toLowerCase();
  if (e.includes('machine') || e.includes('cable')) return 'machine';
  const freeWeight = ['barbell', 'dumbbells', 'dumbbell', 'ez_bar', 'kettlebells', 'kettlebell', 'trap_bar', 'landmine'];
  if (freeWeight.some((x) => e.includes(x))) return 'free_weight';
  const bw = ['pull_up_bar', 'rings', 'floor', 'parallel_bars', 'dip_station'];
  if (bw.some((x) => e.includes(x))) return 'bodyweight';
  return 'other';
}

function isBodyweightExercise(exercise: Exercise): boolean {
  const allEquipment = [...(exercise.equipmentAll || []), ...(exercise.equipmentAny || []), ...exercise.equipment];
  if (allEquipment.length === 0) return true;
  return allEquipment.every((eq) => {
    const cls = equipmentClass(eq);
    return cls === 'bodyweight' || cls === 'other';
  });
}

function equipmentHas(exercise: Exercise, predicate: (s: string) => boolean): boolean {
  const all = [...(exercise.equipment ?? []), ...(exercise.equipmentAll ?? []), ...(exercise.equipmentAny ?? [])];
  return all.some((e) => predicate(e.toLowerCase()));
}

function isDumbbellLike(exercise: Exercise): boolean {
  return equipmentHas(exercise, (e) => e.includes('dumbbell'));
}

function isBarbellLike(exercise: Exercise): boolean {
  return equipmentHas(exercise, (e) => e === 'barbell' || e.includes('barbell'));
}

function isCableOrMachine(exercise: Exercise): boolean {
  return equipmentHas(exercise, (e) => e.includes('cable') || e.includes('machine'));
}

/**
 * Per-exercise overrides. Document any entry that is not obvious from the catalog alone.
 */
const BY_ID: Partial<Record<string, Partial<ExerciseLoadingProfile>>> = {
  /** Finisher / technique — scored down so it is not the default curl. */
  '21s': {
    loadingIntentKey: 'elbow_flexion',
    prescriptionType: 'complex_reps',
    loadDisplayMode: 'total_bar',
    defaultSelectionTier: 'avoid_default_progression',
    compoundClassification: 'isolation',
  },
  thruster: {
    loadingIntentKey: 'thruster_blend',
    prescriptionType: 'reps',
    loadDisplayMode: 'total_bar',
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  calf_raises: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'per_dumbbell',
  },
  seated_calf_raise: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'machine_total',
  },
  dumbbell_flyes: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'per_dumbbell',
  },
  cable_chest_flyes: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'cable_stack',
  },
  face_pulls: {
    loadingIntentKey: 'shoulder_isolation',
    compoundClassification: 'isolation',
    loadDisplayMode: 'cable_stack',
  },
  rear_delt_flyes: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'per_dumbbell',
  },
  leg_extensions: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'machine_total',
  },
  leg_curls: {
    compoundClassification: 'isolation',
    loadDisplayMode: 'machine_total',
  },
  farmer_walk: {
    loadingIntentKey: 'carry',
    prescriptionType: 'carry_distance',
    loadDisplayMode: 'per_hand',
    fixedIncrementKg: 1,
    defaultSelectionTier: 'normal',
    compoundClassification: 'isolation',
  },
  suitcase_carry: {
    loadingIntentKey: 'carry',
    prescriptionType: 'carry_distance',
    loadDisplayMode: 'per_hand',
    fixedIncrementKg: 1,
    defaultSelectionTier: 'normal',
    compoundClassification: 'isolation',
  },
  waiters_walk: {
    loadingIntentKey: 'carry',
    prescriptionType: 'carry_distance',
    loadDisplayMode: 'per_hand',
    fixedIncrementKg: 1,
    defaultSelectionTier: 'normal',
    compoundClassification: 'isolation',
  },
  pull_ups: {
    loadingIntentKey: 'vertical_pull',
    prescriptionType: 'reps',
    loadDisplayMode: 'added_bodyweight',
    fixedIncrementKg: 2.5,
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  chin_ups: {
    loadingIntentKey: 'vertical_pull',
    prescriptionType: 'reps',
    loadDisplayMode: 'added_bodyweight',
    fixedIncrementKg: 2.5,
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  /** N-0074 (A3): 0 kg is bodyweight; any logged kilograms are added on top of it. */
  tricep_dips: {
    loadDisplayMode: 'added_bodyweight',
    fixedIncrementKg: 2.5,
  },
  weighted_pull_ups: {
    loadDisplayMode: 'added_bodyweight',
    fixedIncrementKg: 2.5,
  },
  weighted_dips: {
    loadDisplayMode: 'added_bodyweight',
    fixedIncrementKg: 2.5,
  },
  push_ups: {
    loadingIntentKey: 'horizontal_press',
    prescriptionType: 'reps',
    loadDisplayMode: 'bodyweight',
    fixedIncrementKg: 2.5,
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  diamond_push_ups: {
    loadingIntentKey: 'elbow_extension',
    prescriptionType: 'reps',
    loadDisplayMode: 'bodyweight',
    fixedIncrementKg: 2.5,
    defaultSelectionTier: 'normal',
    compoundClassification: 'isolation',
  },
  assisted_pull_ups: {
    loadingIntentKey: 'vertical_pull',
    prescriptionType: 'reps',
    loadDisplayMode: 'assisted_bodyweight',
    fixedIncrementKg: 2.5,
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  dips_assisted: {
    loadingIntentKey: 'elbow_extension',
    prescriptionType: 'reps',
    loadDisplayMode: 'assisted_bodyweight',
    fixedIncrementKg: 2.5,
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  plank: {
    loadingIntentKey: 'trunk_stability',
    prescriptionType: 'time_hold',
    loadDisplayMode: 'bodyweight',
    defaultSelectionTier: 'normal',
    compoundClassification: 'isolation',
  },
  /** Landmine-style / bar-loaded row — not a cable stack movement */
  t_bar_row: {
    loadingIntentKey: 'horizontal_pull',
    prescriptionType: 'reps',
    loadDisplayMode: 'total_bar',
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
  chest_supported_t_bar_row: {
    loadingIntentKey: 'horizontal_pull',
    prescriptionType: 'reps',
    loadDisplayMode: 'total_bar',
    defaultSelectionTier: 'normal',
    compoundClassification: 'compound',
  },
};

function inferLoadDisplay(exercise: Exercise): LoadDisplayMode {
  if (BY_ID[exercise.id]?.loadDisplayMode) {
    return BY_ID[exercise.id]!.loadDisplayMode!;
  }
  if (isBodyweightExercise(exercise)) {
    return 'bodyweight';
  }
  if (exercise.id.includes('assisted') || exercise.name.toLowerCase().includes('assisted')) {
    return 'assisted_bodyweight';
  }
  if (isDumbbellLike(exercise)) {
    return 'per_dumbbell';
  }
  if (isCableOrMachine(exercise)) {
    return 'cable_stack';
  }
  if (isBarbellLike(exercise)) {
    return 'total_bar';
  }
  if (
    exercise.unilateral &&
    (exercise.intents.includes('knee_dominant') || exercise.intents.includes('hip_hinge'))
  ) {
    return 'per_leg';
  }
  return 'unspecified';
}

function inferLoadingIntentKey(exercise: Exercise): LoadingIntentKey {
  const o = BY_ID[exercise.id]?.loadingIntentKey;
  if (o) return o;

  const rank = (i: MovementIntent): number => {
    const compound: MovementIntent[] = [
      'horizontal_press',
      'vertical_press',
      'horizontal_pull',
      'vertical_pull',
      'knee_dominant',
      'hip_hinge',
    ];
    if (compound.includes(i)) return 0;
    if (i === 'shoulder_isolation') return 1;
    return 2;
  };

  const sorted = [...exercise.intents].sort((a, b) => rank(a) - rank(b));
  const first = sorted[0];
  return (first ?? exercise.intents[0]) as LoadingIntentKey;
}

function inferPrescription(exercise: Exercise): PrescriptionType {
  if (BY_ID[exercise.id]?.prescriptionType) {
    return BY_ID[exercise.id]!.prescriptionType!;
  }
  if (exercise.intents.includes('carry')) {
    return 'carry_distance';
  }
  if (exercise.id === 'plank') {
    return 'time_hold';
  }
  return 'reps';
}

function inferCompoundClassification(exercise: Exercise): CompoundClassification {
  const o = BY_ID[exercise.id]?.compoundClassification;
  if (o && o !== 'infer') return o;
  return 'infer';
}

export function getExerciseLoadingProfile(exercise: Exercise): ExerciseLoadingProfile {
  const partial = BY_ID[exercise.id];
  return {
    loadingIntentKey: inferLoadingIntentKey(exercise),
    prescriptionType: inferPrescription(exercise),
    loadDisplayMode: inferLoadDisplay(exercise),
    fixedIncrementKg: partial?.fixedIncrementKg,
    defaultSelectionTier: partial?.defaultSelectionTier ?? 'normal',
    compoundClassification: inferCompoundClassification(exercise),
  };
}

/**
 * When catalog `Exercise` is missing (rare/loading), keep one shared default instead of
 * duplicating magic numbers in UI. Matches typical barbell plate step from getExerciseIncrementKg.
 */
export const FALLBACK_WEIGHT_INCREMENT_KG = 2.5;

/**
 * Rounding step for logged/planned weight edits (kg).
 */
// ============================================================================
// EQUIPMENT STEP POLICY (N-0076 B4). Per-user equipment, not science: the
// defaults are the increments this engine has always used, so an untouched
// setting changes no prescription. Option lists are the commercial dumbbell
// and fractional/standard plate increments the Training settings offer.
// ============================================================================

/** Default dumbbell step (kg): the engine's existing 1 kg dumbbell increment. */
export const DEFAULT_DUMBBELL_INCREMENT_KG = 1;
/** Default smallest barbell jump (kg, both sides together): the existing 2.5 kg upper-body barbell step. */
export const DEFAULT_PLATE_STEP_KG = 2.5;
/** Lower-body barbell lifts move this many smallest jumps per step (existing 5 kg = 2 x 2.5 kg). */
export const LOWER_BODY_PLATE_STEPS = 2;
/** Existing cable / machine / bodyweight-added / non-dumbbell carry step (kg); not user-configurable. */
export const FIXED_STACK_INCREMENT_KG = 2.5;
/** Dumbbell steps offered in Training settings (kg): fixed-pair and plate-loaded dumbbell sets. */
export const DUMBBELL_INCREMENT_OPTIONS_KG = [0.5, 1, 2, 2.5] as const;
/** Smallest barbell jumps offered in Training settings (kg, both sides): 2x0.25, 2x0.5, 2x0.625, 2x1.25, 2x2.5 plates. */
export const PLATE_STEP_OPTIONS_KG = [0.5, 1, 1.25, 2.5, 5] as const;

export type EquipmentSteps = { dumbbellIncrementKg: number; plateStepKg: number };

const DEFAULT_EQUIPMENT_STEPS: EquipmentSteps = {
  dumbbellIncrementKg: DEFAULT_DUMBBELL_INCREMENT_KG,
  plateStepKg: DEFAULT_PLATE_STEP_KG,
};

let equipmentSteps: EquipmentSteps = { ...DEFAULT_EQUIPMENT_STEPS };

const validStep = (value: unknown, options: readonly number[]): value is number =>
  typeof value === 'number' && Number.isFinite(value) && options.includes(value);

/**
 * Apply the user's saved equipment steps (userSettings). Unknown or missing
 * values fall back to the defaults, so a corrupt setting never changes loads.
 */
export function configureEquipmentSteps(next: Partial<EquipmentSteps> | null | undefined): EquipmentSteps {
  equipmentSteps = {
    dumbbellIncrementKg: validStep(next?.dumbbellIncrementKg, DUMBBELL_INCREMENT_OPTIONS_KG) ? next!.dumbbellIncrementKg! : DEFAULT_DUMBBELL_INCREMENT_KG,
    plateStepKg: validStep(next?.plateStepKg, PLATE_STEP_OPTIONS_KG) ? next!.plateStepKg! : DEFAULT_PLATE_STEP_KG,
  };
  return { ...equipmentSteps };
}

export function getEquipmentSteps(): EquipmentSteps {
  return { ...equipmentSteps };
}

export function getExerciseIncrementKg(exercise: Exercise): number {
  const profile = getExerciseLoadingProfile(exercise);
  if (profile.fixedIncrementKg !== undefined) {
    return profile.fixedIncrementKg;
  }
  const lowerBodyIntents: MovementIntent[] = ['knee_dominant', 'hip_hinge'];
  const isLower = exercise.intents.some((i) => lowerBodyIntents.includes(i));
  const { dumbbellIncrementKg, plateStepKg } = equipmentSteps;
  if (profile.prescriptionType === 'carry_distance' || profile.loadDisplayMode === 'per_hand') {
    return isDumbbellLike(exercise) ? dumbbellIncrementKg : FIXED_STACK_INCREMENT_KG;
  }
  if (profile.loadDisplayMode === 'bodyweight' || profile.loadDisplayMode === 'assisted_bodyweight') {
    return FIXED_STACK_INCREMENT_KG;
  }
  if (isDumbbellLike(exercise)) {
    return dumbbellIncrementKg;
  }
  if (isCableOrMachine(exercise)) {
    return FIXED_STACK_INCREMENT_KG;
  }
  // Barbell and other plate-loaded work: the smallest jump upper body, LOWER_BODY_PLATE_STEPS jumps lower body.
  return isLower ? plateStepKg * LOWER_BODY_PLATE_STEPS : plateStepKg;
}
