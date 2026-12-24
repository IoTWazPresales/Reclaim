import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { TrainingSessionItemRow } from '@/lib/api';
import {
  finishButtonLabel,
  finishWithRemainingMessage,
  isFinishTheNextStep,
  unloggedPlannedSetCount,
} from '../sessionFinishCopy';

function item(planned: number, performed: number, skipped = false): TrainingSessionItemRow {
  return {
    id: `i-${planned}-${performed}-${skipped}`,
    session_id: 's',
    exercise_id: 'bench_press',
    order_index: 0,
    skipped,
    planned: { sets: Array.from({ length: planned }, (_, i) => ({ setIndex: i + 1, targetReps: 5, suggestedWeight: 100, restSeconds: 180 })) },
    performed: { sets: Array.from({ length: performed }, (_, i) => ({ setIndex: i + 1, weight: 100, reps: 5, completedAt: '2026-12-01T18:00:00.000Z' })) },
  } as unknown as TrainingSessionItemRow;
}

describe('finish with work remaining (N-0075 A1)', () => {
  it('counts unlogged planned sets, skipped exercises excluded', () => {
    expect(unloggedPlannedSetCount([item(4, 4), item(3, 1), item(3, 0, true)])).toBe(2);
  });

  it('confirm copy states the number of unlogged planned sets', () => {
    expect(finishWithRemainingMessage(1)).toMatch(/^1 planned set is not logged\./);
    expect(finishWithRemainingMessage(6)).toMatch(/^6 planned sets are not logged\./);
  });

  it('Finish becomes the next step from the last set of the second-to-last exercise (N-0077)', () => {
    const three = (a: number, b: number, c: number) => [item(4, a), item(3, b), item(3, c)];
    expect(isFinishTheNextStep(three(4, 2, 0))).toBe(false);
    expect(isFinishTheNextStep(three(4, 3, 0))).toBe(true);
    expect(isFinishTheNextStep(three(4, 0, 1))).toBe(true);
    // A skipped last exercise does not count: the one before it is now last.
    expect(isFinishTheNextStep([item(4, 4), item(3, 0), item(3, 0, true)])).toBe(true);
    expect(isFinishTheNextStep([item(4, 3), item(3, 0), item(3, 0, true)])).toBe(false);
    expect(isFinishTheNextStep([item(4, 0)])).toBe(false);
    expect(isFinishTheNextStep([])).toBe(false);
  });

  it('the button says how many sets stay unlogged', () => {
    expect(finishButtonLabel(3)).toBe('Finish workout (3 sets not logged)');
    expect(finishButtonLabel(1)).toBe('Finish workout (1 set not logged)');
  });

  it('footer: Finish workout is primary near the end, Minimize is a secondary text action, Cancel & delete sits apart', () => {
    const src = readFileSync(resolve(__dirname, '../../../components/training/TrainingSessionView.tsx'), 'utf8');
    const start = src.indexOf('N-0077: before the end of the plan');
    expect(start).toBeGreaterThan(-1);
    const block = src.slice(start, src.indexOf('<Portal>', start));
    const finish = block.indexOf("'Finish workout'");
    const minimize = block.indexOf('Minimize — keep session open');
    const cancel = block.indexOf('Cancel & delete session');
    expect(finish).toBeGreaterThan(-1);
    expect(minimize).toBeGreaterThan(finish);
    expect(cancel).toBeGreaterThan(minimize);
    expect(block.slice(0, finish)).toContain("mode={finishIsNextStep ? 'contained' : 'outlined'}");
    expect(block.slice(finish, minimize)).toContain('mode="text"');
    expect(block.slice(minimize, cancel)).toContain('marginTop: appTheme.spacing.lg');
    expect(src).toContain('finishWithRemainingMessage(unloggedSets)');
    // Cancel & delete keeps its confirm.
    expect(src).toContain("'This will permanently delete this session and all logged sets. This cannot be undone.'");
  });
});
