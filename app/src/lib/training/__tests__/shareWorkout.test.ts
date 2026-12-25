import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ surface: vi.fn(), write: vi.fn(async () => undefined), shareFile: vi.fn(async () => undefined), available: vi.fn(async () => true), shareText: vi.fn(async () => ({})) }));
vi.mock('react-native', () => ({ Share: { share: mocks.shareText } }));
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/', writeAsStringAsync: mocks.write, EncodingType: { Base64: 'base64' } }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: mocks.available, shareAsync: mocks.shareFile }));
vi.mock('@shopify/react-native-skia', () => {
  const paint = () => ({ setAntiAlias: vi.fn(), setColor: vi.fn(), setAlphaf: vi.fn() });
  return {
    Skia: { Paint: paint, Color: (value: string) => value, XYWHRect: () => ({}), Path: { MakeFromSVGString: () => ({}) }, Surface: { MakeOffscreen: mocks.surface, Make: mocks.surface } },
    matchFont: () => ({ getTextWidth: () => 100 }),
  };
});
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }));

import { shareText, shareWorkout, type WorkoutCard } from '../shareWorkout';

const card: WorkoutCard = {
  label: 'Push', startedAt: '2026-12-21T17:00:00', minutes: 62, sets: 18, volumeKg: 7255,
  bests: [{ exerciseId: 'barbell_bench_press', exerciseName: 'Barbell Bench Press', sessionId: 's', date: '2026-12-21', kind: 'weight', weight: 115, reps: 5, previous: { weight: 105, reps: 8 } }],
  regions: [],
};
const canvas = new Proxy({}, { get: () => vi.fn() });

describe('shareWorkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.available.mockResolvedValue(true);
    mocks.surface.mockReturnValue({ getCanvas: () => canvas, flush: vi.fn(), makeImageSnapshot: () => ({ makeNonTextureImage: () => ({ encodeToBase64: () => 'PNG' }) }) });
  });

  it('writes the picture and opens the share sheet', async () => {
    await shareWorkout(card);
    expect(mocks.write).toHaveBeenCalledWith('file:///cache/reclaim-workout.png', 'PNG', { encoding: 'base64' });
    expect(mocks.shareFile).toHaveBeenCalledTimes(1);
    expect(mocks.shareText).not.toHaveBeenCalled();
  });

  it('shares text when no picture can be made', async () => {
    mocks.surface.mockReturnValue(null);
    await shareWorkout(card);
    expect(mocks.shareText).toHaveBeenCalledWith({ message: shareText(card) });
  });

  it('shares text when the picture cannot be saved', async () => {
    mocks.write.mockRejectedValueOnce(new Error('disk full'));
    await shareWorkout(card);
    expect(mocks.shareText).toHaveBeenCalledTimes(1);
  });

  it('says what was done', () => {
    expect(shareText(card)).toContain('62 min, 18 sets, 7 255 kg lifted');
    expect(shareText(card)).toContain('Personal best: Barbell Bench Press');
  });
});
