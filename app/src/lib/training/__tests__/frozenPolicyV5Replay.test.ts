/**
 * Weekly policy v5 is frozen for saved programmes (v6 shipped 2026-12-25).
 * Hashes were captured from the code at 32894e6, before v6 existed.
 *
 * Re-capture is deliberate only: RECLAIM_CAPTURE_FROZEN_V5=1 npx vitest run <this file>.
 */
import { createHash } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { programmeWeekProposal } from '../programmeWeekProposal';
import { OPERATOR_EQUIPMENT, operatorPlan, operatorSnapshot, type OperatorVariant } from './fixtures/operatorProfile';

const V5 = 'weekly-20261105-v5' as const;
const FIXTURE = resolve(__dirname, 'fixtures/frozenPolicyV5Replay.json');
const FULL = [...OPERATOR_EQUIPMENT, 'leg_curl_machine', 'leg_extension_machine', 'incline_bench', 'machine'];
const CASES: Array<[string, number, OperatorVariant]> = [2, 3, 4, 5, 6].flatMap((days): Array<[string, number, OperatorVariant]> => [
  [`${days}-day`, days, {}], [`${days}-day full equipment`, days, { equipment: FULL }],
]);
CASES.push(['2-day upper_lower', 2, { splitPreference: 'upper_lower' }]);

const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function hashes(days: number, variant: OperatorVariant) {
  const plan = operatorPlan(days, variant, { policyVersion: V5 });
  const sessions = [...programmeWeekProposal(plan, 1, operatorSnapshot(variant))].map(([key, session]) => {
    const { id: _id, createdAt: _createdAt, ...rest } = session;
    return [key, rest];
  });
  return { plan: sha(plan), sessions: sha(sessions) };
}

describe('saved v5 programmes rebuild byte-identical', () => {
  if (process.env.RECLAIM_CAPTURE_FROZEN_V5 === '1') {
    it('captures hashes', () => {
      writeFileSync(FIXTURE, `${JSON.stringify(Object.fromEntries(CASES.map(([name, days, variant]) => [name, hashes(days, variant)])), null, 2)}\n`);
    });
    return;
  }
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, { plan: string; sessions: string }>;
  it.each(CASES)('%s', (name, days, variant) => {
    expect(hashes(days, variant)).toEqual(fixture[name]);
  });
});
