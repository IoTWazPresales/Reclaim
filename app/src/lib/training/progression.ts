// Progression Engine - e1RM estimation, double progression + RPE, autoregulation
import type { Exercise, SetLog, ExercisePerformance, MovementIntent, UserState, PrescriptionContext, ExercisePriority, GoalWeights, TrainingGoal } from './types';
import rules from './rules/rules.v1.json';
import { getExerciseIncrementKg, getExerciseLoadingProfile } from './exerciseLoadingProfile';
import { isQualifiedPerformance, performanceHistorySignature, PERFORMANCE_HISTORY_SOURCE } from './performanceHistory';
import type { ExposureRole } from './weeklyProgrammeTypes';

export const DOUBLE_PROGRESSION_POLICY_VERSION = 'double-20261103' as const;

// ============================================================================
// PROGRESSION POLICY (N-0074). Every number below is cited in
// docs/training/ROUTINE_AUDIT.md, "Progression policy N-0074 (2026-11-05)".
// Engineering rules derived from the Epley relation already in use; no RCT claimed.
// ============================================================================

/** ROUTINE_AUDIT.md N-0074 (A1): qualified benchmark sessions that set a follower's load. */
export const BENCHMARK_WINDOW_SESSIONS = 3;
/** ROUTINE_AUDIT.md N-0074 (A1): consecutive comparable follower misses before a step down. */
export const FOLLOWER_MISS_STREAK = 2;
/** ROUTINE_AUDIT.md N-0074 (A1): equipment steps a missed follower is held below its derived load. */
export const FOLLOWER_STEP_DOWN = 1;
/** ROUTINE_AUDIT.md N-0074 (A1): canonical history sessions loaded per exercise (was 3). */
export const HISTORY_SESSIONS_PER_EXERCISE = 6;
/**
 * ROUTINE_AUDIT.md N-0074 (A2): repetitions in reserve assumed when RPE was not
 * logged. A met RPE 8 prescription leaves two in reserve; a missed target is
 * treated as all-out.
 */
export const UNLOGGED_RPE_RIR = { targetsMet: 2, targetMissed: 0 } as const;
/** RPE scale maximum: RIR = RPE_SCALE_MAX - RPE (ROUTINE_AUDIT.md RPE 8 rule). */
export const RPE_SCALE_MAX = 10;
/** ROUTINE_AUDIT.md N-0074 (A4): added-bodyweight restart, reps below the range maximum. */
export const ADDED_BW_RESTART_OFFSET = 2;

// ============================================================================
// PROGRESSION FROM LOGGED WORK (N-0076). Cited in docs/training/ROUTINE_AUDIT.md,
// "Progression from logged work N-0076 (2026-12-03)". Engineering rules on the
// same RIR-aware Epley relation as N-0074; no RCT claimed.
// ============================================================================

/**
 * ROUTINE_AUDIT.md N-0076 (B1): repetitions in reserve assumed for a set logged
 * above the prescribed load without an RPE. Treated as all-out, which gives the
 * lowest (most conservative) capacity estimate for that set.
 */
export const ABOVE_PRESCRIPTION_UNLOGGED_RIR = 0;
/**
 * ROUTINE_AUDIT.md N-0076 (B1): a logged set whose RIR-aware e1RM exceeds the
 * previous best (baseline, earlier qualified sessions, or the prescription's own
 * RPE 8 estimate) by more than this ratio is treated as an entry error: ignored
 * and flagged. Data-entry guard, not a physiological limit.
 */
export const CAPACITY_OUTLIER_RATIO = 1.5;

/**
 * ROUTINE_AUDIT.md N-0085 (P1): a final set reported with at least four
 * repetitions left (RPE 6 or lower) earns the next load now, not one more rep.
 */
export const EASY_FINAL_SET_RPE = 6;
/**
 * ROUTINE_AUDIT.md N-0085 (P2): lowest restart after a load increase when one equipment
 * step is a large share of the load (a 12 kg to 14 kg dumbbell). Reps restart below the
 * range minimum, at the same effort, instead of climbing past the range maximum.
 */
export const COARSE_STEP_MIN_REPS = 6;
/** ROUTINE_AUDIT.md N-0085 (P2): extra repetitions allowed only when even that restart is out of reach (very light loads). */
export const COARSE_STEP_EXTRA_REPS = 5;

/** Floating-point tolerance for flooring exact Epley-equivalent integers. Not a policy value. */
const EPLEY_FLOOR_TOLERANCE = 1e-9;

/**
 * Declared weekly exposure of one prescription. A hypertrophy exposure whose
 * lift also has a strength exposure in the same week is a follower of that
 * benchmark; its day name comes from the saved programme.
 */
export type ExposureContext = {
  role: ExposureRole;
  /** Declared target reps of this exposure. */
  targetReps?: number;
  benchmark?: { dayName: string; repRange: [number, number] };
};

export function prescriptionContext(repRange: [number, number], exposure?: ExposureRole): PrescriptionContext {
  return { policyVersion: DOUBLE_PROGRESSION_POLICY_VERSION, repRange: [...repRange], ...(exposure ? { exposure } : {}) };
}

/** Follower copy shown in setup and Session Preview. */
export function followerLoadCopy(exercise: Pick<Exercise, 'name'>, benchmark: { dayName: string }): string {
  return `Weight follows your ${benchmark.dayName} ${exercise.name} sets.`;
}

/** Repetitions in reserve for one performed set (A2). */
export function setRepsInReserve(set: PerformedSetLike, performance: Pick<ExercisePerformance, 'sets' | 'prescription'>): number {
  if (set.rpe != null && Number.isFinite(set.rpe)) return Math.max(0, RPE_SCALE_MAX - set.rpe);
  const planned = performance.prescription?.sets;
  // N-0076 (B1): an unrated set above a known prescribed load says nothing about reserve; count it as all-out.
  const index = performance.sets.indexOf(set as ExercisePerformance['sets'][number]);
  const prescribed = index >= 0 ? planned?.[index]?.suggestedWeight : planned?.[0]?.suggestedWeight;
  if (prescribed !== undefined && prescribed > 0 && set.weight > prescribed) return ABOVE_PRESCRIPTION_UNLOGGED_RIR;
  // Only a prescription recorded under the RPE 8 double-progression policy carries an RPE 8 target.
  const met = performance.prescription?.context?.policyVersion === DOUBLE_PROGRESSION_POLICY_VERSION &&
    !!planned?.length && planned.length === performance.sets.length &&
    performance.sets.every((performed, index) => performed.reps >= planned[index].targetReps);
  return met ? UNLOGGED_RPE_RIR.targetsMet : UNLOGGED_RPE_RIR.targetMissed;
}

/** RIR-aware Epley estimate for one performance: best of weight x (1 + (reps + RIR) / 30). */
export function rirAwareE1RM(performance: Pick<ExercisePerformance, 'sets' | 'prescription'>): number {
  let best = 0;
  for (const set of performance.sets) {
    if (!(set.weight > 0) || !(set.reps > 0)) continue;
    best = Math.max(best, set.weight * (1 + (set.reps + setRepsInReserve(set, performance)) / 30));
  }
  return best;
}

/** A4: reps with the same Epley effort at the new load, leaving one rep step before the next increase. */
export function epleyRestartReps(lastWeight: number, lastReps: number, newWeight: number, repRange: [number, number]): number {
  const [min, max] = repRange;
  const top = Math.max(min, max - 1);
  const equivalent = Math.floor(lastWeight * (30 + lastReps) / newWeight - 30 + EPLEY_FLOOR_TOLERANCE);
  return Math.min(top, Math.max(min, equivalent));
}

/** P2: lowest target a loaded prescription in this range may carry. */
export function coarseStepFloor(repRange: [number, number]): number {
  return Math.min(repRange[0], COARSE_STEP_MIN_REPS);
}

/** P2: highest rep target before a load increase; above the range only when the next load would start below the P2 floor. */
export function coarseStepRangeMaximum(weight: number, step: number, repRange: [number, number]): number {
  const max = repRange[1];
  if (!(weight > 0) || !(step > 0)) return max;
  const needed = Math.ceil((weight + step) * (30 + coarseStepFloor(repRange)) / weight - 30 - EPLEY_FLOOR_TOLERANCE);
  return Math.min(Math.max(max, needed), max + COARSE_STEP_EXTRA_REPS);
}

/** P2 with A4: same-effort restart, allowed down to the P2 floor when the step is large. */
export function loadedRestartReps(lastWeight: number, lastReps: number, newWeight: number, repRange: [number, number]): number {
  return epleyRestartReps(lastWeight, lastReps, newWeight, [coarseStepFloor(repRange), repRange[1]]);
}

/** P1: reps at RPE 8 on `newWeight` for a set of `reps` that left at least four in reserve. */
export function easySetRestartReps(weight: number, reps: number, newWeight: number): number {
  return Math.floor(weight * (30 + reps + RPE_SCALE_MAX - EASY_FINAL_SET_RPE) / newWeight - 30 - UNLOGGED_RPE_RIR.targetsMet + EPLEY_FLOOR_TOLERANCE);
}

/** A4: bodyweight is unknown to the engine, so added-bodyweight lifts restart a fixed offset below the maximum. */
export function addedBodyweightRestartReps(repRange: [number, number]): number {
  const [min, max] = repRange;
  return Math.min(max, Math.max(min, max - ADDED_BW_RESTART_OFFSET));
}

const sameRange = (a: unknown, b: [number, number]) => Array.isArray(a) && a.length === 2 && a[0] === b[0] && a[1] === b[1];

/**
 * Exposure of one history entry. The recorded exposure field governs; older
 * history without one is matched on its recorded rep range. Entries with no
 * context cannot be classified and stay in the timeline as barriers.
 */
export function historyExposure(entry: ExercisePerformance, exposure: ExposureContext, repRange: [number, number]): ExposureRole | 'other' | undefined {
  const context = entry.prescription?.context;
  if (context?.exposure === 'strength' || context?.exposure === 'hypertrophy') return context.exposure;
  if (!context?.repRange) return undefined;
  if (sameRange(context.repRange, repRange)) return exposure.role;
  if (exposure.benchmark && sameRange(context.repRange, exposure.benchmark.repRange)) return 'strength';
  return 'other';
}

/** One exposure's own timeline: other-exposure entries are skipped, never streak breaks. */
function ownExposureTimeline(timeline: ExercisePerformance[], exposure: ExposureContext, repRange: [number, number]): ExercisePerformance[] {
  return timeline.filter((entry) => {
    const role = historyExposure(entry, exposure, repRange);
    return role === undefined || role === exposure.role;
  });
}

/** Existing normalized goal blend, shared by prescription and independent validation. */
export function getRepRange(priority: ExercisePriority, goals: GoalWeights): [number, number] {
  const entries = (Object.entries(goals) as Array<[TrainingGoal, number]>).filter(([goal, weight]) => weight > 0 && !!rules.goals[goal]);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  if (!(total > 0)) return [8, 12];
  const lower = Math.max(1, Math.round(entries.reduce((sum, [goal, weight]) => sum + weight / total * rules.goals[goal].repRanges[priority][0], 0)));
  const upper = Math.max(lower, Math.round(entries.reduce((sum, [goal, weight]) => sum + weight / total * rules.goals[goal].repRanges[priority][1], 0)));
  return [lower, upper];
}

/**
 * Estimate 1RM using Epley formula
 * 1RM = weight × (1 + reps/30)
 */
export function estimate1RMEpley(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0) return 0;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
}

/**
 * Estimate 1RM using Brzycki formula
 * 1RM = weight × (36 / (37 - reps))
 */
export function estimate1RMBrzycki(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0) return 0;
  if (reps === 1) return weight;
  if (reps >= 37) return weight; // Formula breaks down at high reps
  return weight * (36 / (37 - reps));
}

/**
 * Default: Use Epley (more conservative for higher rep ranges)
 */
export function estimate1RM(weight: number, reps: number): number {
  return estimate1RMEpley(weight, reps);
}

/**
 * Working-weight ceiling for one exercise from its own estimated 1RM.
 * Same Epley inversion the cold-start 1RM path already uses:
 * weight = 1RM / (1 + reps/30), rounded to the exercise step.
 */
export function epleyWorkingWeightCeiling(oneRM: number, plannedReps: number, step: number): number {
  if (!(oneRM > 0) || !(plannedReps > 0) || !(step > 0)) return 0;
  const raw = oneRM / (1 + plannedReps / 30);
  return Math.round(raw / step) * step;
}

/**
 * New-build RPE 8 load: two repetitions in reserve, using the same Epley
 * relation at target reps + 2. ROUTINE_AUDIT.md RPE 8 / 9 October ceiling
 * rule. Floor to the unit's existing step; never round above capacity.
 * Keep the original ceiling helper unchanged for historical v1 replay.
 */
export function epleyRpe8WorkingWeight(oneRM: number, plannedReps: number, step: number): number {
  if (!Number.isFinite(oneRM) || !Number.isFinite(plannedReps) || !Number.isFinite(step) ||
      !(oneRM > 0) || !(plannedReps > 0) || !(step > 0)) return 0;
  return Math.floor(oneRM / (1 + (plannedReps + 2) / 30) / step) * step;
}

/**
 * Compute e1RM from best set in performance data
 * Best = highest e1RM across all sets
 */
export function computeE1RMFromPerformance(performance: ExercisePerformance): number {
  if (!performance.sets || performance.sets.length === 0) return 0;

  const e1RMs = performance.sets
    .map((set) => estimate1RM(set.weight, set.reps))
    .filter((rm) => rm > 0);

  if (e1RMs.length === 0) return 0;
  return Math.max(...e1RMs);
}

/**
 * Compute e1RM for an exercise from last session performance
 */
export function getExerciseE1RM(
  exerciseId: string,
  lastPerformance?: Record<string, ExercisePerformance>,
): number {
  if (!lastPerformance?.[exerciseId]) return 0;
  return computeE1RMFromPerformance(lastPerformance[exerciseId]);
}

/**
 * Weight step for UI and progression (equipment-aware, Phase 1 loading profile).
 */
export function getWeightStep(exercise: Exercise): number {
  return getExerciseIncrementKg(exercise);
}

/**
 * Get minimum weight for exercise (empty bar/dumbbell minimum)
 */
export function getMinimumWeight(exercise: Exercise): number {
  const mode = getExerciseLoadingProfile(exercise).loadDisplayMode;
  // Bodyweight exercises
  if (exercise.equipment.length === 0) return 0;

  // Barbell exercises
  if (mode === 'total_bar' && exercise.equipment.includes('barbell')) return 20; // empty bar

  // Dumbbell exercises
  if (mode === 'per_dumbbell' && exercise.equipment.includes('dumbbells')) return 2.5; // smallest plate

  // Machine exercises
  if (mode === 'cable_stack' && exercise.equipment.some((e) => e.includes('machine'))) return 5;

  // Default
  // No positive floor is defined in this unit; never reuse a generic kilogram.
  return 0;
}

/**
 * Determine if user hit progression criteria
 * Returns: 'increase' | 'maintain' | 'decrease' | 'reduce_sets'
 */
export function evaluateProgression(
  plannedSets: Array<{ targetReps: number; suggestedWeight: number }>,
  performedSets: Array<{ weight: number; reps: number; rpe?: number }>,
  repRange: [number, number],
  rpeCap: number = 8,
): 'increase' | 'maintain' | 'decrease' | 'reduce_sets' {
  if (performedSets.length === 0) return 'maintain';

  const [minReps, maxReps] = repRange;

  // Check if all sets hit top of range at acceptable RPE
  const allHitTop = performedSets.every((set) => {
    const hitTop = set.reps >= maxReps;
    const rpeOk = !set.rpe || set.rpe <= rpeCap;
    return hitTop && rpeOk;
  });

  if (allHitTop) {
    return 'increase';
  }

  // Check for failures (missed minimum reps or very high RPE early)
  const hasFailure = performedSets.some((set, idx) => {
    if (idx === 0 && set.reps < minReps) return true; // First set failure
    if (set.rpe && set.rpe >= 9 && idx < performedSets.length - 1) return true; // High RPE early
    return false;
  });

  if (hasFailure) {
    // If multiple sets failed, reduce sets; otherwise decrease weight
    const failureCount = performedSets.filter((s) => s.reps < minReps).length;
    return failureCount >= 2 ? 'reduce_sets' : 'decrease';
  }

  return 'maintain';
}

/**
 * Calculate next weight with guardrails
 */
export function calculateNextWeight(
  currentWeight: number,
  progression: 'increase' | 'maintain' | 'decrease',
  exercise: Exercise,
  maxIncreasePercent: number = 0.1,
): number {
  const step = getWeightStep(exercise);
  const minWeight = getMinimumWeight(exercise);

  if (progression === 'increase') {
    const next = currentWeight + step;
    // Guardrail: never increase more than maxIncreasePercent
    const maxIncrease = currentWeight * (1 + maxIncreasePercent);
    return Math.min(next, Math.round(maxIncrease / step) * step);
  }

  if (progression === 'decrease') {
    const next = currentWeight - step;
    return Math.max(next, minWeight);
  }

  return currentWeight;
}

/**
 * Calculate next rep target with double progression
 */
export function calculateNextReps(
  currentReps: number,
  repRange: [number, number],
  progression: 'increase' | 'maintain' | 'decrease',
): number {
  const [minReps, maxReps] = repRange;

  if (progression === 'increase') {
    // A successful maximum advances load and starts the next rep cycle.
    if (currentReps >= maxReps) {
      return minReps;
    }
    // Otherwise, add 1 rep
    return Math.min(currentReps + 1, maxReps);
  }

  if (progression === 'decrease') {
    // Drop to minimum of range
    return minReps;
  }

  return currentReps;
}

// ============================================================================
// DOUBLE PROGRESSION + RPE POLICY (single source of truth for next-session load)
// ============================================================================

export type PerformedSetLike = { weight: number; reps: number; rpe?: number };

type ProgressionPerformance = {
  sets: PerformedSetLike[];
  sessionComplete?: boolean;
  plannedSetCount?: number;
  prescription?: ExercisePerformance['prescription'];
};

function assessPrescription(performance: ProgressionPerformance, range: [number, number], cap: number) {
  const { prescription, sets } = performance;
  const planned = prescription?.sets;
  const validPlan = !!planned?.length && planned.length === performance.plannedSetCount &&
    new Set(planned.map(set => set?.setIndex)).size === planned.length && planned.every((set, index) => !!set &&
      Number.isInteger(set.setIndex) && set.setIndex > 0 && (index === 0 || set.setIndex > planned[index - 1].setIndex) &&
      Number.isInteger(set.targetReps) && set.targetReps > 0 && Number.isFinite(set.suggestedWeight) && set.suggestedWeight >= 0 &&
      set.targetReps === planned[0].targetReps && set.suggestedWeight === planned[0].suggestedWeight);
  const comparable = validPlan && !prescription?.adjusted && performance.sessionComplete === true &&
    prescription?.context?.policyVersion === DOUBLE_PROGRESSION_POLICY_VERSION &&
    JSON.stringify(prescription.context.repRange) === JSON.stringify(range) && sets.length === planned.length &&
    sets.every((set, index) => Number.isInteger(set.reps) && set.reps > 0 && set.weight === planned[index].suggestedWeight &&
      (set.rpe == null || Number.isFinite(set.rpe) && set.rpe >= 1 && set.rpe <= 10));
  const hit = comparable && sets.every((set, index) => set.reps >= planned[index].targetReps);
  const easy = comparable && sets.every(set => set.rpe == null || set.rpe <= cap);
  return { validPlan, comparable, hit, easy, success: hit && easy };
}

/** New explicit baselines reset the comparison; undated legacy baselines yield to qualified work. */
export function baselineGoverns(exercise: Exercise, userState: UserState): boolean {
  if (!(userState.estimated1RM?.[exercise.id]! > 0)) return false;
  const last = userState.lastSessionPerformance?.[exercise.id];
  if (!last) return true;
  // N-0076 (B1): capacity evidence counts as qualified work here.
  const qualified = (userState.recentSessionPerformance?.[exercise.id] ?? [last]).find(entry => countsAsLoadEvidence(exercise, entry));
  if (!qualified && !last.prescription) return true;
  const date = userState.baselineUpdatedAt?.[exercise.id];
  return !!date && (!Number.isFinite(Date.parse(date)) || Date.parse(date) >= Date.parse(qualified?.date ?? last.date));
}

type EvidencedPerformance = ExercisePerformance & { evidence: NonNullable<ExercisePerformance['evidence']> };

function structurallyValidHistory(exercise: Exercise, last: ExercisePerformance | undefined): last is EvidencedPerformance {
  return !(!last?.evidence || last.exerciseId !== exercise.id || last.evidence.source !== PERFORMANCE_HISTORY_SOURCE ||
      !last.evidence.itemId || !last.evidence.sessionId || !Number.isFinite(Date.parse(last.date)) ||
      !Array.isArray(last.evidence.reasons) || !Array.isArray(last.evidence.plannedSetIndices) ||
      !Array.isArray(last.sets) || last.sets.some(set => !set) ||
      last.prescription && (!Array.isArray(last.prescription.sets) || last.prescription.sets.some(set => !set)));
}

/** Shared pure decision consumed by every builder and by validation of its inputs/output. */
export function deriveProgressionDecision(exercise: Exercise, userState: UserState, repRange: [number, number], nextSetCount?: number, exposure?: ExposureContext): DoubleProgressionDecision | null {
  if (userState.performanceHistory && (userState.performanceHistory.status !== 'available' ||
      !userState.performanceHistory.requestedExerciseIds.includes(exercise.id))) return null;
  const latest = userState.lastSessionPerformance?.[exercise.id];
  if (!structurallyValidHistory(exercise, latest)) return null;
  const timeline = userState.recentSessionPerformance?.[exercise.id];
  if (timeline && (!timeline.length || JSON.stringify(performanceHistorySignature(timeline[0])) !== JSON.stringify(performanceHistorySignature(latest)))) return null;
  const historicalReplay = userState.prescriptionPolicy === 'v1';
  if (!historicalReplay && baselineGoverns(exercise, userState)) return null;
  if (historicalReplay || !exposure) return decideFromTimeline(exercise, userState, repRange, nextSetCount, latest, timeline, historicalReplay);
  if (exposure.role === 'hypertrophy' && exposure.benchmark) {
    return deriveFollowerDecision(exercise, userState, repRange, { ...exposure, benchmark: exposure.benchmark }, timeline ?? [latest]);
  }
  // A declared exposure progresses on its own history only (A1).
  const own = ownExposureTimeline(timeline ?? [latest], exposure, repRange);
  if (!own.length || !structurallyValidHistory(exercise, own[0])) return null;
  return decideFromTimeline(exercise, userState, repRange, nextSetCount, own[0], own, false);
}

/** N-0086: how many recent sessions may supply a calibration load. */
export const CALIBRATION_WINDOW_SESSIONS = 3;

/**
 * N-0086: estimated capacity of a complete session done while the app still asked for a load, so
 * there is no prescribed weight to compare with. Only for sets that all used a different weight
 * (30, 50, 70 kg): a repeated weight already confirms itself (N-0076 B3). Only sets that reached
 * their target reps count; without a reported effort they are read as all-out.
 */
function uncalibratedE1RM(exercise: Exercise, entry: ExercisePerformance | undefined): number {
  const evidence = entry?.evidence;
  const planned = entry?.prescription?.sets;
  const profile = getExerciseLoadingProfile(exercise);
  if (!entry || !evidence || evidence.source !== PERFORMANCE_HISTORY_SOURCE || entry.exerciseId !== exercise.id || entry.sessionComplete !== true ||
      !Array.isArray(evidence.reasons) || evidence.reasons.some((reason) => reason !== 'mixed_loads') || evidence.loadUnit !== 'kg' ||
      evidence.loadDisplayMode !== profile.loadDisplayMode || !FOLLOWER_LOAD_MODES.includes(profile.loadDisplayMode) ||
      !planned?.length || planned.some((set) => !set || set.suggestedWeight > 0) ||
      entry.sets.length < 2 || new Set(entry.sets.map((set) => set.weight)).size !== entry.sets.length) return 0;
  return Math.max(0, ...entry.sets.map((set) => {
    const target = planned.find((entrySet) => entrySet.setIndex === set.setIndex)?.targetReps;
    return target && set.weight > 0 && set.reps >= target ? logSetE1RM(set.weight, set.reps, set.rpe != null ? RPE_SCALE_MAX - set.rpe : 0) : 0;
  }));
}

/** N-0086: best estimate from the last sessions of any role, newer than the saved baseline. Calibration only. */
function recentWorkE1RM(exercise: Exercise, userState: UserState): number {
  const last = userState.lastSessionPerformance?.[exercise.id];
  const timeline = userState.recentSessionPerformance?.[exercise.id] ?? (last ? [last] : []);
  const baselineAt = userState.estimated1RM?.[exercise.id]! > 0 ? userState.baselineUpdatedAt?.[exercise.id] : undefined;
  let best = 0;
  for (const [index, entry] of timeline.slice(0, CALIBRATION_WINDOW_SESSIONS).entries()) {
    if (!structurallyValidHistory(exercise, entry) || baselineAt && Date.parse(entry.date) <= Date.parse(baselineAt)) break;
    const estimate = countsAsLoadEvidence(exercise, entry) ? entryLoadE1RM(exercise, userState, entry, timeline.slice(index + 1)) : uncalibratedE1RM(exercise, entry);
    // An unfinished or unreadable session ends the run: older work is not carried past it.
    if (!(estimate > 0)) break;
    best = Math.max(best, estimate);
  }
  return best;
}

function decideFromTimeline(exercise: Exercise, userState: UserState, repRange: [number, number], nextSetCount: number | undefined,
  last: EvidencedPerformance, recent: ExercisePerformance[] | undefined, historicalReplay: boolean): DoubleProgressionDecision | null {
  const qualified: boolean = Boolean(isQualifiedPerformance(exercise, last));
  if (last.prescription && (last.prescription.sets.length !== last.evidence.plannedSetIndices.length ||
      last.prescription.sets.some(set => !last.evidence!.plannedSetIndices.includes(set.setIndex)))) return null;
  if (!qualified) {
    const profile = getExerciseLoadingProfile(exercise);
    const repeatableReasons = ['session_unfinished', 'exercise_skipped_or_unknown', 'incomplete_or_invalid_sets', 'mixed_loads', 'uncalibrated_external_zero'];
    if (historicalReplay || !last.evidence.reasons.length || last.evidence.reasons.some(reason => !repeatableReasons.includes(reason)) ||
        last.evidence.loadUnit !== 'kg' || last.evidence.loadDisplayMode !== profile.loadDisplayMode || last.evidence.prescriptionType !== profile.prescriptionType) return null;
  }
  const consecutive: ExercisePerformance[] = [];
  const seen = new Set<string>();
  let newer = Infinity;
  for (const entry of recent ?? [last]) {
    if (!isQualifiedPerformance(exercise, entry) || seen.has(entry.evidence!.sessionId) || Date.parse(entry.date) >= newer) break;
    const baselineAt = userState.estimated1RM?.[exercise.id]! > 0 ? userState.baselineUpdatedAt?.[exercise.id] : undefined;
    if (!historicalReplay && baselineAt && Date.parse(entry.date) <= Date.parse(baselineAt)) break;
    seen.add(entry.evidence!.sessionId);
    newer = Date.parse(entry.date);
    consecutive.push(entry);
  }
  // N-0076 (B1): a complete mixed-load session is capacity evidence (never a hold, deload or stagnation input).
  const timelineEntries = recent ?? [last];
  const capacityOf = (entry: EvidencedPerformance) =>
    capacityFromPerformance(exercise, entry, capacityReferenceE1RM(exercise, userState, entry, timelineEntries.slice(timelineEntries.indexOf(entry) + 1)));
  let capacity = !historicalReplay && isCapacityEvidence(exercise, last) ? capacityOf(last) : undefined;
  // N-0086: every target met at mixed loads, but not enough on its own: the two sessions before it may show more.
  if (capacity && !capacity.applied && last.sets.every((set, index) => set.reps >= last.prescription!.sets[index].targetReps)) {
    for (const entry of timelineEntries.slice(timelineEntries.indexOf(last) + 1, timelineEntries.indexOf(last) + CALIBRATION_WINDOW_SESSIONS)) {
      if (!isCapacityEvidence(exercise, entry) || entry.prescription!.sets[0].targetReps !== capacity.targetReps) break;
      const earlier = capacityOf(entry);
      if (earlier.nextWeight! > Math.max(capacity.prescribedWeight, capacity.applied ? capacity.nextWeight! : 0)) {
        capacity = { ...earlier, prescribedWeight: capacity.prescribedWeight, applied: true };
      }
    }
  }
  // N-0086: work logged while the app still asked for a load is calibrated from those sets, not asked for again.
  if (!historicalReplay && uncalibratedE1RM(exercise, last) > 0) return null;
  const decision = decideDoubleProgression({ exercise, lastSets: last.sets, repRange, qualified, prescription: last.prescription,
    plannedSetCount: last.plannedSetCount, sessionComplete: last.sessionComplete, nextSetCount, historicalReplay,
    holdStreak: countHoldStreak(consecutive, repRange, 8, historicalReplay), ...(capacity ? { capacity } : {}) });
  if (!decision || !capacity || decision.capacity || !capacity.ignoredSets.length) return decision;
  return { ...decision, capacity, reason: `${decision.reason} ${ignoredSetsCopy(capacity)}` };
}

/** Decision-trace field for a prescription whose decision carries capacity evidence (B1). Absent otherwise. */
export function capacityTraceField(decision: DoubleProgressionDecision | undefined): { capacityEvidence?: CapacityTrace } {
  return decision?.capacity ? { capacityEvidence: decision.capacity } : {};
}

function ignoredSetsCopy(capacity: CapacityTrace): string {
  const list = capacity.ignoredSets.map((set) => `${fmtKgShort(set.weight)}kg × ${set.reps}`).join(', ');
  return `Ignored ${capacity.ignoredSets.length === 1 ? 'a logged set' : 'logged sets'} of ${list}: far above your previous best, so please check ${capacity.ignoredSets.length === 1 ? 'that entry' : 'those entries'}.`;
}

/** External-load units in which a kilogram e1RM transfers between exposures of the same lift. */
const FOLLOWER_LOAD_MODES = ['total_bar', 'per_dumbbell', 'cable_stack', 'machine_total', 'per_leg', 'per_hand'];

/** One logged set as recorded in a capacity trace. */
export type CapacitySet = { setIndex: number; weight: number; reps: number; rpe?: number; e1RM: number };

/**
 * N-0076 (B1) capacity evidence from a complete session logged at mixed loads.
 * Recorded on the decision and in the prescription's decision trace.
 */
export type CapacityTrace = {
  /** Hardest set at the heaviest load that met its target reps (highest RPE, else the last such set). */
  governingSet?: CapacitySet & { rir: number };
  /** Heaviest load lifted for at least the target reps; the next load never exceeds it. */
  heaviestTargetLoad?: number;
  prescribedWeight: number;
  targetReps: number;
  /** RPE 8 load at the target reps from the governing set, floored to the step and capped. */
  nextWeight?: number;
  /** True when capacity raised the load; otherwise the existing rules decided. */
  applied: boolean;
  /** Reference the outlier ratio is applied to. */
  previousBestE1RM: number;
  /** Sets above CAPACITY_OUTLIER_RATIO x previousBestE1RM: ignored, flagged for the user to check. */
  ignoredSets: CapacitySet[];
};

const logSetE1RM = (weight: number, reps: number, rir: number) => weight * (1 + (reps + rir) / 30);

/**
 * B1: a complete session whose only barrier is mixed loads. Its sets are the
 * user's real capacity; it never counts toward hold streaks, deload or stagnation.
 */
export function isCapacityEvidence(exercise: Exercise, entry: ExercisePerformance | undefined): entry is EvidencedPerformance {
  const profile = getExerciseLoadingProfile(exercise);
  const evidence = entry?.evidence;
  const planned = entry?.prescription?.sets;
  return !!entry && !!evidence && evidence.source === PERFORMANCE_HISTORY_SOURCE && evidence.status === 'unsupported' &&
    Array.isArray(evidence.reasons) && evidence.reasons.length === 1 && evidence.reasons[0] === 'mixed_loads' &&
    entry.exerciseId === exercise.id && entry.sessionComplete === true && Number.isFinite(Date.parse(entry.date)) &&
    !!evidence.sessionId && !!evidence.itemId && evidence.loadUnit === 'kg' &&
    evidence.loadDisplayMode === profile.loadDisplayMode && evidence.prescriptionType === 'reps' && profile.prescriptionType === 'reps' &&
    FOLLOWER_LOAD_MODES.includes(profile.loadDisplayMode) &&
    Array.isArray(entry.sets) && entry.sets.length > 0 && entry.plannedSetCount === entry.sets.length &&
    !!planned && planned.length === entry.sets.length &&
    planned.every((set) => !!set && Number.isInteger(set.targetReps) && set.targetReps > 0 && set.targetReps === planned[0].targetReps &&
      Number.isFinite(set.suggestedWeight) && set.suggestedWeight > 0 && set.suggestedWeight === planned[0].suggestedWeight) &&
    entry.sets.every((set) => !!set && Number.isFinite(set.weight) && set.weight >= 0 && Number.isInteger(set.reps) && set.reps > 0 &&
      (set.rpe == null || Number.isFinite(set.rpe) && set.rpe >= 1 && set.rpe <= RPE_SCALE_MAX));
}

/**
 * Reference for the outlier ratio: the best of the saved baseline, earlier
 * qualified sessions (RIR-aware), and the prescription's own RPE 8 estimate.
 */
export function capacityReferenceE1RM(exercise: Exercise, userState: UserState, entry: ExercisePerformance, older: ExercisePerformance[]): number {
  const planned = entry.prescription?.sets?.[0];
  const prescribed = planned ? logSetE1RM(planned.suggestedWeight, planned.targetReps, UNLOGGED_RPE_RIR.targetsMet) : 0;
  const baseline = userState.estimated1RM?.[exercise.id] ?? 0;
  const history = older.filter((other) => isQualifiedPerformance(exercise, other)).map(rirAwareE1RM);
  return Math.max(0, prescribed, Number.isFinite(baseline) ? baseline : 0, ...history);
}

/** B1: the capacity a mixed-load session demonstrates, and the upward load it supports. */
export function capacityFromPerformance(exercise: Exercise, entry: EvidencedPerformance, previousBestE1RM: number): CapacityTrace {
  const planned = entry.prescription!.sets;
  const targetReps = planned[0].targetReps;
  const prescribedWeight = planned[0].suggestedWeight;
  const sets: CapacitySet[] = entry.sets.map((set) => ({ setIndex: set.setIndex, weight: set.weight, reps: set.reps,
    ...(set.rpe != null ? { rpe: set.rpe } : {}), e1RM: logSetE1RM(set.weight, set.reps, setRepsInReserve(set, entry)) }));
  const limit = previousBestE1RM * CAPACITY_OUTLIER_RATIO;
  const ignoredSets = previousBestE1RM > 0 ? sets.filter((set) => set.e1RM > limit) : [];
  const candidates = sets.filter((set, index) => !ignoredSets.includes(set) && set.weight > 0 && set.reps >= planned[index].targetReps);
  const trace: CapacityTrace = { prescribedWeight, targetReps, applied: false, previousBestE1RM, ignoredSets };
  if (!candidates.length) return trace;
  const heaviest = Math.max(...candidates.map((set) => set.weight));
  const atHeaviest = candidates.filter((set) => set.weight === heaviest);
  const rated = atHeaviest.filter((set) => set.rpe != null);
  const governing = rated.length
    ? rated.reduce((hardest, set) => (set.rpe! >= hardest.rpe! ? set : hardest))
    : atHeaviest[atHeaviest.length - 1];
  const source = entry.sets.find((set) => set.setIndex === governing.setIndex)!;
  const rir = setRepsInReserve(source, entry);
  const step = getWeightStep(exercise);
  const nextWeight = Math.min(epleyRpe8WorkingWeight(governing.e1RM, targetReps, step), Math.floor(heaviest / step + EPLEY_FLOOR_TOLERANCE) * step);
  return { ...trace, governingSet: { ...governing, rir }, heaviestTargetLoad: heaviest, nextWeight,
    applied: heaviest > prescribedWeight && nextWeight > prescribedWeight };
}

/** Load evidence of one history entry: qualified work (RIR-aware) or B1 capacity evidence. */
function entryLoadE1RM(exercise: Exercise, userState: UserState, entry: ExercisePerformance, older: ExercisePerformance[]): number {
  if (isQualifiedPerformance(exercise, entry)) return rirAwareE1RM(entry);
  if (!isCapacityEvidence(exercise, entry)) return 0;
  return capacityFromPerformance(exercise, entry, capacityReferenceE1RM(exercise, userState, entry, older)).governingSet?.e1RM ?? 0;
}

const countsAsLoadEvidence = (exercise: Exercise, entry: ExercisePerformance | undefined): entry is ExercisePerformance =>
  isQualifiedPerformance(exercise, entry) || isCapacityEvidence(exercise, entry);

/**
 * A1 follower: load from the best RIR-aware e1RM of the last
 * BENCHMARK_WINDOW_SESSIONS benchmark sessions, at the follower's declared
 * target reps; no independent rep or load progression. With no qualified
 * benchmark session in that window, the follower's own history governs (A2).
 */
function deriveFollowerDecision(exercise: Exercise, userState: UserState, repRange: [number, number],
  exposure: ExposureContext & { benchmark: NonNullable<ExposureContext['benchmark']> }, timeline: ExercisePerformance[]): DoubleProgressionDecision | null {
  const profile = getExerciseLoadingProfile(exercise);
  const targetReps = exposure.targetReps;
  if (profile.prescriptionType !== 'reps' || !FOLLOWER_LOAD_MODES.includes(profile.loadDisplayMode) ||
      targetReps === undefined || !Number.isInteger(targetReps) || targetReps <= 0) return null;
  const baseline = userState.estimated1RM?.[exercise.id];
  const baselineAt = baseline && baseline > 0 ? userState.baselineUpdatedAt?.[exercise.id] : undefined;
  const afterBaseline = (entry: ExercisePerformance) => !baselineAt || Date.parse(entry.date) > Date.parse(baselineAt);
  const sessions = new Set<string>();
  const window = timeline.filter((entry) => {
    if (historyExposure(entry, exposure, repRange) !== 'strength' || !afterBaseline(entry) || !entry.evidence?.sessionId || sessions.has(entry.evidence.sessionId)) return false;
    sessions.add(entry.evidence.sessionId);
    return true;
  }).slice(0, BENCHMARK_WINDOW_SESSIONS).filter((entry) => countsAsLoadEvidence(exercise, entry));
  // N-0076 (B1): a mixed-load benchmark session contributes its capacity estimate.
  const best = Math.max(0, ...window.map((entry) => entryLoadE1RM(exercise, userState, entry, timeline.slice(timeline.indexOf(entry) + 1))));
  const step = getWeightStep(exercise);
  const derived = epleyRpe8WorkingWeight(best, targetReps, step);
  if (!(derived > 0)) return null;
  // Follower safety: consecutive comparable follower sessions that missed their target reps.
  let misses = 0;
  for (const entry of timeline) {
    if (historyExposure(entry, exposure, repRange) !== 'hypertrophy') continue;
    if (!afterBaseline(entry) || !isQualifiedPerformance(exercise, entry)) break;
    const assessment = assessPrescription(entry, repRange, 8);
    if (!assessment.comparable || assessment.hit) break;
    misses += 1;
  }
  const floor = Math.ceil(getMinimumWeight(exercise) / step) * step;
  const nextWeight = misses >= FOLLOWER_MISS_STREAK
    ? Math.min(derived, Math.max(floor, Number((derived - FOLLOWER_STEP_DOWN * step).toFixed(6))))
    : derived;
  const copy = followerLoadCopy(exercise, exposure.benchmark);
  return { action: 'follow_benchmark', nextWeight, nextReps: targetReps, incrementKg: 0,
    reason: nextWeight < derived
      ? `${copy} Held ${fmtKgShort(derived - nextWeight)}kg lighter after ${misses} sessions with missed reps, until a session is completed.`
      : copy };
}

/**
 * Estimate only for calibration/re-anchoring; never a cap on a qualified prescription decision.
 * A2: performed sets count their repetitions in reserve. A declared exposure reads only its own
 * history; added-bodyweight kilograms exclude the (unknown) bodyweight and estimate nothing.
 */
export function governingLoadEvidence(exercise: Exercise, userState: UserState, _plannedReps: number, exposure?: ExposureContext, repRange?: [number, number]): { oneRM?: number; source: 'baseline' | 'history' | 'default' } {
  const baseline = userState.estimated1RM?.[exercise.id];
  const baselineOnly = { oneRM: baseline, source: baseline ? 'baseline' as const : 'default' as const };
  const last = userState.lastSessionPerformance?.[exercise.id];
  if (userState.prescriptionPolicy === 'v1' || baselineGoverns(exercise, userState) ||
      getExerciseLoadingProfile(exercise).loadDisplayMode === 'added_bodyweight' ||
      userState.performanceHistory && (userState.performanceHistory.status !== 'available' || !userState.performanceHistory.requestedExerciseIds.includes(exercise.id))) return baselineOnly;
  const recent = userState.recentSessionPerformance?.[exercise.id];
  if (recent && (!recent.length || JSON.stringify(performanceHistorySignature(recent[0])) !== JSON.stringify(performanceHistorySignature(last)))) return baselineOnly;
  // N-0086: work after the baseline beats the baseline, also when the rep range or role has changed.
  const recentWork = recentWorkE1RM(exercise, userState);
  const fallback = recentWork > 0 ? { oneRM: recentWork, source: 'history' as const } : baselineOnly;
  if (!countsAsLoadEvidence(exercise, last)) return fallback;
  const timeline = exposure && repRange ? ownExposureTimeline(recent ?? [last], exposure, repRange) : recent ?? [last];
  const baselineAt = baseline && baseline > 0 ? userState.baselineUpdatedAt?.[exercise.id] : undefined;
  let oneRM = 0, newer = Infinity;
  const seen = new Set<string>();
  for (const [index, entry] of timeline.entries()) {
    if (!countsAsLoadEvidence(exercise, entry) || Date.parse(entry.date) >= newer || seen.has(entry.evidence!.sessionId)) break;
    newer = Date.parse(entry.date);
    seen.add(entry.evidence!.sessionId);
    if (baselineAt && newer <= Date.parse(baselineAt)) break;
    oneRM = Math.max(oneRM, entryLoadE1RM(exercise, userState, entry, timeline.slice(index + 1)));
  }
  return oneRM > 0 ? { oneRM, source: 'history' } : fallback;
}

/** N-0086: the user has loaded this exercise before, so its weight is theirs and not copied from another implement. */
export function hasOwnLoadHistory(exercise: Exercise, state: Partial<UserState>): boolean {
  if (state.performanceHistory && (state.performanceHistory.status !== 'available' || !state.performanceHistory.requestedExerciseIds.includes(exercise.id))) return false;
  return recentWorkE1RM(exercise, state as UserState) > 0 || lastLoggedLoad(exercise, state) > 0;
}

/** follow_benchmark: a follower exposure's load is derived from its same-week benchmark (A1). */
export type DoubleProgressionAction = 'increase' | 'hold' | 'deload' | 'progress_reps' | 'add_weight' | 'follow_benchmark';

export type DoubleProgressionDecision = {
  action: DoubleProgressionAction;
  /** Next session working weight (kg). For bodyweight actions this stays 0. */
  nextWeight: number;
  /** Absent only for explicit historical replay. */
  nextReps?: number;
  /** Increment applied on increase (kg), for display. */
  incrementKg: number;
  /** User-facing reason, e.g. "+2.5kg — you hit 3×7 @ RPE 7 last time." */
  reason: string;
  /** N-0076 (B1): capacity evidence that set the load, or flagged outlier sets. */
  capacity?: CapacityTrace;
};

function fmtKgShort(n: number): string {
  return Math.abs(n - Math.round(n)) < 1e-6 ? `${Math.round(n)}` : `${Number(n.toFixed(6))}`;
}

/** "3×7" when uniform, "8/8/7 reps" when mixed; appends "@ RPE 8" for the hardest set. */
export function summarizeSetsForHumans(sets: PerformedSetLike[]): string {
  if (sets.length === 0) return 'no sets';
  const reps = sets.map((s) => s.reps);
  const uniform = reps.every((r) => r === reps[0]);
  const repsPart = uniform ? `${sets.length}×${reps[0]}` : `${reps.join('/')} reps`;
  const rpes = sets.map((s) => s.rpe).filter((r): r is number => r != null);
  const rpePart = rpes.length > 0 ? ` @ RPE ${Math.max(...rpes)}` : '';
  return `${repsPart}${rpePart}`;
}

/** N-0076 (B3): the most common positive logged load; a tie resolves to the lower load. */
export function mostCommonLoggedLoad(sets: PerformedSetLike[]): number {
  const counts = new Map<number, number>();
  for (const set of sets) if (Number.isFinite(set.weight) && set.weight > 0) counts.set(set.weight, (counts.get(set.weight) ?? 0) + 1);
  let best = 0, bestCount = 0;
  for (const [weight, count] of counts) if (count > bestCount || count === bestCount && weight < best) { best = weight; bestCount = count; }
  return best;
}

/**
 * N-0078: the load last logged for an exercise, whatever that session's qualification. It is not
 * progression evidence; it only replaces "choose a load" for a lift that has been loaded before.
 * A load recorded in another unit (total bar, per dumbbell) is never copied, and nothing is read
 * from a history whose latest and recent entries disagree.
 * Added-bodyweight work at 0 kg is a real choice, so there the latest logged session decides.
 */
export function lastLoggedLoad(exercise: Exercise, state: Pick<UserState, 'performanceHistory' | 'lastSessionPerformance' | 'recentSessionPerformance'>): number {
  if (state.performanceHistory && state.performanceHistory.status !== 'available') return 0;
  const last = state.lastSessionPerformance?.[exercise.id];
  const recent = state.recentSessionPerformance?.[exercise.id];
  if (recent && JSON.stringify(performanceHistorySignature(recent[0])) !== JSON.stringify(performanceHistorySignature(last))) return 0;
  const entries = recent ?? (last ? [last] : []);
  const mode = getExerciseLoadingProfile(exercise).loadDisplayMode;
  if (mode === 'bodyweight') return 0;
  for (const entry of entries) {
    if (entry?.evidence?.loadUnit !== 'kg' || entry.evidence.loadDisplayMode !== mode) continue;
    const sets = Array.isArray(entry.sets) ? entry.sets.filter(set => !!set && set.reps > 0) : [];
    const load = mostCommonLoggedLoad(sets);
    if (load > 0 || mode === 'added_bodyweight' && sets.length > 0) return load;
  }
  return 0;
}

function workingWeight(sets: PerformedSetLike[]): number {
  if (sets.length === 0) return 0;
  return Math.max(...sets.map((s) => s.weight));
}

/** All sets at the top of the rep range with RPE <= cap → ready to load. */
export function meetsIncreaseCriteria(
  sets: PerformedSetLike[],
  repRange: [number, number],
  rpeCap = 8,
): boolean {
  if (sets.length === 0) return false;
  const [, maxReps] = repRange;
  return sets.every((s) => s.reps >= maxReps && (s.rpe == null || s.rpe <= rpeCap));
}

/**
 * Consecutive most-recent sessions (newest first) that held: failed the
 * increase criteria without improvement in comparable work. More repetitions
 * at the same load is progress, even below the top of the prescribed range.
 * Used for the "two consecutive holds → deload 10%" rule.
 */
export function countHoldStreak(
  sessions: Array<ProgressionPerformance>,
  repRange: [number, number],
  rpeCap = 8,
  historicalReplay = false,
): number {
  if (!historicalReplay) {
    const [current, older] = sessions;
    const a = current && assessPrescription(current, repRange, rpeCap);
    if (!a?.comparable || a.success) return 0;
    const b = older && assessPrescription(older, repRange, rpeCap);
    if (!b?.comparable || b.success || JSON.stringify(current.prescription) !== JSON.stringify(older.prescription)) return 1;
    const achieved = (p: ProgressionPerformance) => p.sets.reduce((total, set, i) => total + Math.min(set.reps, p.prescription!.sets[i].targetReps), 0);
    const mask = (p: ProgressionPerformance) => p.sets.map(set => set.rpe != null).join(',');
    const hardest = (p: ProgressionPerformance) => Math.max(...p.sets.map(set => set.rpe ?? 0));
    const sameRpeCoverage = mask(current) === mask(older);
    if (achieved(current) > achieved(older) || sameRpeCoverage && hardest(current) < hardest(older)) return 1;
    // Missing effort readings cannot establish two equally difficult attempts.
    return !a.hit && !b.hit || a.hit && b.hit && !a.easy && !b.easy && sameRpeCoverage ? 2 : 1;
  }
  let streak = 0;
  for (let i = 0; i < sessions.length; i++) {
    const current = sessions[i];
    if (current.sets.length === 0 || current.sessionComplete === false ||
        (current.plannedSetCount !== undefined && current.plannedSetCount !== current.sets.length) ||
        current.sets.some(set => !Number.isFinite(set.weight) || set.weight < 0 || !Number.isInteger(set.reps) || set.reps <= 0 || set.weight !== current.sets[0].weight)) break;
    if (meetsIncreaseCriteria(current.sets, repRange, rpeCap)) break;
    const older = sessions[i + 1];
    const comparable = older && older.sessionComplete !== false &&
      (older.plannedSetCount === undefined || older.plannedSetCount === older.sets.length) && current.sets.length === older.sets.length &&
      current.sets.every((set, index) => set.weight === older.sets[index].weight);
    if (comparable && current.sets.reduce((sum, set) => sum + set.reps, 0) >
      older.sets.reduce((sum, set) => sum + set.reps, 0)) break;
    streak += 1;
    // A weight change between sessions restarts the count: earlier sessions
    // were holds at a DIFFERENT load, so they don't stack toward a deload.
    if (older && !comparable) break;
  }
  return streak;
}

/**
 * Double progression + RPE decision for the next session of one exercise.
 *
 * - All sets at top of rep range with RPE <= 8 → +incrementKg
 *   (equipment-aware: ~2.5kg upper body / ~5kg lower body).
 * - Reps below range or RPE 9–10 → hold.
 * - Two consecutive holds → deload 10% and rebuild.
 * - Bodyweight: progress by reps; at 3×12 suggest adding weight.
 */
export function decideDoubleProgression(args: {
  exercise: Exercise;
  lastSets: PerformedSetLike[];
  repRange: [number, number];
  rpeCap?: number;
  /** Hold streak INCLUDING the last session (from countHoldStreak). */
  holdStreak?: number;
  /** When known, partial work cannot qualify for progression or stagnation. */
  plannedSetCount?: number;
  sessionComplete?: boolean;
  prescription?: ExercisePerformance['prescription'];
  /** Qualification is established by the canonical history projection. */
  qualified?: boolean;
  nextSetCount?: number;
  /** Frozen replay only; all new builders use the prescription-aware policy. */
  historicalReplay?: boolean;
  /** N-0076 (B1): capacity evidence of the last (mixed-load) session. */
  capacity?: CapacityTrace;
}): DoubleProgressionDecision | null {
  const { exercise, lastSets, repRange } = args;
  const rpeCap = args.rpeCap ?? 8;
  if (!args.historicalReplay) {
    const profile = getExerciseLoadingProfile(exercise);
    if (profile.prescriptionType !== 'reps' || ['unspecified', 'assisted_bodyweight'].includes(profile.loadDisplayMode)) return null;
    const performance = { sets: lastSets, prescription: args.prescription, sessionComplete: args.sessionComplete, plannedSetCount: args.plannedSetCount };
    const assessment = assessPrescription(performance, repRange, rpeCap);
    const planned = args.prescription?.sets;
    if (!assessment.validPlan || !planned) return null;
    const { targetReps, suggestedWeight } = planned[0];
    const bodyweight = ['bodyweight', 'added_bodyweight'].includes(profile.loadDisplayMode) && suggestedWeight === 0;
    if (profile.loadDisplayMode === 'bodyweight' && suggestedWeight !== 0) return null;
    const step = getWeightStep(exercise);
    const repeat = (reason: string, weight = suggestedWeight): DoubleProgressionDecision => ({ action: 'hold', nextWeight: weight, nextReps: targetReps, incrementKg: 0, reason });
    if (suggestedWeight === 0 && !bodyweight) {
      // N-0076 (B3): a logged load confirms the exercise, even from an incomplete or mixed session; never ask twice.
      const confirmed = planned.every(set => set.loadRequiresConfirmation) ? mostCommonLoggedLoad(lastSets) : 0;
      if (!(confirmed > 0)) return null;
      const uniformComplete = args.qualified && lastSets.length === planned.length && lastSets.every(set => set.weight === confirmed);
      return repeat(uniformComplete
        ? 'Your first confirmed load establishes a repeat prescription; no increase has been earned yet.'
        : `Your most common logged load, ${fmtKgShort(confirmed)}kg, confirms this exercise; repeat it before any increase.`, confirmed);
    }
    // P1/P2 use the external load itself; bodyweight is unknown to the engine, so those lifts keep the plain range.
    const externalLoad = !bodyweight && profile.loadDisplayMode !== 'added_bodyweight';
    const topReps = externalLoad ? coarseStepRangeMaximum(suggestedWeight, step, repRange) : repRange[1];
    const lowReps = externalLoad ? coarseStepFloor(repRange) : repRange[0];
    if (targetReps < lowReps || targetReps > topReps) return null;
    // N-0076 (B1): heavier mixed-load work raises the load (upward only; otherwise the rules below decide).
    const capacity = args.capacity;
    if (capacity?.applied && capacity.governingSet && capacity.nextWeight !== undefined && capacity.heaviestTargetLoad !== undefined) {
      const { governingSet } = capacity;
      const effort = governingSet.rpe != null ? `RPE ${governingSet.rpe}` : 'no RPE logged, counted as all-out';
      return { action: 'increase', nextWeight: capacity.nextWeight, nextReps: targetReps,
        incrementKg: Number((capacity.nextWeight - suggestedWeight).toFixed(6)), capacity,
        reason: `${fmtKgShort(capacity.nextWeight)}kg for ${targetReps} reps — you lifted ${fmtKgShort(governingSet.weight)}kg × ${governingSet.reps} (${effort}). ` +
          `Load is set at RPE 8 from that set and never above the ${fmtKgShort(capacity.heaviestTargetLoad)}kg you lifted for ${targetReps}.` +
          (capacity.ignoredSets.length ? ` ${ignoredSetsCopy(capacity)}` : '') };
    }
    // A3, extended to the external-load modes by N-0076 (B2): every planned set at one logged load that differs from
    // the prescription makes that load the basis. For external loads, heavier with every target met (RPE within the
    // cap) is success at that load; added bodyweight keeps the approved N-0074 A3 repeat.
    if (args.qualified && lastSets.length === planned.length &&
        lastSets.every(set => set.weight === lastSets[0].weight) && lastSets[0].weight !== suggestedWeight) {
      const logged = lastSets[0].weight;
      if (logged > suggestedWeight && profile.loadDisplayMode !== 'added_bodyweight') {
        const rebased = { ...args.prescription!, sets: planned.map(set => ({ ...set, suggestedWeight: logged })) };
        if (assessPrescription({ ...performance, prescription: rebased }, repRange, rpeCap).success) {
          const atLogged = decideDoubleProgression({ ...args, prescription: rebased, capacity: undefined });
          if (atLogged) return { ...atLogged, reason: `You lifted ${fmtKgShort(logged)}kg on every set (prescribed ${fmtKgShort(suggestedWeight)}kg) and met every target, so progression continues from ${fmtKgShort(logged)}kg. ${atLogged.reason}` };
        }
      }
      return repeat(`Repeat ${planned.length}×${targetReps} at your logged ${profile.loadDisplayMode === 'added_bodyweight' ? 'added ' : ''}load; it differs from the prescription, so no progression is earned yet.`, logged);
    }
    // Never silently round a held load down, or turn an off-step observation into an increase.
    if (!bodyweight && Math.abs(suggestedWeight / step - Math.round(suggestedWeight / step)) > 1e-6) return repeat('Repeat the recorded prescription; confirm an equipment-compatible load before automatic progression.');
    if (!args.qualified || !assessment.comparable || args.nextSetCount !== undefined && args.nextSetCount !== planned.length) {
      return repeat('Repeat the frozen targets. Incomplete, adjusted, changed or incomparable work earns neither progression nor a stagnation penalty.');
    }
    if (assessment.success) {
      const finalRpe = lastSets[lastSets.length - 1].rpe;
      if (externalLoad && finalRpe != null && finalRpe <= EASY_FINAL_SET_RPE) {
        const heavier = Number((suggestedWeight + step).toFixed(6));
        const reps = Math.min(targetReps, repRange[1], easySetRestartReps(suggestedWeight, targetReps, heavier));
        if (reps >= lowReps) return { action: 'increase', nextWeight: heavier, nextReps: reps, incrementKg: step,
          reason: `+${fmtKgShort(step)}kg — you finished ${planned.length}×${targetReps} with 4 or more reps left.` };
      }
      const nextReps = calculateNextReps(targetReps, [repRange[0], topReps], 'increase');
      if (targetReps < topReps) return { action: 'progress_reps', nextWeight: suggestedWeight, nextReps, incrementKg: 0,
        reason: `+1 rep per set — all ${planned.length}×${targetReps} prescribed reps were completed with no reported RPE above ${rpeCap}.` };
      const addedBodyweight = profile.loadDisplayMode === 'added_bodyweight';
      if (bodyweight && addedBodyweight) {
        // A3: the range maximum at bodyweight earns the first added-load step (A4 restart).
        const restart = addedBodyweightRestartReps(repRange);
        return { action: 'add_weight', nextWeight: step, nextReps: restart, incrementKg: step,
          reason: `+${fmtKgShort(step)}kg added load — all ${planned.length}×${targetReps} maximum targets were completed at bodyweight with no reported RPE above ${rpeCap}. Restart at ${restart} reps per set.` };
      }
      if (bodyweight) return { action: 'add_weight', nextWeight: 0, nextReps: targetReps, incrementKg: step,
        reason: 'The prescribed range maximum was completed. Confirm any added load explicitly; keep the current bodyweight target until then.' };
      const nextWeight = Number((suggestedWeight + step).toFixed(6));
      // A4: restart at the Epley-equivalent reps, not the range minimum.
      const restart = addedBodyweight ? addedBodyweightRestartReps(repRange) : loadedRestartReps(suggestedWeight, targetReps, nextWeight, repRange);
      return { action: 'increase', nextWeight, nextReps: restart, incrementKg: step,
        reason: `+${fmtKgShort(step)}kg — all ${planned.length}×${targetReps} maximum targets were completed with no reported RPE above ${rpeCap}. Restart at ${restart} reps per set.` };
    }
    // N-0085 (P3): every rep was done and only the final set was all-out. That earns a repeat, not a lighter load.
    const onlyFinalSetHard = assessment.hit && lastSets.slice(0, -1).every(set => set.rpe == null || set.rpe <= rpeCap);
    if ((args.holdStreak ?? 0) >= 2 && !bodyweight && !onlyFinalSetHard) {
      const floor = Math.ceil(getMinimumWeight(exercise) / step) * step;
      const nextWeight = Math.min(suggestedWeight, Math.max(floor, Math.round(suggestedWeight * .9 / step) * step));
      if (nextWeight >= suggestedWeight) return repeat('Two comparable unsuccessful attempts; the equipment minimum prevents a lower load. Repeat and review the load.');
      return { action: 'deload', nextWeight, nextReps: calculateNextReps(targetReps, repRange, 'decrease'), incrementKg: 0,
        reason: `Deload to ${fmtKgShort(nextWeight)}kg (−10% target, rounded to equipment) and ${repRange[0]} reps: two comparable unsuccessful attempts without improvement.` };
    }
    return repeat(`Repeat ${planned.length}×${targetReps} at ${fmtKgShort(suggestedWeight)}kg: ${assessment.hit ? 'reported effort exceeded the RPE cap' : 'not every prescribed rep target was met'}.`);
  }
  if (lastSets.length === 0) return null;
  if (args.sessionComplete === false ||
    (args.plannedSetCount !== undefined && lastSets.length !== args.plannedSetCount)) return null;
  if (lastSets.some((set) => !Number.isFinite(set.weight) || set.weight < 0 ||
    !Number.isInteger(set.reps) || set.reps <= 0 ||
    (set.rpe != null && (!Number.isFinite(set.rpe) || set.rpe < 1 || set.rpe > 10)))) return null;
  // A highest-weight set is not evidence that every set achieved that load.
  // Mixed-load work needs a separate reviewed progression policy.
  if (!lastSets.every((set) => set.weight === lastSets[0].weight)) return null;

  const step = getExerciseIncrementKg(exercise);
  const weight = workingWeight(lastSets);
  const summary = summarizeSetsForHumans(lastSets);
  const [, maxReps] = repRange;
  const loadMode = getExerciseLoadingProfile(exercise).loadDisplayMode;
  if (getExerciseLoadingProfile(exercise).prescriptionType !== 'reps' || loadMode === 'unspecified' ||
      (loadMode === 'bodyweight' && weight > 0)) return null;
  const isBodyweight = weight === 0 &&
    (loadMode === 'bodyweight' || loadMode === 'added_bodyweight');
  // Zero on an external implement means uncalibrated, not bodyweight work.
  if (weight === 0 && !isBodyweight) return null;
  // Assistance decreases as performance improves; ordinary kg increases have
  // the opposite meaning. Keep this out of the external-load rule.
  if (loadMode === 'assisted_bodyweight') return null;

  if (isBodyweight) {
    const minRepsHit = Math.min(...lastSets.map((s) => s.reps));
    if (lastSets.length >= 3 && minRepsHit >= 12) {
      return {
        action: 'add_weight',
        nextWeight: 0,
        incrementKg: step,
        reason: `You hit ${summary} — time to add weight (+${fmtKgShort(step)}kg).`,
      };
    }
    if (meetsIncreaseCriteria(lastSets, repRange, rpeCap)) {
      return {
        action: 'progress_reps',
        nextWeight: 0,
        incrementKg: 0,
        reason: `+1 rep per set — you hit ${summary} last time.`,
      };
    }
    return {
      action: 'progress_reps',
      nextWeight: 0,
      incrementKg: 0,
      reason: `Bodyweight — you got ${summary} last time. Work toward ${lastSets.length}×${maxReps}.`,
    };
  }

  if (meetsIncreaseCriteria(lastSets, repRange, rpeCap)) {
    const nextWeight = Math.round((weight + step) / step) * step;
    return {
      action: 'increase',
      nextWeight,
      incrementKg: nextWeight - weight,
      reason: `+${fmtKgShort(nextWeight - weight)}kg — you hit ${summary} last time.`,
    };
  }

  const holdStreak = args.holdStreak ?? 1;
  if (holdStreak >= 2) {
    const deloaded = Math.max(
      getMinimumWeight(exercise),
      Math.round((weight * 0.9) / step) * step,
    );
    return {
      action: 'deload',
      nextWeight: deloaded,
      incrementKg: 0,
      reason: `Deload to ${fmtKgShort(deloaded)}kg (−10% target, rounded to implement step/minimum) — two sessions stuck at ${fmtKgShort(weight)}kg. Build back up.`,
    };
  }

  const maxRpe = Math.max(...lastSets.map((s) => s.rpe ?? 0));
  const holdWhy =
    maxRpe >= 9
      ? `RPE ${maxRpe} last time — make ${fmtKgShort(weight)}kg feel smoother first`
      : `you got ${summary} last time; reach ${lastSets.length}×${maxReps} to move up`;
  return {
    action: 'hold',
    nextWeight: weight,
    incrementKg: 0,
    reason: `Holding ${fmtKgShort(weight)}kg — ${holdWhy}.`,
  };
}

/**
 * Detect fatigue in session
 * Returns fatigue level: 0 (none) to 1 (severe)
 */
export function detectFatigue(
  exerciseId: string,
  sets: Array<{ weight: number; reps: number; rpe?: number }>,
): number {
  if (sets.length < 2) return 0;

  // Rising RPE
  const rpeRising = sets
    .map((s) => s.rpe || 5)
    .some((rpe, idx) => idx > 0 && rpe > (sets[idx - 1].rpe || 5) + 1);

  // Missed reps
  const missedReps = sets.some((s, idx) => {
    if (idx === 0) return false;
    const prev = sets[idx - 1];
    return s.weight === prev.weight && s.reps < prev.reps - 1;
  });

  // Large drop in reps at same weight
  const largeDrop = sets.some((s, idx) => {
    if (idx === 0) return false;
    const prev = sets[idx - 1];
    return s.weight === prev.weight && s.reps < prev.reps * 0.8;
  });

  if (largeDrop || (rpeRising && missedReps)) return 0.8;
  if (rpeRising || missedReps) return 0.5;
  return 0;
}

/**
 * Detect PRs from session
 */
export interface PersonalRecord {
  exerciseId: string;
  exerciseName: string;
  metric: 'weight' | 'reps' | 'e1rm' | 'volume';
  value: number;
  previousValue?: number;
  date: string;
}

export function detectPRs(
  exerciseId: string,
  exerciseName: string,
  performedSets: Array<{ weight: number; reps: number }>,
  previousBest?: {
    bestWeight?: number;
    bestReps?: number;
    bestE1RM?: number;
    bestVolume?: number;
  },
): PersonalRecord[] {
  const prs: PersonalRecord[] = [];
  const now = new Date().toISOString();

  if (performedSets.length === 0) return prs;

  // Best set
  const bestSet = performedSets.reduce((best, set) => {
    const e1rm = estimate1RM(set.weight, set.reps);
    const bestE1rm = estimate1RM(best.weight, best.reps);
    return e1rm > bestE1rm ? set : best;
  }, performedSets[0]);

  // Weight PR
  if (!previousBest?.bestWeight || bestSet.weight > previousBest.bestWeight) {
    prs.push({
      exerciseId,
      exerciseName,
      metric: 'weight',
      value: bestSet.weight,
      previousValue: previousBest?.bestWeight,
      date: now,
    });
  }

  // Rep PR at same or higher weight
  const sameWeightSets = performedSets.filter((s) => s.weight >= (previousBest?.bestWeight || 0));
  if (sameWeightSets.length > 0) {
    const maxReps = Math.max(...sameWeightSets.map((s) => s.reps));
    if (!previousBest?.bestReps || maxReps > previousBest.bestReps) {
      prs.push({
        exerciseId,
        exerciseName,
        metric: 'reps',
        value: maxReps,
        previousValue: previousBest?.bestReps,
        date: now,
      });
    }
  }

  // e1RM PR
  const currentE1RM = estimate1RM(bestSet.weight, bestSet.reps);
  if (!previousBest?.bestE1RM || currentE1RM > previousBest.bestE1RM) {
    prs.push({
      exerciseId,
      exerciseName,
      metric: 'e1rm',
      value: Math.round(currentE1RM * 10) / 10,
      previousValue: previousBest?.bestE1RM,
      date: now,
    });
  }

  // Volume PR (total weight × reps)
  const totalVolume = performedSets.reduce((sum, s) => sum + s.weight * s.reps, 0);
  if (!previousBest?.bestVolume || totalVolume > previousBest.bestVolume) {
    prs.push({
      exerciseId,
      exerciseName,
      metric: 'volume',
      value: Math.round(totalVolume),
      previousValue: previousBest?.bestVolume,
      date: now,
    });
  }

  return prs;
}
