/**
 * Sessions closed, deleted or reopened since the app started (N-0078).
 *
 * Performance history read before a close does not contain that session as finished work. The
 * count is part of the history token, so a plan is never frozen from such a read. The ids keep a
 * just-closed session from being resumed while the session list is still the old one.
 */
let count = 0;
const closedIds = new Set<string>();
const listeners = new Set<() => void>();

function changed(): void {
  count += 1;
  for (const listener of listeners) listener();
}

export function sessionCloseCount(): number {
  return count;
}

export function closedSinceLaunch(sessionId: string): boolean {
  return closedIds.has(sessionId);
}

export function noteSessionClosed(sessionId: string): void {
  closedIds.add(sessionId);
  changed();
}

export function noteSessionOpenAgain(sessionId: string): void {
  closedIds.delete(sessionId);
  changed();
}

export function subscribeSessionClosed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
