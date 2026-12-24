/**
 * Order on opening Training (N-0078): close idle sessions, then read history, then plan.
 * A plan may be frozen only from history read after the last close.
 */
import type { TrainingPerformanceSeed } from './trainingProgramPerformanceSeed';

/** Names the state of the session list and closes that a history read belongs to. */
export function historyToken(sessionsUpdatedAt: number, closeCount: number): string {
  return `${sessionsUpdatedAt}:${closeCount}`;
}

export type TokenedSeed = { token: string; seed: TrainingPerformanceSeed };

export type TrainingPlanGate =
  /** The idle close or the history read for this token has not finished. */
  | 'waiting'
  /** Neither the server nor the local cache has history: nothing may be planned from baselines. */
  | 'history_unavailable'
  | 'ready';

export function trainingPlanGate(args: {
  token: string;
  /** Token for which the idle-close pass finished. */
  closedFor: string | null;
  read: TokenedSeed | undefined;
}): TrainingPlanGate {
  if (args.closedFor !== args.token || args.read?.token !== args.token) return 'waiting';
  return args.read.seed.status === 'unavailable' ? 'history_unavailable' : 'ready';
}
