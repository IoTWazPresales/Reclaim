// Finished workouts, newest first
import React, { useEffect, useState, useMemo } from 'react';
import { View } from 'react-native';
import { Card, Text, useTheme, ActivityIndicator } from 'react-native-paper';
import { useAppTheme } from '@/theme';
import SessionDetailModal from './SessionDetailModal';
import { formatVolume } from './uiFormat';
import type { TrainingSessionRow } from '@/lib/api';
import { useLoggedLifts } from '@/hooks/useLoggedLifts';
import { getExerciseById } from '@/lib/training/engine';
import { bestsBySession, personalBests } from '@/lib/training/trainingRecords';
import { logger } from '@/lib/logger';
import { pluralize } from '@/utils/pluralize';
import { closedAfterLongPause, sessionVisibleInHistory } from '@/lib/training/historySessionVisibility';
import { retryPendingSessionCalorieReads } from '@/lib/training/sessionCalorieRereadRunner';

interface TrainingHistoryViewProps {
  sessions: TrainingSessionRow[];
  isLoading: boolean;
  openSessionId?: string | null;
  onSessionOpened?: () => void;
}

function safeSummary(summary: any): any | null {
  // Summary sometimes arrives as null, object, or occasionally a serialized string.
  if (!summary) return null;
  if (typeof summary === 'string') {
    try {
      const parsed = JSON.parse(summary);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
      if (__DEV__) logger.debug('[TrainingHistoryView] unreadable summary', e);
      return null;
    }
  }
  if (typeof summary === 'object') return summary;
  return null;
}

function getTrustedSessionCaloriesKcal(summary: any): number | null {
  const kcal = summary?.activeCaloriesKcal;
  const source = summary?.energySource;
  if (typeof kcal !== 'number' || !Number.isFinite(kcal) || kcal <= 0) return null;
  // Only show calories when the session summary includes explicit HC provenance.
  if (source !== 'health_connect') return null;
  return kcal;
}

export default function TrainingHistoryView({ sessions, isLoading, openSessionId, onSessionOpened }: TrainingHistoryViewProps) {
  const theme = useTheme();
  const appTheme = useAppTheme();

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  // Opened from another place, such as a finished day in the week.
  useEffect(() => {
    if (!openSessionId) return;
    setSelectedSessionId(openSessionId);
    onSessionOpened?.();
  }, [openSessionId, onSessionOpened]);

  useEffect(() => {
    if (isLoading || sessions.length === 0) return;
    void retryPendingSessionCalorieReads(sessions).catch((error) => {
      if (__DEV__) console.debug('[TrainingHistoryView] calorie re-read skipped', error);
    });
  }, [isLoading, sessions]);

  const filteredSessions = useMemo(
    () => sessions.filter((session) => sessionVisibleInHistory(session)),
    [sessions],
  );

  const { data: lifts } = useLoggedLifts(sessions.length > 0);
  const bests = useMemo(() => bestsBySession(personalBests(lifts ?? [], getExerciseById)), [lifts]);

  /** Sets and weight per workout from the logged sets; the stored summary only when those are not loaded. */
  const work = useMemo(() => {
    const totals = new Map<string, { sets: number; volume: number }>();
    for (const lift of lifts ?? []) {
      const entry = totals.get(lift.sessionId) ?? { sets: 0, volume: 0 };
      entry.sets += lift.sets.length;
      entry.volume += lift.sets.reduce((sum, set) => sum + set.weight * set.reps, 0);
      totals.set(lift.sessionId, entry);
    }
    return totals;
  }, [lifts]);
  const workOf = (session: TrainingSessionRow) => {
    const logged = work.get(session.id);
    if (logged) return logged;
    const summary = safeSummary((session as any).summary);
    return { sets: Number(summary?.totalSets ?? summary?.total_sets ?? 0), volume: Number(summary?.totalVolume ?? summary?.total_volume ?? 0) };
  };

  if (isLoading) {
    return (
      <View style={{ paddingVertical: 24 }}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!filteredSessions || filteredSessions.length === 0) {
    return (
      <View style={{ paddingVertical: 24, alignItems: 'center' }}>
        <Text style={{ color: theme.colors.onSurfaceVariant }}>No training sessions yet.</Text>
        <Text style={{ color: theme.colors.onSurfaceVariant, marginTop: appTheme.spacing.sm }}>
          Start your first session to see history here.
        </Text>
      </View>
    );
  }

  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const thisWeek = filteredSessions.filter((session) => session.started_at && session.ended_at && Date.parse(session.started_at) >= monday.getTime());
  const week = thisWeek.reduce((sum, session) => ({ sets: sum.sets + workOf(session).sets, volume: sum.volume + workOf(session).volume }), { sets: 0, volume: 0 });

  return (
    <View>
      {thisWeek.length ? (
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginBottom: appTheme.spacing.md }}>
          {`This week: ${pluralize(thisWeek.length, 'workout')}, ${pluralize(week.sets, 'set')}, ${formatVolume(week.volume)} lifted`}
        </Text>
      ) : null}
      {filteredSessions.map((session) => {
        const start = session.started_at ? new Date(session.started_at) : null;
        // An open workout has no length yet: counting to now would show a huge number.
        const inProgress = !!session.started_at && !session.ended_at;
        const minutes = start && session.ended_at ? Math.max(0, Math.floor((Date.parse(session.ended_at) - start.getTime()) / 60000)) : null;
        const { sets, volume } = workOf(session);
        const bestCount = bests.get(session.id)?.length ?? 0;
        const kcal = inProgress ? null : getTrustedSessionCaloriesKcal(safeSummary((session as any).summary));
        const label = (session as { session_type_label?: string | null }).session_type_label ?? 'Workout';
        const facts = [
          start?.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
          minutes !== null ? `${minutes} min` : null,
        ].filter(Boolean).join(' • ');
        const totals = [
          sets > 0 ? pluralize(sets, 'set') : null,
          volume > 0 ? `${formatVolume(volume)} lifted` : null,
          kcal != null ? `about ${Math.round(kcal)} kcal` : null,
        ].filter(Boolean).join(' • ');
        const note = inProgress ? 'In progress' : bestCount > 0 ? pluralize(bestCount, 'personal best') : null;
        return (
          <Card
            key={session.id}
            mode="outlined"
            style={{ marginBottom: appTheme.spacing.md, backgroundColor: theme.colors.surface, borderRadius: appTheme.borderRadius.xl }}
            onPress={() => setSelectedSessionId(session.id)}
            accessibilityRole="button"
            accessibilityLabel={[label, facts, totals, note].filter(Boolean).join(', ')}
          >
            <Card.Content>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: appTheme.spacing.sm }}>
                <Text variant="titleSmall" style={{ flex: 1, fontWeight: '700', color: theme.colors.onSurface }}>{label}</Text>
                {note ? <Text variant="bodySmall" style={{ color: theme.colors.primary, fontWeight: '700' }}>{note}</Text> : null}
              </View>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: appTheme.spacing.xs }}>{facts}</Text>
              {totals ? <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{totals}</Text> : null}
              {!inProgress && closedAfterLongPause(session.started_at, session.ended_at) ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>Closed after a long pause</Text>
              ) : null}
            </Card.Content>
          </Card>
        );
      })}

      <SessionDetailModal
        visible={!!selectedSessionId}
        sessionId={selectedSessionId}
        onDismiss={() => setSelectedSessionId(null)}
      />
    </View>
  );
}
