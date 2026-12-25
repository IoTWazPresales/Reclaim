/** Offers a way to catch up on a missed session. Nothing changes until the user picks one. */
import React from 'react';
import { View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { ActionCard } from '@/components/ui';
import { FeatureCardHeader } from '@/components/ui/FeatureCardHeader';
import { useAppTheme } from '@/theme';
import { reclaimPrimaryCapsuleButton } from '@/theme/reclaimVisualLanguage';
import type { CatchUpSuggestion } from '@/lib/training/missedSessions';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayName = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
const dayText = (date: string, today: string) => (date === today ? 'today' : weekdayName(date));

export function rescheduleCopy(suggestion: CatchUpSuggestion, today: string): { body: string; button: string } | null {
  const option = suggestion.reschedule;
  if (!option) return null;
  if (option.kind === 'swap') {
    const [other] = option.moves;
    return {
      body: `Do it today and ${other.label} moves to ${weekdayName(other.to)}. Your muscles still get a rest day in between.`,
      button: `Do it today, move ${other.label}`,
    };
  }
  const { to } = option.moves[0];
  const day = dayText(to, today);
  return {
    body: `${to === today ? 'Today' : day} is free and still leaves a rest day between sessions that work the same muscles.`,
    button: to === today ? 'Do it today' : `Move it to ${day}`,
  };
}

export function spreadCopy(suggestion: CatchUpSuggestion, today: string): string | null {
  if (!suggestion.spread) return null;
  return suggestion.spread.map((lift) => `${lift.name}, ${lift.sets} sets ${lift.date === today ? 'today' : `on ${weekdayName(lift.date)}`}`).join(' · ');
}

type Props = {
  suggestion: CatchUpSuggestion;
  /** YYYY-MM-DD */
  today: string;
  busy: boolean;
  onReschedule: () => void;
  onSpread: () => void;
  onLeave: () => void;
};

export default function MissedSessionCard({ suggestion, today, busy, onReschedule, onSpread, onLeave }: Props) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  const capsule = reclaimPrimaryCapsuleButton(appTheme);
  const reschedule = rescheduleCopy(suggestion, today);
  const spread = spreadCopy(suggestion, today);
  const body = { color: theme.colors.onSurfaceVariant, marginTop: appTheme.spacing.sm };
  const primary = (label: string, onPress: () => void) => (
    <Button
      mode="contained"
      onPress={onPress}
      loading={busy}
      disabled={busy}
      buttonColor={theme.colors.primary}
      textColor={theme.colors.onPrimary}
      style={[capsule.style, { marginTop: appTheme.spacing.md }]}
      contentStyle={capsule.contentStyle}
      labelStyle={[capsule.labelStyle, { color: theme.colors.onPrimary }]}
    >
      {label}
    </Button>
  );
  return (
    <View style={{ marginBottom: appTheme.spacing.lg }}>
      <ActionCard marginBottom={0}>
        <FeatureCardHeader icon="calendar-refresh" title={`${weekdayName(suggestion.missed.date)}'s ${suggestion.missed.label} is still open`} />
        {reschedule ? (
          <>
            <Text style={body}>{reschedule.body}</Text>
            {primary(reschedule.button, onReschedule)}
          </>
        ) : null}
        {spread ? (
          <>
            <Text style={body}>{`${reschedule ? 'Or add' : 'Add'} just the main lifts to your next sessions: ${spread}.`}</Text>
            {reschedule ? (
              <Button mode="text" onPress={onSpread} disabled={busy} style={{ alignSelf: 'flex-start' }}>
                Add the main lifts
              </Button>
            ) : (
              primary('Add the main lifts', onSpread)
            )}
          </>
        ) : null}
        <Button mode="text" onPress={onLeave} disabled={busy} style={{ alignSelf: 'flex-start' }}>
          Leave it, carry on as planned
        </Button>
      </ActionCard>
    </View>
  );
}
