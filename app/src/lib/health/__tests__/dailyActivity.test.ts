import { describe, expect, it } from 'vitest';
import { mergeDailyActivity, wholeNumber } from '../dailyActivity';

describe('daily activity', () => {
  it('sends whole numbers only: the database rejects 345.7', () => {
    expect([wholeNumber(345.7), wholeNumber(0.2), wholeNumber(null), wholeNumber(undefined), wholeNumber(Number.NaN), wholeNumber(-3)]).toEqual([346, 0, null, null, null, null]);
  });
  it('joins energy and steps by local day and leaves out empty days', () => {
    const day = (n: number) => new Date(2026, 11, n).toISOString();
    const rows = mergeDailyActivity([{ startTime: day(20), value: 345.7 }, { startTime: day(21), value: 0 }], [{ startTime: day(20), value: 8123 }, { startTime: day(22), value: 4000 }]);
    expect(rows.map((row) => [row.timestamp.getDate(), row.steps, row.activeEnergyBurned])).toEqual([[20, 8123, 346], [22, 4000, undefined]]);
  });
});
