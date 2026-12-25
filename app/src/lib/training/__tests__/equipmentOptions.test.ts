import { describe, expect, it } from 'vitest';
import catalog from '../catalog/exercises.v1.json';
import { EQUIPMENT_NOT_OFFERED, EQUIPMENT_OPTIONS, FULL_GYM_IDS, NEW_EQUIPMENT_IDS, shouldOfferNewEquipment } from '../equipmentOptions';
import { denormalizeEquipmentId, normalizeEquipmentId } from '../setupMappings';
import { operatorPlan, OPERATOR_EQUIPMENT } from './fixtures/operatorProfile';

const offered = EQUIPMENT_OPTIONS.map((option) => option.id);
const canonical = (id: string) => ({ dumbbell: 'dumbbells', kettlebell: 'kettlebells' }[id] ?? id);
const tokens = new Set((catalog as Array<{ equipment?: string[]; equipmentAll?: string[]; equipmentAny?: string[] }>)
  .flatMap((exercise) => [...(exercise.equipment ?? []), ...(exercise.equipmentAll ?? []), ...(exercise.equipmentAny ?? [])]).map(canonical));

describe('setup equipment covers the catalogue', () => {
  it('every catalogue token is offered or deliberately left out, never both', () => {
    expect([...tokens].filter((id) => !offered.includes(id) && !EQUIPMENT_NOT_OFFERED.includes(id))).toEqual([]);
    expect(offered.filter((id) => EQUIPMENT_NOT_OFFERED.includes(id))).toEqual([]);
    expect(new Set(offered).size).toBe(offered.length);
  });
  it('every option survives saving and loading the profile', () => {
    for (const id of offered) expect(denormalizeEquipmentId(normalizeEquipmentId(id)!)).toBe(id);
  });
  it('a full gym plans the leg curl and leg extension', () => {
    const ids = Object.values(operatorPlan(5, { equipment: FULL_GYM_IDS }).weeks[0].days).flatMap((day) => day.allocation!.slots.map((slot) => slot.exerciseId));
    expect(ids).toEqual(expect.arrayContaining(['leg_curls', 'leg_extensions', 'incline_bench_press']));
  });
  it('asks existing gym users to re-check once, and nobody else', () => {
    expect(shouldOfferNewEquipment(OPERATOR_EQUIPMENT)).toBe(true);
    expect(shouldOfferNewEquipment([...OPERATOR_EQUIPMENT, 'leg_curl_machine'])).toBe(false);
    expect(shouldOfferNewEquipment(['dumbbells', 'floor'])).toBe(false);
    for (const id of NEW_EQUIPMENT_IDS) expect(offered).toContain(id);
  });
});
