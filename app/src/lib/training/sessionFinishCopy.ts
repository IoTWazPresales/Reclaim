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

/**
 * True from the last planned set of the second-to-last exercise onward (N-0077): most sessions
 * end there, so Finish becomes the clear next step. Skipped exercises do not count.
 */
export function isFinishTheNextStep(items: TrainingSessionItemRow[]): boolean {
  const active = items.filter((item) => !item.skipped && (item.planned?.sets?.length ?? 0) > 0);
  const done = (item: TrainingSessionItemRow, setIndex: number) =>
    (item.performed?.sets ?? []).some((set) => set.setIndex === setIndex);
  const last = active[active.length - 1];
  if (!last) return false;
  if ((last.performed?.sets?.length ?? 0) > 0) return true;
  const previous = active[active.length - 2];
  if (!previous) return false;
  return done(previous, Math.max(...previous.planned.sets.map((set) => set.setIndex)));
}

export function finishButtonLabel(unlogged: number): string {
  return `Finish workout (${unlogged} set${unlogged === 1 ? '' : 's'} not logged)`;
}
