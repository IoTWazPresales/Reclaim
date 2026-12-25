import React from 'react';
import { View, ScrollView, Alert, Pressable } from 'react-native';
import { Button, useTheme, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInUp, ReduceMotion } from 'react-native-reanimated';
import { completeOnboarding } from './completeOnboarding';
import { useOnboardingStep } from '@/hooks/useOnboardingStep';
import type { OnboardingFocus } from '@/lib/onboardingFocus';
import { RECLAIM_SCREEN_HORIZONTAL, RECLAIM_SCREEN_TOP_INSET } from '@/theme/reclaimScreenLayout';

const enter = (delay: number) =>
  FadeInUp.delay(delay).duration(500).springify().damping(22).reduceMotion(ReduceMotion.System);

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
const CHOICES: Array<{ focus: OnboardingFocus; icon: IconName; title: string; detail: string }> = [
  { focus: 'training', icon: 'dumbbell', title: 'Training', detail: 'A plan for your gym or home, guided set by set' },
  { focus: 'sleep', icon: 'weather-night', title: 'Sleep', detail: 'See your nights and what goes with better ones' },
  { focus: 'mood', icon: 'emoticon-happy-outline', title: 'Mood', detail: 'A quick check-in each day' },
  { focus: 'meds', icon: 'pill', title: 'Medication', detail: 'Reminders and a record of what you took' },
  { focus: 'all', icon: 'view-grid-outline', title: 'A bit of everything', detail: 'A short tour, then set up each part' },
];

export default function WelcomeScreen() {
  const theme = useTheme();
  const { chooseFocus } = useOnboardingStep('Welcome');

  const exploreFirst = () => {
    Alert.alert('Look around first?', 'You can set up each part when you open it.', [
      { text: 'Stay here', style: 'cancel' },
      { text: 'Look around', onPress: () => void completeOnboarding() },
    ]);
  };

  return (
    <View
      style={{
        flex: 1,
        paddingHorizontal: RECLAIM_SCREEN_HORIZONTAL,
        paddingVertical: RECLAIM_SCREEN_TOP_INSET,
        backgroundColor: theme.colors.background,
      }}
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <Animated.View entering={enter(0)}>
          <Text style={{ fontSize: 30, fontWeight: '800', color: theme.colors.onSurface, lineHeight: 36 }}>
            What do you want help with first?
          </Text>
          <Text style={{ marginTop: 10, marginBottom: 24, color: theme.colors.onSurfaceVariant, lineHeight: 22, fontSize: 15 }}>
            Pick one to start. The rest is there when you want it.
          </Text>
        </Animated.View>

        <Animated.View entering={enter(120)}>
          {CHOICES.map(({ focus, icon, title, detail }) => (
            <Pressable
              key={focus}
              onPress={() => chooseFocus(focus)}
              accessibilityRole="button"
              accessibilityLabel={`${title}. ${detail}`}
              android_ripple={{ color: theme.colors.surfaceVariant }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: 68,
                paddingHorizontal: 16,
                paddingVertical: 12,
                marginBottom: 10,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: theme.colors.outlineVariant,
                backgroundColor: theme.colors.surface,
              }}
            >
              <MaterialCommunityIcons name={icon} size={24} color={theme.colors.primary} />
              <View style={{ flex: 1, marginHorizontal: 14 }}>
                <Text variant="titleMedium" style={{ color: theme.colors.onSurface, fontWeight: '700' }}>{title}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{detail}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color={theme.colors.onSurfaceVariant} />
            </Pressable>
          ))}
        </Animated.View>
      </ScrollView>

      <Button mode="text" onPress={exploreFirst} style={{ marginTop: 8 }}>
        Look around first
      </Button>
    </View>
  );
}
