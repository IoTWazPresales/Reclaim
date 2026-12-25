/**
 * Exercise how-to figure.
 * An exercise with its own motion shows the animated figure. The rest keep the plain
 * position guide, labelled as such: no exercise shows another one's picture.
 */
import React from 'react';
import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import type { MovementIntent } from '@/lib/training/types';
import { motionFor } from '@/lib/training/exerciseMotion';
import ExerciseAnimation from './ExerciseAnimation';
import HumanFormDiagram from './HumanFormDiagram';

type Props = {
  exerciseId: string;
  exerciseName?: string | null;
  intents: MovementIntent[];
  size?: number;
};

export default function ExerciseIllustration({ exerciseId, exerciseName, intents, size = 200 }: Props) {
  const theme = useTheme();
  const guide = (
    <View style={{ alignItems: 'center' }}>
      <HumanFormDiagram exerciseId={exerciseId} exerciseName={exerciseName} intents={intents} size={size} />
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 4 }}>
        Movement guide
      </Text>
    </View>
  );
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', marginVertical: 8, minHeight: size }}>
      {motionFor(exerciseId) ? (
        <ExerciseAnimation exerciseId={exerciseId} exerciseName={exerciseName} size={size} fallback={guide} />
      ) : guide}
    </View>
  );
}
