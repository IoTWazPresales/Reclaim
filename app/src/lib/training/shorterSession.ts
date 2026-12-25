/**
 * The short version of today's session, for a day with little time or energy (N-0088).
 * Only ever an offer: the full session is the default and stays one tap away. Weights and reps are
 * the planned ones, so nothing is lost: next time each lift continues from the same place.
 */
import { estimateSessionMinutes } from './sessionDurationEstimate';
import type { PlannedExercise, SessionPlan } from './types';

export const SHORT_SESSION_EXERCISES = 3;
export const SHORT_SESSION_SETS = 2;

export function shorterSession(plan: SessionPlan): SessionPlan | null {
  if (plan.template === 'run' || plan.exercises.length === 0) return null;
  const byImportance = (role: PlannedExercise['priority']) => plan.exercises.filter((item) => item.priority === role);
  const kept = new Set([...byImportance('primary'), ...byImportance('accessory'), ...byImportance('isolation')].slice(0, SHORT_SESSION_EXERCISES));
  const exercises = plan.exercises.filter((item) => kept.has(item))
    .map((item, orderIndex) => ({ ...item, orderIndex, plannedSets: item.plannedSets.slice(0, SHORT_SESSION_SETS) }));
  const estimatedDurationMinutes = estimateSessionMinutes(exercises);
  // Nothing worth offering when the session is already this small.
  if (estimatedDurationMinutes >= plan.estimatedDurationMinutes) return null;
  return { ...plan, shortSession: true, exercises, estimatedDurationMinutes, constraints: { ...plan.constraints, timeBudgetMinutes: estimatedDurationMinutes } };
}
