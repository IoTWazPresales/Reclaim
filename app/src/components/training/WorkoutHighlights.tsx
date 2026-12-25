/** Personal bests of one workout and the button to share it. */
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { useLoggedLifts } from '@/hooks/useLoggedLifts';
import type { TrainingSessionItemRow } from '@/lib/api';
import { getExerciseById } from '@/lib/training/engine';
import { weeklyMuscleMap } from '@/lib/training/muscleMap';
import { shareWorkout } from '@/lib/training/shareWorkout';
import { describeBest, personalBests, type LoggedLift } from '@/lib/training/trainingRecords';
import { logger } from '@/lib/logger';
import { useAppTheme } from '@/theme';

type Props = { sessionId: string; label: string; startedAt: string; minutes: number; items: TrainingSessionItemRow[] };

export default function WorkoutHighlights({ sessionId, label, startedAt, minutes, items }: Props) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  const { data: saved } = useLoggedLifts();
  const [sharing, setSharing] = useState(false);
  // This workout comes from the screen: the saved history may not have its last sets yet.
  const own = useMemo(() => items.flatMap((item): LoggedLift[] => {
    const sets = (item.performed?.sets ?? []).filter((set) => set.reps > 0) as LoggedLift['sets'];
    return sets.length ? [{ sessionId, exerciseId: item.exercise_id, startedAt, sets }] : [];
  }), [items, sessionId, startedAt]);
  const bests = useMemo(
    () => (saved ? personalBests([...saved.filter((lift) => lift.sessionId !== sessionId), ...own], getExerciseById).filter((best) => best.sessionId === sessionId) : []),
    [saved, own, sessionId],
  );
  if (!own.length) return null;

  const share = async () => {
    setSharing(true);
    try {
      const at = Date.parse(startedAt);
      await shareWorkout({
        label, startedAt, minutes, bests,
        sets: own.reduce((sum, lift) => sum + lift.sets.length, 0),
        volumeKg: own.reduce((sum, lift) => sum + lift.sets.reduce((total, set) => total + set.weight * set.reps, 0), 0),
        regions: weeklyMuscleMap({ plans: [], lifts: own, weekStartMs: at, weekEndMs: at, getExercise: getExerciseById }),
      });
    } catch (e) {
      logger.warn('[SHARE_WORKOUT] not shared', e);
    } finally {
      setSharing(false);
    }
  };
  return (
    <View>
      {bests.length ? (
        <View style={{ marginTop: appTheme.spacing.sm }}>
          <Text variant="labelLarge" style={{ color: theme.colors.primary }}>{bests.length === 1 ? 'Personal best' : `${bests.length} personal bests`}</Text>
          {bests.map((best) => (
            <View key={best.exerciseId} style={{ marginTop: appTheme.spacing.xs }}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurface, fontWeight: '600' }}>{best.exerciseName}</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{describeBest(best)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Button mode="text" icon="share-variant" compact loading={sharing} disabled={sharing} onPress={() => void share()} style={{ alignSelf: 'flex-start', marginVertical: appTheme.spacing.sm }}>
        Share workout
      </Button>
    </View>
  );
}
