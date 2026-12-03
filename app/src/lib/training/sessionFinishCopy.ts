/**
 * Finish-with-work-remaining copy (N-0075 A1). With planned sets still unlogged the
 * session footer's primary action is "Finish workout"; its confirm states how many
 * planned sets will stay unlogged. Counting uses the same pending-work derivation as
 * guided prompts (listPendingWorkTargets: skipped exercises excluded).
 */
import type { TrainingSessionItemRow } from '@/lib/api';
import { listPendingWorkTargets } from '@/lib/training/trainingSessionProgression';

export function unloggedPlannedSetCount(items: TrainingSessionItemRow[]): number {
  return listPendingWorkTargets(items).length;
}

export function finishWithRemainingMessage(unlogged: number): string {
  const sets = `${unlogged} planned set${unlogged === 1 ? '' : 's'}`;
  return `${sets} ${unlogged === 1 ? 'is' : 'are'} not logged. Finishing saves the sets you logged and closes the workout; the rest stay unlogged.`;
}
