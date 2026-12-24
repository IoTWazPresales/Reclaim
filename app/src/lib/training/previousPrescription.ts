/**
 * Start without performance history (N-0078). When neither the server nor the local cache can
 * supply it, each exercise repeats its last prescription. Nothing is estimated from baselines:
 * an exercise with no earlier prescription asks for a load.
 */
import { requiresLoadConfirmation } from './loadConfirmation';
import { getWeightStep, mostCommonLoggedLoad } from './progression';
import type { SessionPlan } from './types';
import { warmupSetsForWorkingWeight } from './warmupSets';

export type PreviousPrescription = {
  sets: Array<{ targetReps: number; suggestedWeight: number }>;
  performed: Array<{ weight: number; reps: number }>;
};

export function repeatPreviousPrescriptions(
  plan: SessionPlan,
  previous: Record<string, PreviousPrescription>,
): SessionPlan {
  return {
    ...plan,
    exercises: plan.exercises.map((item) => {
      const { warmupSets, ...rest } = item;
      const prior = previous[item.exerciseId];
      const logged = prior ? mostCommonLoggedLoad(prior.performed) : 0;
      const plannedSets = item.plannedSets.map((set, index) => {
        const { loadRequiresConfirmation: _dropped, ...base } = set;
        const from = prior?.sets[Math.min(index, prior.sets.length - 1)];
        // A prescription that asked for a load repeats the load that was then logged.
        const suggestedWeight = from ? from.suggestedWeight || logged : 0;
        return {
          ...base,
          targetReps: from?.targetReps ?? set.targetReps,
          suggestedWeight,
          ...(requiresLoadConfirmation(item.exercise, suggestedWeight) ? { loadRequiresConfirmation: true } : {}),
        };
      });
      const warmup = warmupSets?.length
        ? warmupSetsForWorkingWeight(plannedSets[0]?.suggestedWeight ?? 0, getWeightStep(item.exercise))
        : [];
      return {
        ...rest,
        plannedSets,
        ...(warmup.length > 0 ? { warmupSets: warmup } : {}),
        decisionTrace: {
          ...item.decisionTrace,
          progressionReason: prior
            ? 'Repeats your last prescription: your training history could not be loaded.'
            : 'Your training history could not be loaded. Choose a load for this exercise.',
        },
      };
    }),
  };
}
