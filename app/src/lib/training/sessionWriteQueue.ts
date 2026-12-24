/**
 * Saves for one session run one after another, in the order the user made them (N-0080).
 * The screen does not wait for them.
 */
const pending = new Map<string, Promise<unknown>>();

export function inSessionOrder<T>(sessionId: string, save: () => Promise<T>): Promise<T> {
  const next = (pending.get(sessionId) ?? Promise.resolve()).then(save, save);
  pending.set(sessionId, next);
  const forget = () => {
    if (pending.get(sessionId) === next) pending.delete(sessionId);
  };
  next.then(forget, forget);
  return next;
}
