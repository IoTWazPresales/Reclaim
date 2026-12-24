/** N-0078: next prescriptions from the operator's real sessions of 7 to 22 December 2026. */
import { describe, expect, it } from 'vitest';
import { getExerciseById, getRepRange, suggestPrescription } from '../engine';
import { slotExposureContext, weekExposureBenchmarks } from '../exposureBenchmark';
import { completedPerformanceHistory, PERFORMANCE_HISTORY_SOURCE } from '../performanceHistory';
import { HISTORY_SESSIONS_PER_EXERCISE, lastLoggedLoad } from '../progression';
import { EXPOSURE_ROLE_POLICY } from '../weeklyProgramme';
import type { ExposureRole } from '../weeklyProgrammeTypes';
import type { UserState } from '../types';
import catalog from '../catalog/exercises.v1.json';
import { DECEMBER_BASELINES, DECEMBER_BASELINE_AT, decemberItems } from './fixtures/december2026';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T08:00:00Z');
const GOALS = { build_muscle: 0.5, build_strength: 0.5, lose_fat: 0, get_fitter: 0 };

function stateFrom(items: ReturnType<typeof decemberItems>, options?: { nowMs: number; activeSessionId?: string }): UserState {
  const recent = completedPerformanceHistory(items, HISTORY_SESSIONS_PER_EXERCISE, options);
  return {
    experienceLevel: 'advanced', estimated1RM: DECEMBER_BASELINES,
    baselineUpdatedAt: Object.fromEntries(Object.keys(DECEMBER_BASELINES).map(id => [id, DECEMBER_BASELINE_AT])),
    performanceHistory: { source: PERFORMANCE_HISTORY_SOURCE, status: 'available', requestedExerciseIds: catalog.map(e => e.id) },
    lastSessionPerformance: Object.fromEntries(Object.entries(recent).map(([id, sessions]) => [id, sessions[0]])),
    recentSessionPerformance: recent,
  };
}

function next(state: UserState, exerciseId: string, sets: number, repRange: [number, number], reps: number, role?: ExposureRole): string {
  const exercise = getExerciseById(exerciseId)!;
  const strengthRange = getRepRange('primary', EXPOSURE_ROLE_POLICY.strength.goals);
  const exposure = role ? slotExposureContext({ exerciseId, exposure: role, repRange, reps },
    weekExposureBenchmarks([{ dayKey: '1', slots: [{ exerciseId, exposure: 'strength', repRange: strengthRange }] }])) : undefined;
  const p = suggestPrescription({ exercise, plannedReps: reps, priority: 'primary', plannedSetCount: sets, goalWeights: GOALS, repRange, userState: state, ...(exposure ? { exposure } : {}) });
  return `${p.weight}x${p.reps}`;
}

function heavyDay(state: UserState) {
  return {
    bench: next(state, 'barbell_bench_press', 4, [3, 6], 5, 'strength'),
    row: next(state, 'barbell_row', 4, [3, 6], 5, 'strength'),
    ohp: next(state, 'overhead_press', 4, [3, 6], 5, 'strength'),
    latPulldown: next(state, 'lat_pulldown', 3, [7, 12], 9),
    curl: next(state, 'barbell_curl', 3, [9, 16], 12),
    shrugs: next(state, 'shrugs', 3, [9, 16], 14),
  };
}

const EXPECTED = { bench: '107.5x5', row: '70x6', ohp: '75x6', latPulldown: '75x10', curl: '25x13', shrugs: '16x15' };
const OPEN = ['dec21', 'dec22'];

describe('December regression (N-0078)', () => {
  it('all sessions closed', () => {
    expect(heavyDay(stateFrom(decemberItems(), { nowMs: NOW }))).toEqual(EXPECTED);
  });

  it('21 and 22 December left open and stale: same prescriptions', () => {
    expect(heavyDay(stateFrom(decemberItems({ openSessions: OPEN }), { nowMs: NOW }))).toEqual(EXPECTED);
  });

  it('without the settled rule the open session blocks bench (the reported fault)', () => {
    expect(heavyDay(stateFrom(decemberItems({ openSessions: OPEN }))).bench).not.toBe(EXPECTED.bench);
  });

  it('the session on screen never counts, however old its last set is', () => {
    const state = stateFrom(decemberItems({ openSessions: OPEN }), { nowMs: NOW, activeSessionId: 'dec21' });
    expect(state.lastSessionPerformance!.barbell_bench_press.evidence!.reasons).toContain('session_unfinished');
    expect(state.lastSessionPerformance!.shrugs.sessionComplete).toBe(true);
  });

  it('an open session counts only after 5 h without a set, and only its fully logged exercises', () => {
    const items = decemberItems({ openSessions: OPEN });
    const lastSet = Date.parse('2026-12-22T17:35:19Z');
    const at = (hours: number) => completedPerformanceHistory(items, 6, { nowMs: lastSet + hours * HOUR });
    expect(at(4.9).shrugs[0].sessionComplete).toBe(false);
    expect(at(5.1).shrugs[0].sessionComplete).toBe(true);
    expect(at(5.1).hanging_leg_raise[0].evidence!.reasons).toContain('session_unfinished');
  });

  it('no exercise with a logged load is prescribed 0 kg, with or without qualified history', () => {
    const items = decemberItems({ openSessions: OPEN });
    const state = stateFrom(items, { nowMs: NOW });
    const loaded = [...new Set(items.filter(i => i.performed?.sets?.some(s => s.weight > 0)).map(i => i.exercise_id))];
    expect(loaded.length).toBeGreaterThan(15);
    for (const id of loaded) {
      expect(lastLoggedLoad(getExerciseById(id)!, state), id).toBeGreaterThan(0);
      expect(Number(next(state, id, 3, [9, 16], 12).split('x')[0]), id).toBeGreaterThan(0);
    }
  });

  it('a load older than the history window is still found', () => {
    const items = decemberItems().filter(i => i.exercise_id === 'cable_crunch');
    const empty = Array.from({ length: 8 }, (_, i) => ({ ...structuredClone(items[0]), id: `later${i}`, session_id: `later${i}`, performed: null,
      training_sessions: { started_at: `2027-01-0${i + 1}T10:00:00Z`, ended_at: `2027-01-0${i + 1}T11:00:00Z` } }));
    const state = stateFrom([...items, ...empty], { nowMs: Date.parse('2027-02-01T00:00:00Z') });
    expect(lastLoggedLoad(getExerciseById('cable_crunch')!, state)).toBe(20);
  });
});
