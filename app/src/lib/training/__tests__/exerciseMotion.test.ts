import { describe, expect, it } from 'vitest';
import catalog from '@/lib/training/catalog/exercises.v1.json';
import { animatedExerciseIds, exerciseFrames, FRAME_SIZE, motionFor } from '@/lib/training/exerciseMotion';
import { MOTIONS } from '@/lib/training/exerciseMotion/motions';
import { loopMs, stepAt, type Playback } from '@/lib/training/exerciseMotion/playback';
import { len, solveSkeleton, sub, type Vec } from '@/lib/training/exerciseMotion/rig';

type Entry = { id: string; musclesPrimary: string[]; musclesSecondary: string[]; equipment: string[]; equipmentAll?: string[] };
const byId = new Map((catalog as Entry[]).map((e) => [e.id, e]));
const steps = Array.from({ length: 41 }, (_, i) => i / 40);

describe('exercise motions', () => {
  it('only animate real catalogue exercises, and cover the common lifts', () => {
    expect(animatedExerciseIds().filter((id) => !byId.has(id))).toEqual([]);
    for (const id of ['barbell_bench_press', 'barbell_row', 'overhead_press', 'squat', 'deadlift', 'romanian_deadlift', 'pull_ups', 'lat_pulldown', 'barbell_curl', 'dumbbell_curl', 'lateral_raises', 'face_pulls', 'cable_crunch', 'hanging_leg_raise', 't_bar_row', 'shrugs', 'pallof_press']) {
      expect(motionFor(id), id).not.toBeNull();
    }
    expect(motionFor('running')).toBeNull();
    expect(motionFor('constructor')).toBeNull();
  });

  it.each(animatedExerciseIds())('%s: hands and feet reach their targets, stay off the floor and move smoothly', (id) => {
    const motion = MOTIONS[id];
    let previous: Vec[] | null = null;
    for (const t of motion.steps ? Array.from({ length: motion.steps + 1 }, (_, i) => i / motion.steps!) : steps) {
      const sk = solveSkeleton(motion.pose(t));
      for (const limb of [sk.arm.R, sk.arm.L, sk.leg.R, sk.leg.L]) expect(limb.stretch, `t=${t}`).toBeLessThan(1.03);
      const joints: Vec[] = [sk.arm.R.joint, sk.arm.R.end, sk.arm.L.joint, sk.arm.L.end, sk.leg.R.joint, sk.leg.R.end, sk.leg.L.joint, sk.leg.L.end, sk.torso.head];
      for (const joint of joints) {
        expect(joint.every(Number.isFinite)).toBe(true);
        expect(joint[1], `t=${t}`).toBeGreaterThan(-0.03);
      }
      if (previous) joints.forEach((joint, i) => expect(len(sub(joint, previous![i])), `joint ${i} t=${t}`).toBeLessThan(0.15));
      previous = joints;
    }
  });

  it.each(animatedExerciseIds())('%s: drawn inside the frame, with a main muscle visible', (id) => {
    const entry = byId.get(id)!;
    const source = exerciseFrames(id, entry.musclesPrimary, entry.musclesSecondary, 9)!;
    const frames = Array.from({ length: source.count }, (_, i) => source.frame(i));
    expect(frames.flat().every((op) => !/NaN|Infinity|undefined/.test(op.d))).toBe(true);
    for (const op of frames.flat()) {
      const first = /^M(-?[\d.]+) (-?[\d.]+)/.exec(op.d)!;
      for (const n of [Number(first[1]), Number(first[2])]) {
        expect(n).toBeGreaterThan(-6);
        expect(n).toBeLessThan(FRAME_SIZE + 6);
      }
    }
    expect(frames.some((ops) => ops.some((op) => op.tone === 'primary' && (op.opacity ?? 1) > 0.5))).toBe(true);
  });

  it('shows the equipment the exercise uses', () => {
    const kinds = (id: string) => (MOTIONS[id].props?.(solveSkeleton(MOTIONS[id].pose(0)), 0) ?? []);
    // One bar spans both hands; dumbbells are two short pairs.
    const longRod = (id: string) => kinds(id).some((p) => p.kind === 'rod' && Math.abs(p.a[0] - p.b[0]) > 0.9);
    expect(longRod('barbell_curl')).toBe(true);
    expect(longRod('dumbbell_curl')).toBe(false);
    expect(kinds('dumbbell_curl').filter((p) => p.kind === 'disc')).toHaveLength(4);
    for (const e of catalog as Entry[]) {
      if (motionFor(e.id) && e.equipment.join() === 'cable_machine') expect(kinds(e.id).some((p) => p.kind === 'line'), e.id).toBe(true);
    }
  });
});

describe('playback', () => {
  const base: Playback = { count: 36, play: 'reps', lowersFirst: true, cycleMs: 1000 };
  it('goes out and back once per loop and joins up', () => {
    const seen = Array.from({ length: 400 }, (_, i) => stepAt(i / 400, base));
    expect(seen[0]).toBe(0);
    expect(Math.max(...seen)).toBe(35);
    expect(seen[399]).toBe(0);
    expect(Math.max(...seen.slice(1).map((s, i) => Math.abs(s - seen[i])))).toBeLessThanOrEqual(1);
  });
  it('lowers more slowly than it lifts', () => {
    const outShare = (p: Playback) => Array.from({ length: 1000 }, (_, i) => stepAt(i / 1000, p)).indexOf(35);
    expect(outShare(base)).toBeGreaterThan(outShare({ ...base, lowersFirst: false }));
    expect(loopMs(base)).toBe(loopMs({ ...base, lowersFirst: false }));
  });
  it('cycles run forward only and stay in range', () => {
    expect(stepAt(0.999, { ...base, play: 'cycle' })).toBe(35);
    expect(stepAt(1, { ...base, play: 'cycle' })).toBe(0);
  });
});
