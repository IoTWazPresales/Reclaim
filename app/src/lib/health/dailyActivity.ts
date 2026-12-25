/** Daily activity totals from Health Connect, ready for `activity_daily` (whole-number columns). */
import type { ActivitySample } from '@/lib/health/types';

type DayTotal = { startTime: string; value: number | null | undefined };

const HALF_DAY_MS = 12 * 3_600_000;

/** Whole number or null. `activity_daily` rejects 345.7, which stopped every save from April to December 2026. */
export function wholeNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

/** One sample per local day that has data. A day is read at its middle, so a clock change cannot move it. */
export function mergeDailyActivity(energy: DayTotal[], steps: DayTotal[]): ActivitySample[] {
  const days = new Map<number, { activeEnergyBurned?: number; steps?: number }>();
  const add = (totals: DayTotal[], field: 'activeEnergyBurned' | 'steps') => {
    for (const { startTime, value } of totals) {
      const at = Date.parse(startTime);
      const whole = wholeNumber(value);
      if (!Number.isFinite(at) || !whole) continue;
      const middle = new Date(at + HALF_DAY_MS);
      const key = new Date(middle.getFullYear(), middle.getMonth(), middle.getDate()).getTime();
      days.set(key, { ...days.get(key), [field]: whole });
    }
  };
  add(energy, 'activeEnergyBurned');
  add(steps, 'steps');
  return [...days].sort(([a], [b]) => a - b)
    .map(([day, totals]) => ({ timestamp: new Date(day), steps: totals.steps, activeEnergyBurned: totals.activeEnergyBurned, source: 'health_connect' }));
}
