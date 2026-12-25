/** Optional one-tap effort question after the last set of an exercise. */
import React from 'react';
import { Pressable, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { useAppTheme } from '@/theme';
import { reclaimUtilityCardSurface } from '@/theme/reclaimVisualLanguage';
import { EFFORT_OPTIONS } from '@/lib/training/effortCheck';

type Props = { exerciseName: string; onSelect: (rpe: number) => void; onDismiss: () => void };

export default function EffortCheck({ exerciseName, onSelect, onDismiss }: Props) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  return (
    <View
      style={[
        reclaimUtilityCardSurface(appTheme),
        { borderRadius: appTheme.borderRadius.xl, padding: appTheme.spacing.md, marginBottom: appTheme.spacing.md },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="titleSmall" style={{ flex: 1, fontWeight: '700', color: theme.colors.onSurface }}>
          {`How was that last set of ${exerciseName}?`}
        </Text>
        <Button mode="text" compact onPress={onDismiss} accessibilityLabel="Skip effort question">
          Skip
        </Button>
      </View>
      <View style={{ flexDirection: 'row', gap: appTheme.spacing.sm, marginTop: appTheme.spacing.sm }}>
        {EFFORT_OPTIONS.map((option) => (
          <Pressable
            key={option.rpe}
            onPress={() => onSelect(option.rpe)}
            accessibilityRole="button"
            accessibilityLabel={`${option.label}, ${option.hint}`}
            style={{
              flex: 1,
              minHeight: 64,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 6,
              paddingVertical: 8,
              borderRadius: appTheme.borderRadius.lg,
              borderWidth: 1,
              borderColor: theme.colors.outline,
            }}
          >
            <Text variant="labelLarge" style={{ color: theme.colors.onSurface, textAlign: 'center' }}>
              {option.label}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', fontSize: 11 }}>
              {option.hint}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
