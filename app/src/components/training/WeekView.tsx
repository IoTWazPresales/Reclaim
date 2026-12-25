/** The training days of one week, top to bottom, each with its state. Rest days are left out. */
import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '@/theme';
import type { ProgramDay } from '@/lib/training/types';
import { formatLocalDateYYYYMMDD } from '@/lib/training/dateUtils';

interface WeekViewProps {
  programDays: ProgramDay[];
  onDayPress: (day: ProgramDay) => void;
  /** Programme day id to the workout done for it. */
  doneDayIds?: ReadonlyMap<string, string>;
  onOpenWorkout?: (sessionId: string) => void;
}

export default function WeekView({ programDays, onDayPress, doneDayIds, onOpenWorkout }: WeekViewProps) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  // Calendar days compared as text: reading them as instants moves them a day in some time zones.
  const days = useMemo(() => [...programDays].sort((a, b) => a.date.localeCompare(b.date)), [programDays]);
  const today = formatLocalDateYYYYMMDD(new Date());

  if (!days.length) {
    return <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>No workouts in this week.</Text>;
  }
  return (
    <View style={{ borderRadius: appTheme.borderRadius.xl, borderWidth: 1, borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface, overflow: 'hidden' }}>
      {days.map((day, index) => {
        const date = new Date(`${day.date}T00:00:00`);
        const workoutId = doneDayIds?.get(day.id);
        const isToday = day.date === today;
        const state = workoutId ? 'Done' : isToday ? 'Today' : day.date < today ? 'Not done' : '';
        const ink = isToday && !workoutId ? theme.colors.onPrimaryContainer : theme.colors.onSurface;
        return (
          <Pressable
            key={day.id}
            onPress={() => (workoutId && onOpenWorkout ? onOpenWorkout(workoutId) : onDayPress(day))}
            accessibilityRole="button"
            accessibilityLabel={`${date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, ${day.label}${state ? `, ${state.toLowerCase()}` : ''}`}
            accessibilityHint={workoutId ? 'Opens the workout you did' : 'Shows the workout'}
            android_ripple={{ color: theme.colors.surfaceVariant }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: 60,
              paddingHorizontal: appTheme.spacing.lg,
              paddingVertical: appTheme.spacing.sm,
              borderTopWidth: index ? 1 : 0,
              borderTopColor: theme.colors.outlineVariant,
              backgroundColor: isToday && !workoutId ? theme.colors.primaryContainer : 'transparent',
            }}
          >
            <View style={{ width: 48 }}>
              <Text variant="bodySmall" style={{ color: isToday && !workoutId ? ink : theme.colors.onSurfaceVariant }}>{date.toLocaleDateString(undefined, { weekday: 'short' })}</Text>
              <Text variant="titleMedium" style={{ fontWeight: '700', color: ink }}>{date.getDate()}</Text>
            </View>
            <Text variant="bodyLarge" numberOfLines={2} style={{ flex: 1, marginHorizontal: appTheme.spacing.sm, color: ink, fontWeight: isToday ? '700' : '500' }}>
              {day.label}
            </Text>
            {state ? <Text variant="labelLarge" style={{ color: workoutId ? theme.colors.primary : isToday ? ink : theme.colors.onSurfaceVariant }}>{state}</Text> : null}
            <MaterialCommunityIcons
              name={workoutId ? 'check-circle' : 'chevron-right'}
              size={20}
              color={workoutId ? theme.colors.primary : theme.colors.onSurfaceVariant}
              style={{ marginLeft: appTheme.spacing.sm }}
            />
          </Pressable>
        );
      })}
    </View>
  );
}
