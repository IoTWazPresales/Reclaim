/** Progress tab: muscles this week, strength per lift and personal bests, all from logged sets. */
import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ActivityIndicator, Button, Chip, Text, useTheme } from 'react-native-paper';
import { InformationalCard } from '@/components/ui';
import { FeatureCardHeader } from '@/components/ui/FeatureCardHeader';
import { getExerciseById } from '@/lib/training/engine';
import type { RegionSets } from '@/lib/training/muscleMap';
import { describeBest, liftTrends, personalBests, type LoggedLift } from '@/lib/training/trainingRecords';
import { useAppTheme } from '@/theme';
import MuscleMap from './MuscleMap';
import TrendChart from './TrendChart';

const BESTS_SHOWN = 6;

type Props = { lifts: LoggedLift[] | undefined; isLoading: boolean; isError: boolean; onRetry: () => void; muscleMap: RegionSets[] };

export default function TrainingProgressView({ lifts, isLoading, isError, onRetry, muscleMap }: Props) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  const trends = useMemo(() => liftTrends(lifts ?? [], getExerciseById), [lifts]);
  const bests = useMemo(() => personalBests(lifts ?? [], getExerciseById).reverse(), [lifts]);
  const [picked, setPicked] = useState<string | null>(null);
  const trend = trends.find((entry) => entry.exerciseId === picked) ?? trends[0];
  const muted = { color: theme.colors.onSurfaceVariant };

  if (isLoading) return <View style={{ paddingVertical: 32 }}><ActivityIndicator accessibilityLabel="Loading progress" /></View>;
  if (isError && !lifts) {
    return (
      <InformationalCard marginBottom={0}>
        <FeatureCardHeader icon="cloud-off-outline" title="Couldn't load your progress" />
        <Text style={[muted, { marginTop: appTheme.spacing.sm }]}>Check your connection and try again. Your workouts are safe.</Text>
        <Button mode="outlined" onPress={onRetry} style={{ marginTop: appTheme.spacing.md, alignSelf: 'flex-start' }}>Try again</Button>
      </InformationalCard>
    );
  }
  return (
    <View style={{ gap: appTheme.spacing.lg }}>
      <InformationalCard marginBottom={0}>
        <FeatureCardHeader icon="human" title="Muscles this week" />
        <View style={{ marginTop: appTheme.spacing.md }}><MuscleMap map={muscleMap} /></View>
      </InformationalCard>

      <InformationalCard marginBottom={0}>
        <FeatureCardHeader icon="chart-line" title="Strength" />
        {trend ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: appTheme.spacing.md }} contentContainerStyle={{ gap: appTheme.spacing.sm }}>
              {trends.map((entry) => (
                <Chip key={entry.exerciseId} selected={entry.exerciseId === trend.exerciseId} onPress={() => setPicked(entry.exerciseId)}>{entry.exerciseName}</Chip>
              ))}
            </ScrollView>
            <Text variant="headlineSmall" style={{ marginTop: appTheme.spacing.md, fontWeight: '700', color: theme.colors.onSurface }}>
              {trend.unit === 'kg' ? `${trend.best.value} kg` : `${trend.best.reps} reps`}
            </Text>
            <Text variant="bodyMedium" style={muted}>
              {trend.unit === 'kg' ? `Best estimated one-rep max, from ${trend.best.weight} kg × ${trend.best.reps}` : 'Most reps in one set'}
            </Text>
            {trend.points.length > 1 ? (
              <>
                <View style={{ marginTop: appTheme.spacing.md }}><TrendChart trend={trend} /></View>
                <Text variant="bodySmall" style={[muted, { marginTop: appTheme.spacing.sm }]}>
                  {trend.change === 0 ? 'Level with your first workouts.' : `${trend.change > 0 ? 'Up' : 'Down'} ${Math.abs(trend.change)} ${trend.unit} since your first workouts.`}
                  {trend.unit === 'kg' ? ' Lighter days are lower by design.' : ''}
                </Text>
              </>
            ) : (
              <Text variant="bodySmall" style={[muted, { marginTop: appTheme.spacing.sm }]}>Your line starts after the next workout with this exercise.</Text>
            )}
          </>
        ) : (
          <Text style={[muted, { marginTop: appTheme.spacing.sm }]}>Log a workout and every lift gets its own line here.</Text>
        )}
      </InformationalCard>

      <InformationalCard marginBottom={0}>
        <FeatureCardHeader icon="trophy-outline" title="Personal bests" />
        {bests.length ? bests.slice(0, BESTS_SHOWN).map((best) => (
          <View key={`${best.sessionId}:${best.exerciseId}`} style={{ marginTop: appTheme.spacing.md, flexDirection: 'row', justifyContent: 'space-between', gap: appTheme.spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text variant="titleSmall" style={{ color: theme.colors.onSurface, fontWeight: '600' }}>{best.exerciseName}</Text>
              <Text variant="bodySmall" style={muted}>{describeBest(best)}</Text>
            </View>
            <Text variant="bodySmall" style={muted}>{new Date(best.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</Text>
          </View>
        )) : (
          <Text style={[muted, { marginTop: appTheme.spacing.sm }]}>The first workout of a lift sets your mark. Beat it and it shows up here.</Text>
        )}
      </InformationalCard>
    </View>
  );
}
