/** One lift over time: a line with its first, best and latest values written on it. */
import React from 'react';
import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import type { LiftTrend } from '@/lib/training/trainingRecords';

const W = 320;
const H = 120;
const PAD = 10;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export default function TrendChart({ trend }: { trend: LiftTrend }) {
  const theme = useTheme();
  const { points, unit } = trend;
  const values = points.map((point) => point.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const span = high - low || 1;
  const [from, to] = [Date.parse(points[0].date), Date.parse(points[points.length - 1].date)];
  const x = (iso: string) => PAD + ((Date.parse(iso) - from) / (to - from || 1)) * (W - PAD * 2);
  const y = (value: number) => H - PAD - ((value - low) / span) * (H - PAD * 2);
  const muted = { color: theme.colors.onSurfaceVariant };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${trend.exerciseName}: from ${values[0]} to ${values[values.length - 1]} ${unit} over ${points.length} workouts, best ${high} ${unit}`}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 62, height: H, justifyContent: 'space-between', paddingVertical: 2 }}>
          <Text variant="bodySmall" style={muted}>{`${high}${unit === 'kg' ? ' kg' : ''}`}</Text>
          {high !== low ? <Text variant="bodySmall" style={muted}>{`${low}${unit === 'kg' ? ' kg' : ''}`}</Text> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            {[high, low].map((value, index) => (
              <Line key={index} x1={0} x2={W} y1={y(value)} y2={y(value)} stroke={theme.colors.outlineVariant} strokeWidth={1} />
            ))}
            <Polyline points={points.map((point) => `${x(point.date)},${y(point.value)}`).join(' ')} fill="none" stroke={theme.colors.primary} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {points.map((point) => (
              <Circle key={point.sessionId} cx={x(point.date)} cy={y(point.value)} r={point === trend.best ? 5 : 3} fill={theme.colors.primary} />
            ))}
          </Svg>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="bodySmall" style={muted}>{day(points[0].date)}</Text>
            {points.length > 1 ? <Text variant="bodySmall" style={muted}>{day(points[points.length - 1].date)}</Text> : null}
          </View>
        </View>
      </View>
    </View>
  );
}
