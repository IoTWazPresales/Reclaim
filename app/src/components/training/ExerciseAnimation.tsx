/**
 * Animated exercise figure. The frames come from lib/training/exerciseMotion as path
 * strings; each is recorded once as a Skia picture and played on the UI thread, so a
 * running rep does no work in JS.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { AppState, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import {
  Canvas, Group, PaintStyle, Picture, Skia, StrokeCap, StrokeJoin, type SkPaint, type SkPicture,
} from '@shopify/react-native-skia';
import { cancelAnimation, Easing, ReduceMotion, useDerivedValue, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { logger } from '@/lib/logger';
import { getExerciseById } from '@/lib/training/engine';
import { exerciseFrames, FRAME_SIZE, type ExerciseFrames, type Op, type Palette, type Tone } from '@/lib/training/exerciseMotion';
import { FIGURE_DARK, FIGURE_LIGHT } from '@/lib/training/exerciseMotion/palette';
import { loopMs, stepAt, type Playback } from '@/lib/training/exerciseMotion/playback';

const FRAMES_PER_TICK = 2;
const CACHE_LIMIT = 8;
type Recorded = { pictures: SkPicture[]; playback: Playback };
/** Finished recordings, most recently used last. */
const cache = new Map<string, Recorded>();

function remember(key: string, value: Recorded): void {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
}

function painter(palette: Palette): (ops: Op[]) => SkPicture {
  const fills = new Map<Tone, SkPaint>();
  const strokes = new Map<Tone, SkPaint>();
  const paintFor = (op: Op): SkPaint => {
    const store = op.stroke ? strokes : fills;
    let paint = store.get(op.tone);
    if (!paint) {
      paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setColor(Skia.Color(palette[op.tone]));
      if (op.stroke) {
        paint.setStyle(PaintStyle.Stroke);
        paint.setStrokeJoin(StrokeJoin.Round);
        paint.setStrokeCap(StrokeCap.Round);
      }
      store.set(op.tone, paint);
    }
    if (op.stroke) paint.setStrokeWidth(op.stroke);
    paint.setAlphaf(op.opacity ?? 1);
    return paint;
  };
  return (ops) => {
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, FRAME_SIZE, FRAME_SIZE));
    for (const op of ops) {
      const path = Skia.Path.MakeFromSVGString(op.d);
      if (path) canvas.drawPath(path, paintFor(op));
    }
    return recorder.finishRecordingAsPicture();
  };
}

type Props = { exerciseId: string; exerciseName?: string | null; size: number; /** Shown if the figure cannot be drawn. */ fallback: React.ReactElement };

export default function ExerciseAnimation({ exerciseId, exerciseName, size, fallback }: Props) {
  const dark = useTheme().dark;
  const reduceMotion = useReducedMotion();
  const key = `${exerciseId}:${dark ? 'd' : 'l'}`;
  const phase = useSharedValue(0);

  // The first frame is drawn at once; the rest follow a few per refresh.
  const first = useMemo(() => {
    const ready = cache.get(key);
    if (ready) return { ready, source: null, record: null, still: ready.pictures[0] };
    try {
      const exercise = getExerciseById(exerciseId);
      const source: ExerciseFrames | null = exercise ? exerciseFrames(exerciseId, exercise.musclesPrimary, exercise.musclesSecondary) : null;
      if (!source) return null;
      const record = painter(dark ? FIGURE_DARK : FIGURE_LIGHT);
      return { ready: null, source, record, still: record(source.frame(0)) };
    } catch (err) {
      logger.warn('[EXERCISE_ANIMATION] figure failed, using the position guide', { exerciseId, err });
      return null;
    }
  }, [key, exerciseId, dark]);

  const [loaded, setLoaded] = useState<{ key: string; value: Recorded } | null>(null);
  const recorded = first?.ready ?? (loaded?.key === key ? loaded.value : null);

  useEffect(() => {
    if (!first || first.ready) return undefined;
    const { source, record } = first;
    if (!source || !record) return undefined;
    const pictures: SkPicture[] = [first.still];
    let handle = 0;
    const tick = () => {
      try {
        for (let i = 0; i < FRAMES_PER_TICK && pictures.length < source.count; i += 1) pictures.push(record(source.frame(pictures.length)));
      } catch (err) {
        logger.warn('[EXERCISE_ANIMATION] recording stopped, showing the first frame', { exerciseId, err });
        return;
      }
      if (pictures.length < source.count) {
        handle = requestAnimationFrame(tick);
        return;
      }
      const { count, play, lowersFirst, cycleMs } = source;
      const value: Recorded = { pictures, playback: { count, play, lowersFirst, cycleMs } };
      remember(key, value);
      setLoaded({ key, value });
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [first, key, exerciseId]);

  useEffect(() => {
    if (!recorded) return undefined;
    const start = () => {
      cancelAnimation(phase);
      phase.value = 0;
      if (reduceMotion) return;
      phase.value = withRepeat(
        withTiming(1, { duration: loopMs(recorded.playback), easing: Easing.linear, reduceMotion: ReduceMotion.Never }),
        -1, false, undefined, ReduceMotion.Never,
      );
    };
    start();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
      else cancelAnimation(phase);
    });
    return () => {
      subscription.remove();
      cancelAnimation(phase);
    };
  }, [recorded, reduceMotion, phase]);

  const still = first?.still ?? null;
  const pictures = recorded?.pictures ?? null;
  const playback = recorded?.playback ?? null;
  const picture = useDerivedValue<SkPicture>(() => {
    if (!pictures || !playback) return still as SkPicture;
    // Reduced motion shows the end of the stroke, the more telling position.
    return pictures[reduceMotion ? playback.count - 1 : stepAt(phase.value, playback)];
  }, [pictures, playback, still, reduceMotion]);

  if (!first) return fallback;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${exerciseName?.trim() || 'Exercise'} demonstration`}
      style={{ width: size, height: size }}
    >
      <Canvas style={{ width: size, height: size }} pointerEvents="none">
        <Group transform={[{ scale: size / FRAME_SIZE }]}>
          <Picture picture={picture} />
        </Group>
      </Canvas>
    </View>
  );
}
