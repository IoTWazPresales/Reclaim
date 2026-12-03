import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { enterSingleFlight, leaveSingleFlight, type SingleFlightRef } from '../startSingleFlight';

describe('Start single-flight latch (N-0075 A3)', () => {
  it('a double tap creates one session; the latch clears on settle and on error', async () => {
    const ref: SingleFlightRef = { current: false };
    const createSession = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    const handler = async (fail = false) => {
      if (!enterSingleFlight(ref)) return;
      try {
        await Promise.resolve(); // precheck / settings awaits happen after the latch
        await createSession();
        if (fail) throw new Error('network');
      } finally {
        leaveSingleFlight(ref);
      }
    };

    await Promise.all([handler(), handler()]);
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(false);

    await handler(true).catch(() => undefined);
    expect(ref.current).toBe(false);
    await handler();
    expect(createSession).toHaveBeenCalledTimes(3);
  });

  it('TrainingScreen takes the latch before any await in the start handler and disables Start', () => {
    const src = readFileSync(resolve(__dirname, '../../../screens/TrainingScreen.tsx'), 'utf8');
    const start = src.indexOf('const handleConfirmSession = useCallback(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n  }, [', start));
    const latch = body.indexOf('enterSingleFlight(startInFlightRef)');
    expect(latch).toBeGreaterThan(-1);
    expect(body.indexOf('await ')).toBeGreaterThan(latch);
    expect(src).toMatch(/startDisabled=\{startInFlight/);
    expect(src).toMatch(/onSettled:[\s\S]{0,80}releaseStartFlight\(\)/);
  });
});
