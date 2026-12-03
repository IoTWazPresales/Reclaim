/**
 * Synchronous single-flight latch for the session Start handler (N-0075 A3).
 *
 * 16 Nov evidence: two sessions were created 4.5 s apart from one Start. The handler
 * awaited the guided precheck and user settings before calling the mutation, and the
 * button stayed enabled, so a second tap passed every check. The latch is taken on the
 * first line of the handler, before any await, and released only when the start
 * settles (mutation success / error) or the handler returns without starting.
 */
export type SingleFlightRef = { current: boolean };

/** True when the caller now owns the flight; false when one is already running. */
export function enterSingleFlight(ref: SingleFlightRef): boolean {
  if (ref.current) return false;
  ref.current = true;
  return true;
}

export function leaveSingleFlight(ref: SingleFlightRef): void {
  ref.current = false;
}
