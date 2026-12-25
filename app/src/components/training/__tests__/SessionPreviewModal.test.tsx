import React from 'react';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SessionPreviewModal from '../SessionPreviewModal';
import { PreviewProgrammeReview, previewExerciseIssues, type PreviewDiagnosticLocation } from '../SessionPreviewProgrammeReview';
import { assertStartableProgramme } from '@/lib/training/buildProgramDaySession';
import { frozenSessionProjection } from '@/lib/training/programmeProjection';
import type { SessionPlan } from '@/lib/training/types';
import type { ProgrammeValidationIssue } from '@/lib/training/weeklyProgrammeValidator';
import catalog from '@/lib/training/catalog/exercises.v1.json';

const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as {
  renderToStaticMarkup: (node: React.ReactNode) => string;
};
const controls = vi.hoisted(() => ({ buttons: [] as any[] }));
vi.mock('react-native', () => ({
  View: ({ children }: any) => <div>{children}</div>,
  ScrollView: ({ children }: any) => <div>{children}</div>,
  Pressable: ({ children }: any) => <div>{children}</div>,
  Platform: { OS: 'web' }, useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('react-native-paper', () => {
  const Box = ({ children }: any) => <div>{children}</div>;
  return { Portal: Box, Modal: Box, Card: Object.assign(Box, { Content: Box }), Text: Box, Divider: Box,
    Button: (props: any) => { controls.buttons.push(props); return <button disabled={props.disabled}>{props.children}</button>; },
    useTheme: () => ({ colors: { elevation: {} } }),
  };
});
vi.mock('@/theme', () => ({ useAppTheme: () => ({ spacing: { xs: 4, sm: 8, md: 16, lg: 24 }, borderRadius: {} }) }));
vi.mock('@/theme/reclaimVisualLanguage', () => ({ reclaimPrimaryCapsuleButton: () => ({}), reclaimTertiaryOutlineCapsuleButton: () => ({}) }));
vi.mock('@/components/ui/FeatureCardHeader', () => ({ FeatureCardHeader: () => <div>Session Preview</div> }));
vi.mock('../ExerciseDetailsModal', () => ({ default: () => null }));

const location: PreviewDiagnosticLocation = { weekIndex: 1, dayKey: '3', slots: [{ slotId: '1:0', exerciseId: 'leg_press' }] };
const issue = (overrides: Partial<ProgrammeValidationIssue> = {}): ProgrammeValidationIssue => ({
  code: 'load_requires_confirmation', severity: 'warning', message: 'Original load diagnostic.', provenance: 'synthetic:test',
  weekIndex: 1, dayKey: '3', exerciseId: 'leg_press', ...overrides,
});
function fixture(issues = [issue()]): SessionPlan {
  const exercise = catalog.find(ex => ex.id === 'leg_press')!;
  return {
    id: 'synthetic-preview', template: 'legs', goals: { build_muscle: 1, build_strength: 0, lose_fat: 0, get_fitter: 0 },
    constraints: { availableEquipment: [], injuries: [], forbiddenMovements: [], timeBudgetMinutes: 60 },
    userState: { experienceLevel: 'beginner', estimated1RM: {} }, weekIndex: 1,
    exercises: [{ exerciseId: exercise.id, exercise, orderIndex: 0, priority: 'primary', intents: exercise.intents,
      plannedSets: [{ setIndex: 1, targetReps: 10, suggestedWeight: 0, restSeconds: 90 }],
      decisionTrace: { intent: exercise.intents, goalBias: {}, constraintsApplied: [], selectionReason: '', rankedAlternatives: [], confidence: 1 } }],
    estimatedDurationMinutes: 30, createdAt: '2026-10-18T00:00:00Z',
    programmeValidation: { policyVersion: 'synthetic', status: 'feasible', issues: [] },
    weeklyValidation: { status: 'unresolved', issues, coverage: [], weekIndex: 1, policyVersion: 'synthetic', strategyId: 'synthetic' },
  } as SessionPlan;
}
const confirm = vi.fn();
function render(plan: SessionPlan, diagnosticLocation: PreviewDiagnosticLocation | undefined = location) {
  return renderToStaticMarkup(<SessionPreviewModal visible plan={plan} diagnosticLocation={diagnosticLocation}
    sessionMode="normal" onSessionModeChange={vi.fn()} onCancel={vi.fn()} onConfirm={confirm} />);
}
beforeEach(() => { controls.buttons.length = 0; confirm.mockClear(); });

describe('SessionPreviewModal programme review', () => {
  it('shows unresolved review and one starting-weight block without prescribing zero kg', () => {
    const plan = fixture();
    const before = JSON.stringify(plan);
    const html = render(plan);
    expect(html).toContain('Programme week unresolved');
    expect(html).toContain('set your starting weight');
    expect(html).toContain('Set starting weights for 1 exercise');
    expect(html).toContain('Leg Press');
    expect(html).not.toContain('Original load diagnostic.'); // Collapsed into the block.
    expect(html).toContain('load_requires_confirmation × 1'); // Development builds only.
    expect(html).not.toMatch(/0\s*kg/);
    expect(JSON.stringify(plan)).toBe(before);
  });

  it('collapses every selected-day load confirmation into one named block', () => {
    const exercise = catalog.find(ex => ex.id === 'hack_squat')!;
    const plan = fixture([issue(), issue({ exerciseId: 'hack_squat', message: 'Second load diagnostic.' }), issue({ dayKey: '5', exerciseId: 'calf_raises' })]);
    plan.exercises.push({ ...plan.exercises[0], exerciseId: exercise.id, exercise: exercise as unknown as SessionPlan['exercises'][number]['exercise'], orderIndex: 1 });
    const html = render(plan, { ...location, slots: [] });
    expect(html.match(/Set starting weights/g)).toHaveLength(1);
    expect(html).toContain('Set starting weights for 2 exercises');
    expect(html).toContain('Leg Press · Hack Squat');
    expect(html).not.toContain('Calf Raises'); // Another day.
    expect(html).not.toContain('Second load diagnostic.');
  });

  it('keeps codes, identifiers and source paths out of production copy', () => {
    const plan = fixture([issue(),
      issue({ code: 'history_evidence_unverified', message: 'Original history barrier.', slotId: '1:0', requirementId: 'quadHeavy', provenance: 'docs/training/ROUTINE_AUDIT.md: balanced week' }),
      issue({ code: 'policy_unresolved', message: 'Policy review pending (docs/training/ROUTINE_AUDIT.md).', dayKey: undefined, exerciseId: undefined, provenance: 'docs/training/ROUTINE_AUDIT.md' })]);
    const production = renderToStaticMarkup(<>
      <PreviewProgrammeReview plan={plan} location={location} developerDetails={false} />
      <PreviewProgrammeReview issues={previewExerciseIssues(plan, location, 'leg_press')} developerDetails={false} />
    </>);
    expect(production).toContain('Set starting weights for 1 exercise');
    // N-0088: warnings a user cannot act on stay in development builds; a broken plan is still said out loud.
    for (const internal of ['Original history barrier.', 'Policy review pending', 'load_requires_confirmation', 'history_evidence_unverified', 'policy_unresolved', 'docs/', 'Source:', 'Slot 1:0', 'quadHeavy', 'Day 3', 'leg_press', 'synthetic:test']) {
      expect(production).not.toContain(internal);
    }
    plan.weeklyValidation!.status = 'invalid';
    expect(renderToStaticMarkup(<PreviewProgrammeReview plan={plan} location={location} developerDetails={false} />)).toContain('save your plan again');
    const development = renderToStaticMarkup(<PreviewProgrammeReview issues={previewExerciseIssues(plan, location, 'leg_press')} developerDetails />);
    expect(development).toContain('history_evidence_unverified');
    expect(development).toContain('Source: docs/training/ROUTINE_AUDIT.md');
  });

  it('explains incomplete history as a barrier to automatic progression', () => {
    const html = render(fixture([issue({ code: 'history_evidence_unverified', message: 'Original history barrier.' })]));
    expect(html).toContain('History is incomplete or unsupported and cannot justify automatic progression');
    expect(html).toContain('Original history barrier.');
  });

  it('does not imply an exercise confirmation for a week-only policy warning', () => {
    const html = render(fixture([issue({ code: 'policy_unresolved', message: 'Policy review pending.', dayKey: undefined, exerciseId: undefined })]));
    expect(html).toContain('Programme week unresolved');
    expect(html).toContain('Policy review pending.');
    expect(html).not.toContain('confirmation required');
    expect(html).not.toContain('exercises need confirmation');
  });

  it.each(['valid', 'unresolved', 'invalid'] as const)('renders %s independently from daily feasibility', status => {
    const plan = fixture([]);
    plan.weeklyValidation!.status = status;
    expect(render(plan)).toContain(status === 'valid' ? 'Programme week validated.' : `Programme week ${status}.`);
    expect(plan.programmeValidation!.status).toBe('feasible');
  });

  it('never calls missing legacy diagnostics validated and preserves historical load display', () => {
    const plan = fixture();
    delete plan.weeklyValidation;
    plan.exercises[0].plannedSets[0].suggestedWeight = 42;
    const html = render(plan);
    expect(html).toContain('Programme diagnostics unavailable');
    expect(html).not.toContain('week validated');
    expect(html).not.toContain('confirmation required');
    expect(html).toContain('42kg');
  });

  it('matches original day, exercise, week and optional slot without borrowing another exposure', () => {
    const history = (overrides: Partial<ProgrammeValidationIssue>) => issue({ code: 'history_evidence_unverified', ...overrides });
    const plan = fixture([
      history({ message: 'Selected exposure.', slotId: '1:0' }),
      history({ message: 'Other day.', dayKey: '5' }), history({ message: 'Other exercise.', exerciseId: 'bench_press' }),
      history({ message: 'Other slot.', slotId: '1:9' }), history({ message: 'Other week.', weekIndex: 2 }),
      history({ message: 'Week warning.', dayKey: undefined, exerciseId: undefined }),
    ]);
    expect(previewExerciseIssues(plan, location, 'leg_press').map(i => i.message)).toEqual(['Selected exposure.']);
    const html = render(plan);
    expect(html).toContain('Selected exposure.');
    expect(html).not.toContain('Other day.');
    expect(html).not.toContain('Other week.');
    expect(html).toContain('Week-level review');
    expect(html.match(/Week warning\./g)).toHaveLength(1);
    expect(html).toContain('Selected-day review'); // Unmatched identities stay separate, once.
    expect(html.match(/Other slot\./g)).toHaveLength(1);
  });

  it('shows identical warnings once without multiplying the weekly result per exercise', () => {
    const history = (overrides: Partial<ProgrammeValidationIssue> = {}) => issue({ code: 'history_evidence_unverified', message: 'Original history barrier.', ...overrides });
    const plan = fixture([history(), history(), history({ dayKey: '5', message: 'Later exposure.' }),
      issue({ dayKey: undefined, exerciseId: undefined, code: 'policy_unresolved', message: 'Week only.' }),
      issue({ dayKey: undefined, exerciseId: undefined, code: 'policy_unresolved', message: 'Week only.' })]);
    const html = render(plan);
    expect(html.match(/Original history barrier\./g)).toHaveLength(1);
    expect(html.match(/Week only\./g)).toHaveLength(1);
    expect(html).not.toContain('Later exposure.');
    expect(render(plan, { ...location, dayKey: '5' })).toContain('Later exposure.');
  });

  it('does not infer exercise locations when the selected day is unavailable or from a different week', () => {
    for (const loc of [undefined, { ...location, weekIndex: 2 }]) {
      const plan = fixture();
      expect(previewExerciseIssues(plan, loc, 'leg_press')).toEqual([]);
      // Explicit props avoid the render helper default for undefined.
      const html = renderToStaticMarkup(<SessionPreviewModal visible plan={plan} diagnosticLocation={loc}
        sessionMode="normal" onSessionModeChange={vi.fn()} onCancel={vi.fn()} onConfirm={confirm} />);
      expect(html).toContain('Exercise warning locations unavailable');
      expect(html).not.toContain('Original load diagnostic.');
      expect(html).not.toContain('Set starting weights');
    }
  });

  it('keeps ambiguous repeated exercise IDs and unmatched slots in selected-day review once', () => {
    const plan = fixture([issue({ code: 'history_evidence_unverified', message: 'Original history barrier.', slotId: '1:0' })]);
    expect(previewExerciseIssues(plan, { ...location, slots: [] }, 'leg_press')).toEqual([]);
    expect(render(plan, { ...location, slots: [] }).match(/Original history barrier\./g)).toHaveLength(1);
    plan.exercises.push({ ...plan.exercises[0], orderIndex: 1 });
    expect(previewExerciseIssues(plan, location, 'leg_press')).toEqual([]);
    const html = render(plan);
    expect(html).toContain('Selected-day review');
    expect(html.match(/Original history barrier\./g)).toHaveLength(1);
  });

  it('does not project current warnings onto frozen prescriptions, including empty snapshots', () => {
    const plan = fixture();
    const items = [{ id: 'synthetic', exercise_id: 'leg_press', order_index: 0,
      planned: { sets: [{ setIndex: 1, targetReps: 8, suggestedWeight: 55, restSeconds: 90 }], priority: 'primary', decisionTrace: plan.exercises[0].decisionTrace } }];
    const frozen = frozenSessionProjection(plan, items as any);
    const html = render(frozen);
    expect(html).toContain('55kg');
    expect(html).toContain('Programme diagnostics unavailable');
    expect(html).not.toContain('Original load diagnostic.');
    expect(render(frozenSessionProjection(plan, []))).not.toContain('Original load diagnostic.');
    expect(plan.exercises[0].plannedSets[0].suggestedWeight).toBe(0);
  });

  it('keeps warning-only Start enabled and preserves the separate hard-error guard', () => {
    const plan = fixture();
    render(plan);
    const start = controls.buttons.find(button => button.children === 'Start session');
    expect(start.disabled).toBeFalsy();
    start.onPress(); // Synthetic callback only: no session or API call.
    expect(confirm).toHaveBeenCalledOnce();
    expect(() => assertStartableProgramme(plan)).not.toThrow();
    plan.programmeValidation!.status = 'infeasible';
    expect(() => assertStartableProgramme(plan)).toThrow();
    plan.programmeValidation!.status = 'feasible';
    plan.programmeValidation!.issues = [{ code: 'synthetic_error', severity: 'error', message: 'Blocked.' }];
    expect(() => assertStartableProgramme(plan)).toThrow();
  });
});

describe('SessionPreviewModal guided preflight (N-0075 A4)', () => {
  const allOk = {
    checkedAt: '2026-12-03T09:00:00.000Z',
    checks: (['notification_permission', 'training_channel', 'wear_channel', 'training_categories', 'activity_recognition', 'exact_alarms', 'battery_optimisation'] as const)
      .map((id) => ({ id, status: 'ok' as const, message: 'fine' })),
  };
  function renderGuided(preflight: typeof allOk | null, extra: Record<string, unknown> = {}) {
    return renderToStaticMarkup(<SessionPreviewModal visible plan={fixture([])} sessionMode="guided" onSessionModeChange={vi.fn()}
      onCancel={vi.fn()} onConfirm={confirm} guidedPreflight={preflight as any} onPreflightFix={vi.fn()}
      onSnoozeExactAlarm={vi.fn()} onStartInNormal={vi.fn()} {...extra} />);
  }
  const startButton = () => controls.buttons.find((b) => b.children === 'Start session');

  it('all ok: checklist says ready and Start is enabled; no Start in Normal', () => {
    const html = renderGuided(allOk);
    expect(html).toContain('Guided setup ready.');
    expect(html).not.toContain('Start in Normal');
    expect(startButton()?.disabled).toBe(false);
  });

  it('a block shows Fix per item, disables guided Start and offers an explicit Start in Normal', () => {
    const blocked = { ...allOk, checks: allOk.checks.map((c) =>
      c.id === 'activity_recognition' ? { ...c, status: 'block' as const, message: 'Need activity.', fix: 'request_activity_recognition' }
        : c.id === 'battery_optimisation' ? { ...c, status: 'warn' as const, message: 'Battery.', fix: 'open_battery_optimisation_settings' } : c) };
    const html = renderGuided(blocked as any);
    expect(html).toContain('Physical activity');
    expect(html).toContain('Fix: Allow');
    expect(html).toContain('Battery optimisation');
    expect(html).toContain('Fix: Open settings');
    expect(html).toContain('Start in Normal');
    expect(startButton()?.disabled).toBe(true);
  });

  it('a snoozed exact-alarm warning is a muted line, not an item; Normal mode shows no checklist', () => {
    const snoozed = { ...allOk, checks: allOk.checks.map((c) => c.id === 'exact_alarms'
      ? { ...c, status: 'warn' as const, message: 'Late.', fix: 'open_exact_alarm_settings', snoozedUntil: '2026-12-10T09:00:00.000Z' } : c) };
    const html = renderGuided(snoozed as any);
    expect(html).toContain('reminder paused until');
    expect(html).not.toContain('Not now');
    const normal = render(fixture([]));
    expect(normal).not.toContain('Guided setup');
  });

  it('Start is disabled while a start is in flight', () => {
    renderGuided(allOk, { startDisabled: true });
    expect(startButton()?.disabled).toBe(true);
  });
});
