import catalog from './catalog/exercises.v1.json';
import { getExerciseLoadingProfile } from './exerciseLoadingProfile';
import { getStaleSessionThresholdMs } from './sessionUiConstants';
import type { Exercise, ExercisePerformance, PlannedSet, PrescriptionContext } from './types';

export const PERFORMANCE_HISTORY_SOURCE = 'training_session_items.performed.sets' as const;

/** Semantic comparison survives JSON key reordering; frozen targets are part of the evidence. */
export function performanceHistorySignature(performance?: ExercisePerformance): unknown[] | null {
  const evidence = performance?.evidence;
  if (!performance || !evidence || !Array.isArray(performance.sets) || !Array.isArray(evidence.reasons) || !Array.isArray(evidence.plannedSetIndices)) return null;
  const prescription = performance.prescription;
  return [performance.exerciseId, performance.date, performance.plannedSetCount, performance.sessionComplete,
    performance.sets.map(set => set && [set.setIndex, set.weight, set.reps, set.rpe ?? null, set.completedAt]),
    evidence.source, evidence.status, [...evidence.reasons].sort(), evidence.sessionId, evidence.itemId,
    evidence.loadUnit, evidence.loadDisplayMode, evidence.prescriptionType, [...evidence.plannedSetIndices].sort((a, b) => a - b),
    prescription && [prescription.adjusted, prescription.context?.policyVersion, prescription.context?.repRange,
      Array.isArray(prescription.sets) ? prescription.sets.map(set => set && [set.setIndex, set.targetReps, set.suggestedWeight, set.loadRequiresConfirmation === true]) : null]];
}

export type PerformanceHistoryItem = {
  id: string;
  session_id: string;
  exercise_id: string;
  skipped?: boolean;
  planned?: { sets?: Array<{ setIndex: number } & Partial<PlannedSet>>; decisionTrace?: { prescriptionContext?: PrescriptionContext } } | null;
  autoregulation_adjustments?: Record<string, unknown> | null;
  performed?: { sets?: ExercisePerformance['sets'] } | null;
  training_sessions: { started_at: string | null; ended_at: string | null } | null;
};

function validSets(sets: ExercisePerformance['sets']): boolean {
  return sets.length > 0 && new Set(sets.map(set => set?.setIndex)).size === sets.length &&
    sets.every(set => !!set && Number.isInteger(set.setIndex) && set.setIndex > 0 &&
      Number.isFinite(set.weight) && set.weight >= 0 && Number.isInteger(set.reps) && set.reps > 0 &&
      typeof set.completedAt === 'string' && Number.isFinite(Date.parse(set.completedAt)) &&
      (set.rpe == null || (Number.isFinite(set.rpe) && set.rpe >= 1 && set.rpe <= 10)));
}

export type HistoryProjectionOptions = {
  nowMs: number;
  /** The session on screen never counts as finished. */
  activeSessionId?: string | null;
};

/**
 * N-0078: last set time per open session that has been silent for the stale threshold (5 h).
 * Its fully logged exercises are finished work, whether or not the session was closed.
 */
function settledOpenSessions(items: PerformanceHistoryItem[], options?: HistoryProjectionOptions): Set<string> {
  if (!options) return new Set();
  const lastSetMs = new Map<string, number>();
  for (const item of items) {
    if (item.training_sessions?.ended_at || !item.session_id || item.session_id === options.activeSessionId) continue;
    for (const set of Array.isArray(item.performed?.sets) ? item.performed.sets : []) {
      const at = Date.parse(set?.completedAt ?? '');
      if (Number.isFinite(at)) lastSetMs.set(item.session_id, Math.max(at, lastSetMs.get(item.session_id) ?? at));
    }
  }
  return new Set([...lastSetMs].filter(([, at]) => options.nowMs - at > getStaleSessionThresholdMs()).map(([id]) => id));
}

/** Read projection only. Rejected recent work stays in the timeline as a streak barrier. */
export function completedPerformanceHistory(items: PerformanceHistoryItem[], limit: number, options?: HistoryProjectionOptions): Record<string, ExercisePerformance[]> {
  const result: Record<string, ExercisePerformance[]> = {};
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid history session limit');
  const settled = settledOpenSessions(items, options);
  for (const item of items) {
    const exercise = (catalog as Exercise[]).find(entry => entry.id === item.exercise_id);
    const session = item.training_sessions;
    // No start means a preview, not performed training. Unknown IDs cannot be compared.
    if (!exercise || !session?.started_at) continue;
    const profile = getExerciseLoadingProfile(exercise);
    const planned = Array.isArray(item.planned?.sets) ? item.planned.sets.filter(Boolean) : [];
    const sets = Array.isArray(item.performed?.sets) ? item.performed.sets.filter(Boolean) : [];
    const indices = planned.map(set => set.setIndex);
    const reasons: string[] = [];
    if (planned.length !== (item.planned?.sets?.length ?? 0) || sets.length !== (item.performed?.sets?.length ?? 0)) reasons.push('malformed_set_entries');
    // An open, settled session: this exercise finished at its own last set.
    const endedAt = session.ended_at ?? (settled.has(item.session_id) && indices.length > 0 && validSets(sets) &&
      indices.every(index => sets.some(set => set.setIndex === index))
      ? new Date(Math.max(...sets.map(set => Date.parse(set.completedAt)))).toISOString() : null);
    const ended = Number.isFinite(Date.parse(endedAt ?? '')) &&
      Number.isFinite(Date.parse(session.started_at)) && Date.parse(endedAt!) >= Date.parse(session.started_at);
    if (!ended) reasons.push('session_unfinished');
    if (item.skipped !== false) reasons.push('exercise_skipped_or_unknown');
    if (!item.id || !item.session_id) reasons.push('missing_identity');
    if (!indices.length || new Set(indices).size !== indices.length ||
        indices.some(index => !Number.isInteger(index) || index < 1)) reasons.push('missing_or_invalid_plan');
    if (!validSets(sets) || sets.length !== indices.length ||
        !indices.every(index => sets.some(set => set.setIndex === index))) reasons.push('incomplete_or_invalid_sets');
    if (sets.some(set => Date.parse(set.completedAt) < Date.parse(session.started_at!) ||
        (ended && Date.parse(set.completedAt) > Date.parse(endedAt!)))) reasons.push('completion_outside_session');
    const incomplete = reasons.length > 0;
    if (profile.prescriptionType !== 'reps') reasons.push('unsupported_prescription_unit');
    if (profile.loadDisplayMode === 'assisted_bodyweight' || profile.loadDisplayMode === 'unspecified') reasons.push('unsupported_load_mode');
    if (profile.loadDisplayMode === 'bodyweight' && sets.some(set => set.weight > 0)) reasons.push('external_load_on_bodyweight');
    if (sets.length && !sets.every(set => set.weight === sets[0].weight)) reasons.push('mixed_loads');
    if (sets.some(set => set.weight === 0) && !['bodyweight', 'added_bodyweight'].includes(profile.loadDisplayMode)) reasons.push('uncalibrated_external_zero');
    (result[item.exercise_id] ??= []).push({
      exerciseId: item.exercise_id, date: session.started_at, sets: [...sets].sort((a, b) => a.setIndex - b.setIndex),
      plannedSetCount: indices.length, sessionComplete: ended,
      ...(planned.length && planned.every(set => Number.isInteger(set.targetReps) && set.targetReps! > 0 &&
        Number.isFinite(set.suggestedWeight) && set.suggestedWeight! >= 0) ? {
        prescription: {
          sets: planned.map(set => ({ setIndex: set.setIndex, targetReps: set.targetReps!, suggestedWeight: set.suggestedWeight!,
            ...(set.loadRequiresConfirmation === true ? { loadRequiresConfirmation: true } : {}) })).sort((a, b) => a.setIndex - b.setIndex),
          ...(item.planned?.decisionTrace?.prescriptionContext ? { context: JSON.parse(JSON.stringify(item.planned.decisionTrace.prescriptionContext)) } : {}),
          adjusted: !!item.autoregulation_adjustments && Object.keys(item.autoregulation_adjustments).length > 0,
        },
      } : {}),
      evidence: {
        source: PERFORMANCE_HISTORY_SOURCE, status: incomplete ? 'incomplete' : reasons.length ? 'unsupported' : 'qualified', reasons,
        sessionId: item.session_id, itemId: item.id, loadUnit: 'kg',
        loadDisplayMode: profile.loadDisplayMode, prescriptionType: profile.prescriptionType, plannedSetIndices: indices,
      },
    });
  }
  for (const id of Object.keys(result)) {
    result[id].sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.evidence!.itemId.localeCompare(b.evidence!.itemId));
    // Multiple items of the same exercise in one session cannot count as two sessions.
    const sessions = new Set<string>();
    result[id] = result[id].filter(entry => {
      if (sessions.has(entry.evidence!.sessionId)) {
        const first = result[id].find(other => other.evidence!.sessionId === entry.evidence!.sessionId)!;
        first.evidence!.status = 'unsupported';
        first.evidence!.reasons.push('duplicate_exercise_in_session');
        return false;
      }
      sessions.add(entry.evidence!.sessionId);
      return true;
    });
    // N-0078: a logged load older than the window is kept, so the exercise is never asked for a load again.
    const recent = result[id].slice(0, limit);
    const hasLoad = (entry: ExercisePerformance) => entry.sets.some(set => set.weight > 0);
    const older = recent.some(hasLoad) ? undefined : result[id].slice(limit).find(hasLoad);
    result[id] = older ? [...recent, older] : recent;
  }
  return result;
}

/** The engine accepts qualified canonical evidence, never legacy numeric maps alone. */
export function isQualifiedPerformance(exercise: Exercise, performance?: ExercisePerformance): performance is ExercisePerformance {
  const evidence = performance?.evidence;
  const profile = getExerciseLoadingProfile(exercise);
  return !!performance && !!evidence && evidence.source === PERFORMANCE_HISTORY_SOURCE &&
    evidence.status === 'qualified' && Array.isArray(evidence.reasons) && evidence.reasons.length === 0 &&
    performance.exerciseId === exercise.id && performance.sessionComplete === true &&
    !!evidence.sessionId && !!evidence.itemId && Number.isFinite(Date.parse(performance.date)) &&
    evidence.loadUnit === 'kg' && evidence.loadDisplayMode === profile.loadDisplayMode &&
    evidence.prescriptionType === 'reps' && profile.prescriptionType === 'reps' &&
    profile.loadDisplayMode !== 'assisted_bodyweight' && profile.loadDisplayMode !== 'unspecified' &&
    Array.isArray(performance.sets) && Array.isArray(evidence.plannedSetIndices) && validSets(performance.sets) && performance.plannedSetCount === performance.sets.length &&
    evidence.plannedSetIndices.length === performance.sets.length &&
    new Set(evidence.plannedSetIndices).size === performance.sets.length &&
    performance.sets.every(set => evidence.plannedSetIndices.includes(set.setIndex) && set.weight === performance.sets[0].weight &&
      (profile.loadDisplayMode !== 'bodyweight' || set.weight === 0) &&
      (set.weight > 0 || ['bodyweight', 'added_bodyweight'].includes(profile.loadDisplayMode)));
}
