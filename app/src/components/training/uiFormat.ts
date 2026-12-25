/**
 * UI Display Formatting Helpers for Training Components
 * Pure formatting functions - no business logic, only string display
 */
import { formatAddedBodyweightLoad } from '@/lib/training/loadDisplayFormat';
import type { Exercise } from '@/lib/training/types';

/**
 * Format weight for display: "60kg" (removes unnecessary .0)
 * Still allows decimals if truly needed (e.g., 2.5kg increments).
 * Zero load means bodyweight — display "Bodyweight", never "0kg".
 */
export function formatWeight(weight: number, exercise?: Exercise): string {
  // N-0074 (A3): added-bodyweight lifts read "Bodyweight" / "BW + N kg" from the load profile.
  const added = exercise ? formatAddedBodyweightLoad(exercise, weight) : null;
  if (added) return added;
  if (weight === 0) {
    return 'Bodyweight';
  }
  // Round to nearest integer if it's a whole number, otherwise keep 1 decimal
  if (Math.round(weight) === weight) {
    return `${Math.round(weight)}kg`;
  }
  return `${weight.toFixed(1)}kg`;
}

/**
 * Format reps for display: "× 8" consistently
 */
export function formatReps(reps: number): string {
  return `× ${reps}`;
}

/**
 * Format rest time for display: "90s" consistently
 */
export function formatRest(seconds: number): string {
  return `${seconds}s`;
}

/**
 * Format duration for display: "56 min" consistently
 */
export function formatDuration(minutes: number): string {
  return `${Math.round(minutes)} min`;
}

/** Planned session length is an estimate: "about 45 min". */
export function formatEstimatedDuration(minutes: number): string {
  return `about ${formatDuration(minutes)}`;
}

/**
 * Format weight × reps for display: "60kg × 8", "Bodyweight × 12".
 * A 0×0 entry is a skipped set, not a lift.
 */
export function formatWeightReps(weight: number, reps: number, exercise?: Exercise): string {
  if (weight === 0 && reps === 0) {
    return 'Skipped';
  }
  return `${formatWeight(weight, exercise)} ${formatReps(reps)}`;
}

/** Total lifted, with thin groups: "7 255 kg". */
export function formatVolume(kg: number): string {
  return `${String(Math.round(kg)).replace(/\B(?=(\d{3})+$)/g, ' ')} kg`;
}
