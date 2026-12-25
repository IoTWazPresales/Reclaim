/** A picture of a finished workout, drawn on the phone and handed to the share sheet. Nothing is uploaded. */
import { Skia, matchFont, type SkCanvas, type SkImage } from '@shopify/react-native-skia';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';
import { logger } from '@/lib/logger';
import { formatVolume } from '@/components/training/uiFormat';
import { BACK_MUSCLES, BODY_BASE, BODY_WIDTH, FRONT_MUSCLES } from './bodyShapes';
import { regionProgress, type RegionSets } from './muscleMap';
import { describeBest, type PersonalBest } from './trainingRecords';

export type WorkoutCard = {
  label: string; startedAt: string; minutes: number; sets: number; volumeKg: number;
  bests: PersonalBest[];
  /** Sets of this workout per region, as `done`; regions without work stay plain. */
  regions: RegionSets[];
};

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
const INK = '#EAF2F6';
const SOFT = '#9FB3C1';
const TEAL = '#74D9D9';
const MAX_BESTS = 3;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export function shareText(card: WorkoutCard): string {
  const lines = [`${card.label}, ${day(card.startedAt)}`, `${card.minutes} min, ${card.sets} sets, ${formatVolume(card.volumeKg)} lifted`];
  for (const best of card.bests.slice(0, MAX_BESTS)) lines.push(`Personal best: ${best.exerciseName}, ${describeBest(best)}`);
  return [...lines, 'Tracked with Reclaim'].join('\n');
}

export function drawWorkoutCard(canvas: SkCanvas, card: WorkoutCard, fontOf: (size: number, bold: boolean) => ReturnType<typeof matchFont>): void {
  const fill = (color: string, alpha = 1) => {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(color));
    paint.setAlphaf(alpha);
    return paint;
  };
  const text = (value: string, x: number, y: number, size: number, bold: boolean, color: string, maxWidth = CARD_WIDTH - 160) => {
    let font = fontOf(size, bold);
    for (let smaller = size; font.getTextWidth(value) > maxWidth && smaller > 24; smaller -= 4) font = fontOf(smaller - 4, bold);
    canvas.drawText(value, x, y, fill(color), font);
  };
  canvas.drawRect(Skia.XYWHRect(0, 0, CARD_WIDTH, CARD_HEIGHT), fill('#0B1220'));
  text(card.label, 80, 150, 72, true, INK);
  text(day(card.startedAt), 80, 210, 38, false, SOFT);

  ([[String(card.minutes), 'minutes'], [String(card.sets), 'sets'], [formatVolume(card.volumeKg), 'lifted']] as const).forEach(([value, caption], index) => {
    const x = [80, 340, 560][index];
    text(value, x, 350, 76, true, TEAL, index === 2 ? 440 : 220);
    text(caption, x, 400, 34, false, SOFT);
  });

  const byRegion = new Map(card.regions.map((entry) => [entry.region, entry]));
  const scale = 2.75;
  ([[FRONT_MUSCLES, 215], [BACK_MUSCLES, 215 + BODY_WIDTH * scale + 100]] as const).forEach(([muscles, left]) => {
    canvas.save();
    canvas.translate(left, 455);
    canvas.scale(scale, scale);
    for (const path of BODY_BASE) {
      const shape = Skia.Path.MakeFromSVGString(path);
      if (shape) canvas.drawPath(shape, fill('#26364A'));
    }
    for (const { region, path } of muscles) {
      const shape = Skia.Path.MakeFromSVGString(path);
      const worked = regionProgress(byRegion.get(region) ?? { done: 0, planned: 0 }) > 0;
      if (shape) canvas.drawPath(shape, worked ? fill(TEAL) : fill('#101B2C', 0.6));
    }
    canvas.restore();
  });

  const bests = card.bests.slice(0, MAX_BESTS);
  bests.forEach((best, index) => {
    text(`${best.exerciseName}: ${describeBest(best)}`, 80, 1160 + index * 52 - Math.max(0, bests.length - 2) * 32, 38, false, INK);
  });
  if (bests.length) text(bests.length === 1 ? 'Personal best' : 'Personal bests', 80, 1100 - Math.max(0, bests.length - 2) * 32, 34, true, TEAL);
  text('Reclaim', 80, 1300, 34, true, SOFT);
}

function renderCard(card: WorkoutCard): SkImage | null {
  const surface = Skia.Surface.MakeOffscreen(CARD_WIDTH, CARD_HEIGHT) ?? Skia.Surface.Make(CARD_WIDTH, CARD_HEIGHT);
  if (!surface) return null;
  drawWorkoutCard(surface.getCanvas(), card, (fontSize, bold) => matchFont({ fontFamily: 'sans-serif', fontSize, fontWeight: bold ? 'bold' : 'normal' }));
  surface.flush();
  // An offscreen surface lives on the graphics card; the picture has to be copied out before encoding.
  return surface.makeImageSnapshot().makeNonTextureImage();
}

/** Shares the picture, or the same facts as text when the phone cannot make or share one. */
export async function shareWorkout(card: WorkoutCard): Promise<void> {
  try {
    const image = renderCard(card);
    if (image && FileSystem.cacheDirectory && (await Sharing.isAvailableAsync())) {
      const uri = `${FileSystem.cacheDirectory}reclaim-workout.png`;
      await FileSystem.writeAsStringAsync(uri, image.encodeToBase64(), { encoding: FileSystem.EncodingType.Base64 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share workout' });
      return;
    }
  } catch (e) {
    logger.warn('[SHARE_WORKOUT] picture not made, sharing text', e);
  }
  await Share.share({ message: shareText(card) });
}
