import { describe, expect, it, vi } from 'vitest';
import type { TrainingSessionItemRow } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  getTrainingSession: vi.fn(),
  startOfDay: () => new Date().toISOString(),
}));
vi.mock('@/lib/training/closeTrainingSession', () => ({
  closeTrainingSession: vi.fn(),
}));

import {
  autoCloseAbandonedSessions,
  formatAutoClosedMessage,
  isAbandonedSession,
  lastSessionActivityIso,
  selectAutoCloseCandidates,
  type AutoCloseDeps,
} from '../abandonedSessionAutoClose';

const HOUR = 60 * 60 * 1000;
const THRESHOLD = 5 * HOUR;
const NOW = Date.parse('2026-12-03T09:00:00.000Z');
const START_OF_TODAY = Date.parse('2026-12-03T00:00:00.000Z');

function item(completedAts: string[], plannedSets = 4): TrainingSessionItemRow {
  return {
    id: `item-${completedAts.length}-${Math.random()}`,
    session_id: 's',
    exercise_id: 'bench_press',
    order_index: 0,
    planned: {
      sets: Array.from({ length: plannedSets }, (_, i) => ({
        setIndex: i + 1,
        targetReps: 5,
        suggestedWeight: 100,
        restSeconds: 180,
      })),
    },
    performed: {
      sets: completedAts.map((completedAt, i) => ({ setIndex: i + 1, weight: 100, reps: 5, completedAt })),
    },
  } as unknown as TrainingSessionItemRow;
}

describe('abandoned session selection', () => {
  it('last activity is the latest performed set, else started_at', () => {
    expect(
      lastSessionActivityIso('2026-12-01T17:00:00.000Z', [
        item(['2026-12-01T17:10:00.000Z', '2026-12-01T18:02:00.000Z']),
        item(['2026-12-01T17:40:00.000Z']),
      ]),
    ).toBe('2026-12-01T18:02:00.000Z');
    expect(lastSessionActivityIso('2026-12-01T17:00:00.000Z', [item([])])).toBe('2026-12-01T17:00:00.000Z');
  });

  it('previous day with sets: abandoned, endedAt = last set', () => {
    const r = isAbandonedSession({
      startedAt: '2026-12-01T17:00:00.000Z',
      items: [item(['2026-12-01T17:20:00.000Z', '2026-12-01T18:02:00.000Z'])],
      nowMs: NOW,
      startOfTodayMs: START_OF_TODAY,
      thresholdMs: THRESHOLD,
    });
    expect(r).toEqual({ abandoned: true, lastActivityIso: '2026-12-01T18:02:00.000Z' });
  });

  it('today: never abandoned even when older than the threshold', () => {
    const r = isAbandonedSession({
      startedAt: '2026-12-03T01:00:00.000Z',
      items: [item(['2026-12-03T01:30:00.000Z'])],
      nowMs: NOW,
      startOfTodayMs: START_OF_TODAY,
      thresholdMs: THRESHOLD,
    });
    expect(r.abandoned).toBe(false);
  });

  it('yesterday but within the stale threshold (late-night set): not abandoned', () => {
    const r = isAbandonedSession({
      startedAt: '2026-12-02T22:30:00.000Z',
      items: [item(['2026-12-02T23:50:00.000Z'])],
      nowMs: Date.parse('2026-12-03T02:00:00.000Z'),
      startOfTodayMs: START_OF_TODAY,
      thresholdMs: THRESHOLD,
    });
    expect(r.abandoned).toBe(false);
  });

  it('zero-set session from a previous day: abandoned, endedAt = started_at', () => {
    const r = isAbandonedSession({
      startedAt: '2026-11-16T17:00:04.500Z',
      items: [item([])],
      nowMs: NOW,
      startOfTodayMs: START_OF_TODAY,
      thresholdMs: THRESHOLD,
    });
    expect(r).toEqual({ abandoned: true, lastActivityIso: '2026-11-16T17:00:04.500Z' });
  });

  it('prefilter skips pending-close, ended, today and the on-screen session', () => {
    const rows = [
      { id: 'old', started_at: '2026-12-01T17:00:00.000Z', ended_at: null },
      { id: 'pending', started_at: '2026-12-01T17:00:00.000Z', ended_at: null },
      { id: 'ended', started_at: '2026-12-01T17:00:00.000Z', ended_at: '2026-12-01T18:00:00.000Z' },
      { id: 'today', started_at: '2026-12-03T06:00:00.000Z', ended_at: null },
      { id: 'onscreen', started_at: '2026-12-01T17:00:00.000Z', ended_at: null },
    ];
    const ids = selectAutoCloseCandidates(rows, {
      startOfTodayMs: START_OF_TODAY,
      pendingCloseIds: new Set(['pending']),
      excludeSessionIds: new Set(['onscreen']),
    }).map((r) => r.id);
    expect(ids).toEqual(['old']);
  });
});

describe('autoCloseAbandonedSessions', () => {
  function deps(overrides: Partial<AutoCloseDeps> = {}): AutoCloseDeps {
    return {
      loadSession: vi.fn(async (id: string) => ({
        session: {
          id,
          started_at: '2026-12-01T17:00:00.000Z',
          ended_at: null,
          summary: { prs: [] },
          decision_trace: { notificationMode: 'guided' },
          session_type_label: 'Push',
        },
        items: [item(['2026-12-01T17:20:00.000Z', '2026-12-01T18:02:00.000Z'])],
      })) as unknown as AutoCloseDeps['loadSession'],
      close: vi.fn(async (input: { endedAt?: string }) => ({
        endedAt: input.endedAt ?? 'now',
        wroteOnline: true,
        summary: {},
        pendingClose: false,
      })) as unknown as AutoCloseDeps['close'],
      nowMs: () => NOW,
      startOfTodayMs: () => START_OF_TODAY,
      thresholdMs: () => THRESHOLD,
      ...overrides,
    };
  }

  it('closes through closeTrainingSession with endedAt = last activity and never deletes', async () => {
    const d = deps();
    const { closed, failedSessionIds } = await autoCloseAbandonedSessions(
      [{ id: 'sess-1', started_at: '2026-12-01T17:00:00.000Z', ended_at: null }],
      { pendingCloseIds: new Set() },
      d,
    );
    expect(failedSessionIds).toEqual([]);
    expect(d.close).toHaveBeenCalledTimes(1);
    expect(d.close).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess-1',
        startedAt: '2026-12-01T17:00:00.000Z',
        endedAt: '2026-12-01T18:02:00.000Z',
        existingSummary: { prs: [] },
      }),
    );
    expect(closed).toEqual([
      {
        sessionId: 'sess-1',
        startedAt: '2026-12-01T17:00:00.000Z',
        endedAt: '2026-12-01T18:02:00.000Z',
        label: 'Push',
        setsSaved: 2,
      },
    ]);
  });

  it('does not close pending-close sessions or sessions with today activity', async () => {
    const d = deps({
      loadSession: vi.fn(async (id: string) => ({
        session: { id, started_at: '2026-12-02T17:00:00.000Z', ended_at: null, summary: null, decision_trace: null },
        items: [item(['2026-12-03T00:30:00.000Z'])],
      })) as unknown as AutoCloseDeps['loadSession'],
    });
    const { closed } = await autoCloseAbandonedSessions(
      [
        { id: 'pending', started_at: '2026-12-01T17:00:00.000Z', ended_at: null },
        { id: 'crossed-midnight', started_at: '2026-12-02T17:00:00.000Z', ended_at: null },
      ],
      { pendingCloseIds: new Set(['pending']) },
      d,
    );
    expect(d.loadSession).toHaveBeenCalledTimes(1);
    expect(d.close).not.toHaveBeenCalled();
    expect(closed).toEqual([]);
  });

  it('a failed close is skipped, not thrown', async () => {
    const d = deps({ close: vi.fn(async () => { throw new Error('offline'); }) as unknown as AutoCloseDeps['close'] });
    await expect(
      autoCloseAbandonedSessions(
        [{ id: 'sess-1', started_at: '2026-12-01T17:00:00.000Z', ended_at: null }],
        { pendingCloseIds: new Set() },
        d,
      ),
    ).resolves.toEqual({ closed: [], failedSessionIds: ['sess-1'] });
  });

  it('snackbar copy names weekday, label and saved set count', () => {
    expect(
      formatAutoClosedMessage(
        { sessionId: 's', startedAt: '2026-12-01T12:00:00.000Z', endedAt: '', label: 'Push', setsSaved: 11 },
        'en-US',
      ),
    ).toBe("Closed Tuesday's Push session — 11 sets saved");
    expect(
      formatAutoClosedMessage(
        { sessionId: 's', startedAt: '2026-12-01T12:00:00.000Z', endedAt: '', label: null, setsSaved: 1 },
        'en-US',
      ),
    ).toBe("Closed Tuesday's session — 1 set saved");
  });
});
