/** Front and back figure coloured by this week's sets, with the numbers in words. */
import React from 'react';
import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import Svg, { G, Path } from 'react-native-svg';
import { useAppTheme } from '@/theme';
import { BACK_MUSCLES, BODY_BASE, BODY_HEIGHT, BODY_WIDTH, FRONT_MUSCLES } from '@/lib/training/bodyShapes';
import { REGION_LABELS, regionProgress, regionsBehind, type BodyRegion, type RegionSets } from '@/lib/training/muscleMap';

/** Steps, not a gradient: untouched, started, well on the way, done. */
export function progressOpacity(progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  return progress < 0.5 ? 0.35 : 0.65;
}

export default function MuscleMap({ map, height = 210 }: { map: RegionSets[]; height?: number }) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  const byRegion = new Map(map.map((entry) => [entry.region, entry]));
  const behind = regionsBehind(map);
  const anyPlanned = map.some((entry) => entry.planned > 0);
  const anyDone = map.some((entry) => entry.done > 0);
  const figure = (muscles: Array<{ region: BodyRegion; path: string }>, x: number) => (
    <G x={x}>
      {BODY_BASE.map((path, index) => (
        <Path key={`base-${index}`} d={path} fill={theme.colors.onSurfaceVariant} fillOpacity={0.28} />
      ))}
      {muscles.map(({ region, path }, index) => {
        const opacity = progressOpacity(regionProgress(byRegion.get(region) ?? { done: 0, planned: 0 }));
        return (
          <Path
            key={`${region}-${index}`}
            d={path}
            fill={opacity ? theme.colors.primary : theme.colors.surface}
            fillOpacity={opacity || 0.55}
          />
        );
      })}
    </G>
  );
  const summary = behind.length
    ? `Still to do: ${behind.map((entry) => `${REGION_LABELS[entry.region]} ${entry.done} of ${entry.planned}`).join(', ')}`
    : anyPlanned ? 'Every muscle has had its planned sets this week.' : 'Nothing planned for this week yet.';
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Muscles trained this week. ${summary}`}>
      <Svg width="100%" height={height} viewBox={`0 0 ${BODY_WIDTH * 2 + 20} ${BODY_HEIGHT}`}>
        {figure(FRONT_MUSCLES, 0)}
        {figure(BACK_MUSCLES, BODY_WIDTH + 20)}
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: appTheme.spacing.md, marginTop: appTheme.spacing.sm }}>
        {([['Started', 0.35], ['Over half', 0.65], ['Done', 1]] as const).map(([label, opacity]) => (
          <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary, opacity }} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{label}</Text>
          </View>
        ))}
      </View>
      {behind.length ? (
        <View style={{ marginTop: appTheme.spacing.md }}>
          <Text variant="labelLarge" style={{ color: theme.colors.onSurface }}>{anyDone ? 'Still to do this week' : 'Planned this week'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: appTheme.spacing.xs }}>
            {behind.map((entry) => (
              <View key={entry.region} style={{ width: '50%', flexDirection: 'row', justifyContent: 'space-between', paddingRight: appTheme.spacing.lg, paddingVertical: 2 }}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurface }}>{REGION_LABELS[entry.region]}</Text>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }}>{`${entry.done} of ${entry.planned}`}</Text>
              </View>
            ))}
          </View>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: appTheme.spacing.xs }}>Sets done out of sets planned.</Text>
        </View>
      ) : (
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginTop: appTheme.spacing.md, textAlign: 'center' }}>{summary}</Text>
      )}
    </View>
  );
}
