/**
 * Test-only fixture (N-0078): the operator's logged sessions of 7 to 22 December 2026, read-only
 * from training_session_items on 2026-12-24. ended_at is the last logged set for the sessions that
 * were left open, as repaired. 21 and 22 December are open in the source and are passed as an option.
 */
import { prescriptionContext } from '../../progression';
import type { PerformanceHistoryItem } from '../../performanceHistory';
import type { ExposureRole } from '../../weeklyProgrammeTypes';

/** Saved profile of the active programme (baselines predate every row below). */
export const DECEMBER_BASELINES = { squat: 105, deadlift: 116.66666666666667, barbell_row: 87.5, overhead_press: 93.33333333333334, barbell_bench_press: 122.50000000000001 };
export const DECEMBER_BASELINE_AT = '2026-11-05T16:18:28.709Z';

type Range = [number, number];
const STRENGTH: Range = [3, 6], HEAVY: Range = [6, 12], MID: Range = [7, 12], HIGH: Range = [9, 16];
/** exercise, sets x load x reps ("?" = load confirmation asked), range, logged "kg x reps[@rpe] time", exposure, adjusted. */
type Row = [exercise: string, planned: string, range: Range, logged: string, exposure?: ExposureRole, adjusted?: true];
type Session = { id: string; day: string; start: string; end: string; rows: Row[] };

const SESSIONS: Session[] = [
  { id: 'dec07', day: '2026-12-07', start: '16:21:59', end: '18:31:22', rows: [
    ['barbell_bench_press', '4x97.5x5', STRENGTH, '100x5 16:26:07, 105x5 16:31:06, 105x5 16:35:58, 105x5 16:42:59', 'strength'],
    ['barbell_row', '4x70x6', STRENGTH, '70x6 16:46:53, 70x6 16:48:45, 70x6 16:51:38, 70x6 16:55:16', 'strength'],
    ['lat_pulldown', '3x75x10', MID, '75x10 16:58:17, 75x10 17:01:04, 75x10 17:03:40'],
    ['close_grip_bench_press', '2x?x14', HIGH, '60x14 17:12:53, 60x14 17:16:54'],
    ['lateral_raises', '3x13x14', HIGH, '13x14 17:19:00, 13x14 17:20:55, 13x14 17:24:28'],
    ['barbell_curl', '3x20x13', HIGH, '20x13 17:29:24, 20x13 17:31:26, 20x13 17:36:58'],
    ['cable_crunch', '3x?x12', HIGH, ''],
  ] },
  { id: 'dec08', day: '2026-12-08', start: '16:33:03', end: '17:09:14', rows: [
    ['squat', '4x85x6', STRENGTH, '', 'strength'],
    ['romanian_deadlift', '4x?x8', HEAVY, '', 'hypertrophy'],
    ['hack_squat', '3x?x9', MID, '30x9 16:47:51, 50x9 16:51:55, 70x9 16:57:16'],
    ['hip_abduction', '3x?x9', MID, '45x9 17:04:55, 55x9 17:06:55, 55x9 17:09:14'],
    ['calf_raises', '3x?x12', HIGH, '105x12 16:39:32, 105x12 16:41:08, 105x12 16:42:41'],
  ] },
  { id: 'dec10', day: '2026-12-10', start: '16:29:38', end: '17:36:06', rows: [
    ['overhead_press', '4x77.5x5', STRENGTH, '77.5x5 17:00:50, 77.5x5 17:04:27, 77.5x5 17:07:42, 77.5x5 17:10:57', 'strength'],
    ['barbell_bench_press', '4x90x8', HEAVY, '90x8 16:35:57, 100x8 16:41:23, 105x8@9 16:47:02, 100x8 16:58:38', 'hypertrophy', true],
    ['cable_chest_flyes', '2x15x15', HIGH, '15x15@10 17:15:37, 12.5x15 17:19:18', undefined, true],
    ['lateral_raises', '3x13x15', HIGH, '13x15 17:21:28, 13x15 17:24:08, 13x15 17:26:37'],
    ['tricep_pushdown', '3x40x15', HIGH, '40x15@10 17:28:56, 35x15@10 17:32:08, 32.5x13 17:36:06', undefined, true],
    ['face_pulls', '3x10x13', HIGH, ''],
    ['pallof_press', '3x5x9', HIGH, ''],
  ] },
  { id: 'dec14', day: '2026-12-14', start: '16:55:51', end: '17:44:03', rows: [
    ['barbell_bench_press', '4x97.5x5', STRENGTH, '100x5 17:02:38, 100x5 17:06:22, 110x5@8 17:10:05, 110x5@9 17:15:40', 'strength'],
    ['barbell_row', '4x70x5', STRENGTH, '', 'strength'],
    ['lat_pulldown', '3x?x9', MID, '75x9 17:17:41, 75x9 17:20:01, 75x9 17:22:46'],
    ['cable_chest_flyes', '2x15x15', HIGH, '15x15 17:26:22, 15x15 17:28:36'],
    ['lateral_raises', '3x?x12', HIGH, '12x12 17:30:29, 12x12@10 17:32:47, 10x12 17:35:48'],
    ['barbell_curl', '3x25x12', HIGH, '25x12 17:37:39, 30x12@9 17:39:44, 25x11 17:42:24', undefined, true],
    ['cable_crunch', '3x?x12', HIGH, '50x12 17:44:03'],
  ] },
  { id: 'dec15', day: '2026-12-15', start: '17:21:53', end: '18:06:36', rows: [
    ['pull_ups', '4x0x9', HEAVY, '0x9 17:22:46, 0x9 17:24:53, 0x8 17:28:14, 0x6 17:30:31', 'hypertrophy'],
    ['t_bar_row', '3x45x7', MID, '45x7 17:33:38, 50x7 17:35:29, 55x7 17:42:40'],
    ['dumbbell_curl', '3x15x15', HIGH, '14x15 17:44:14, 14x15@10 17:46:58, 12x13 17:50:08', undefined, true],
    ['rear_delt_flyes', '3x8x15', HIGH, '8x15 17:52:29, 8x15 17:55:30, 8x15 17:59:15'],
    ['shrugs', '3x16x14', HIGH, '20x14 18:00:31, 20x14 18:02:05, 20x14 18:03:33'],
    ['hanging_leg_raise', '3x0x11', HIGH, '0x11 18:04:42, 0x11 18:06:36'],
  ] },
  { id: 'dec17', day: '2026-12-17', start: '16:37:34', end: '17:53:00', rows: [
    ['overhead_press', '4x75x5', STRENGTH, '75x5 17:04:44, 75x5 17:07:54, 75x5 17:11:34, 75x5 17:16:27', 'strength'],
    ['barbell_bench_press', '4x90x8', HEAVY, '90x8 16:40:44, 90x8 16:44:36, 90x8 17:01:41, 90x8 17:01:48', 'hypertrophy'],
    ['close_grip_bench_press', '2x60x14', HIGH, '60x14 17:19:57, 60x14 17:24:16'],
    ['lateral_raises', '3x?x12', HIGH, '10x12 17:26:36, 12x12 17:28:27, 12x12 17:32:29'],
    ['tricep_pushdown', '3x40x12', HIGH, '40x12 17:35:37, 40x12 17:39:33, 35x12 17:41:03'],
    ['face_pulls', '3x10x13', HIGH, '10x13 17:43:32, 10x13 17:45:09, 10x13 17:46:43'],
    ['pallof_press', '3x?x12', HIGH, '12.5x12 17:48:46'],
  ] },
  { id: 'dec21', day: '2026-12-21', start: '16:31:00', end: '17:40:00', rows: [
    ['barbell_bench_press', '4x97.5x5', STRENGTH, '100x5 16:36:30, 105x5 16:39:58, 110x5 16:44:02, 115x5 16:51:40', 'strength'],
    ['barbell_row', '4x70x5', STRENGTH, '70x5 16:58:18, 70x5 17:00:16, 70x5 17:02:21, 70x5 17:06:38', 'strength'],
    ['lat_pulldown', '3x75x9', MID, '75x9 17:11:45, 75x9 17:13:50, 75x9 17:16:04'],
    ['dumbbell_flyes', '2x26x14', HIGH, '26x14 17:20:10, 26x14 17:25:04'],
    ['lateral_raises', '3x?x12', HIGH, '10x12 17:26:54, 10x12 17:28:55, 10x12 17:30:47'],
    ['barbell_curl', '3x25x12', HIGH, '25x12 17:32:13, 25x12 17:34:02, 25x12 17:36:04'],
    ['cable_crunch', '3x?x12', HIGH, '20x12 17:38:12, 20x12 17:40:00'],
  ] },
  { id: 'dec22', day: '2026-12-22', start: '16:57:03', end: '17:35:19', rows: [
    ['pull_ups', '4x0x9', HEAVY, '0x9 16:57:53, 0x9 17:00:18, 0x9 17:02:48, 0x9 17:05:11', 'hypertrophy'],
    ['t_bar_row', '3x45x7', MID, '50x7 17:06:37, 45x7 17:08:51, 45x7 17:11:21'],
    ['dumbbell_curl', '3x15x15', HIGH, '14x15 17:13:27, 15x15 17:16:01, 15x15 17:19:48'],
    ['rear_delt_flyes', '3x8x16', HIGH, '8x16 17:21:37, 8x16 17:24:02, 8x16 17:26:51'],
    ['shrugs', '3x16x14', HIGH, '16x14 17:28:32, 16x14 17:30:01, 16x14 17:31:41'],
    ['hanging_leg_raise', '3x0x11', HIGH, '0x11 17:33:31, 0x11 17:35:19'],
  ] },
];

export function decemberItems(options: { openSessions?: string[] } = {}): PerformanceHistoryItem[] {
  return SESSIONS.flatMap((session) => session.rows.map(([exercise, planned, range, logged, exposure, adjusted], index) => {
    const [count, load, reps] = planned.split('x');
    return {
      id: `${session.id}_item_${index}`, session_id: session.id, exercise_id: exercise, skipped: false,
      planned: {
        sets: Array.from({ length: Number(count) }, (_, i) => ({
          setIndex: i + 1, targetReps: Number(reps), suggestedWeight: load === '?' ? 0 : Number(load), restSeconds: 120,
          ...(load === '?' ? { loadRequiresConfirmation: true } : {}),
        })),
        decisionTrace: { prescriptionContext: prescriptionContext(range, exposure) },
      },
      performed: logged ? { sets: logged.split(', ').map((entry, i) => {
        const [, weight, done, rpe, at] = /^([\d.]+)x(\d+)(?:@(\d+))? (\S+)$/.exec(entry)!;
        return { setIndex: i + 1, weight: Number(weight), reps: Number(done), ...(rpe ? { rpe: Number(rpe) } : {}), completedAt: `${session.day}T${at}Z` };
      }) } : null,
      autoregulation_adjustments: adjusted ? { '2': { weight: 1, reps: 1 } } : {},
      training_sessions: {
        started_at: `${session.day}T${session.start}Z`,
        ended_at: options.openSessions?.includes(session.id) ? null : `${session.day}T${session.end}Z`,
      },
    };
  }));
}
