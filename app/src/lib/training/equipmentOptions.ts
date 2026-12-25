/**
 * Equipment a user can tick in Training setup. Ids are catalogue tokens (exercises.v1.json);
 * equipmentOptions.test.ts fails when a catalogue token is neither offered nor listed as
 * deliberately left out, so an exercise can no longer be unreachable by accident.
 */
export type EquipmentOption = { id: string; label: string };
export type EquipmentGroup = { title: string; options: EquipmentOption[] };

export const EQUIPMENT_GROUPS: EquipmentGroup[] = [
  { title: 'Free weights', options: [
    { id: 'barbell', label: 'Barbell' }, { id: 'rack', label: 'Squat rack' }, { id: 'dumbbells', label: 'Dumbbells' },
    { id: 'kettlebells', label: 'Kettlebells' }, { id: 'ez_bar', label: 'EZ bar' }, { id: 'trap_bar', label: 'Trap bar' }, { id: 'landmine', label: 'Landmine' },
  ] },
  { title: 'Benches', options: [
    { id: 'bench', label: 'Flat bench' }, { id: 'incline_bench', label: 'Incline or adjustable bench' },
    { id: 'decline_bench', label: 'Decline bench' }, { id: 'preacher_bench', label: 'Preacher bench' },
  ] },
  { title: 'Leg machines', options: [
    { id: 'leg_press_machine', label: 'Leg press' }, { id: 'hack_squat_machine', label: 'Hack squat' },
    { id: 'leg_curl_machine', label: 'Leg curl' }, { id: 'leg_extension_machine', label: 'Leg extension' },
    { id: 'machine', label: 'Calf and hip machines' }, { id: 'ghr_machine', label: 'Glute-ham bench' },
  ] },
  { title: 'Upper-body machines', options: [
    { id: 'cable_machine', label: 'Cable machine' }, { id: 'chest_press_machine', label: 'Chest press machine' },
    { id: 't_bar_row_machine', label: 'T-bar row station' }, { id: 'smith_machine', label: 'Smith machine' },
    { id: 'pull_up_bar', label: 'Pull-up bar' }, { id: 'dip_station', label: 'Dip station' },
  ] },
  { title: 'Other', options: [
    { id: 'floor', label: 'Floor / space' }, { id: 'assistance_band', label: 'Resistance bands' }, { id: 'weight_belt', label: 'Dip belt' },
    { id: 'ab_wheel', label: 'Ab wheel' }, { id: 'box', label: 'Step or plyo box' }, { id: 'cardio', label: 'Cardio equipment' },
  ] },
];

export const EQUIPMENT_OPTIONS: EquipmentOption[] = EQUIPMENT_GROUPS.flatMap((group) => group.options);

/** What "Full gym" ticks: everything a typical commercial gym has. */
export const FULL_GYM_IDS: string[] = EQUIPMENT_OPTIONS.map((option) => option.id).filter((id) => id !== 'ghr_machine');

/** Options added on 2026-12-25. Profiles saved before then could not have ticked them. */
export const NEW_EQUIPMENT_IDS: readonly string[] = [
  'leg_curl_machine', 'leg_extension_machine', 'machine', 'ghr_machine', 'incline_bench', 'decline_bench', 'preacher_bench',
  'assistance_band', 'weight_belt', 'ab_wheel', 'box',
];

/** Catalogue tokens setup does not offer: conditioning and specialist kit the planner never schedules. */
export const EQUIPMENT_NOT_OFFERED: readonly string[] = [
  'assault_bike', 'bar', 'battle_ropes', 'bike', 'elliptical', 'jump_rope', 'medicine_ball', 'parallel_bars', 'rings', 'rope',
  'rowing_machine', 'sandbag', 'sled', 'sledgehammer', 'stair_climber', 'tire', 'treadmill', 'vertical_bar', 'yoke',
];

/** True when a saved full-gym profile predates the new options and has none of them. */
export function shouldOfferNewEquipment(saved: readonly string[]): boolean {
  const has = (id: string) => saved.includes(id);
  return (has('leg_press_machine') || has('hack_squat_machine') || has('cable_machine')) && !NEW_EQUIPMENT_IDS.some(has);
}
