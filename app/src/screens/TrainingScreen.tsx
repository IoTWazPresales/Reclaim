import { programDayInput, weeklyProgrammeSummary } from '@/lib/training/programmeProjection';
import { programmeWeekProposal } from '@/lib/training/programmeWeekProposal';
// Training Screen - Main entry point for training module
import React, { useState, useCallback, useMemo, useEffect, useRef, useSyncExternalStore } from 'react';
import { View, ScrollView, Alert, AppState } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import {
  Button,
  Card,
  Text,
  useTheme,
  ActivityIndicator,
  IconButton,
  Chip,
} from 'react-native-paper';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { InformationalCard, ActionCard } from '@/components/ui';
import { FeatureCardHeader } from '@/components/ui/FeatureCardHeader';
import { useAppTheme } from '@/theme';
import {
  reclaimPrimaryCapsuleButton,
  reclaimTertiaryOutlineCapsuleButton,
  reclaimGhostCapsuleButton,
  reclaimUtilityCardSurface,
  reclaimGuidedActionCardShell,
} from '@/theme/reclaimVisualLanguage';
import { RECLAIM_SCREEN_HORIZONTAL, RECLAIM_SCREEN_TOP_INSET } from '@/theme/reclaimScreenLayout';
import { useReclaimTabScreenScroll } from '@/theme/useReclaimTabScreenScroll';
import {
  buildProgramDaySession,
  materializePlannedSessionItems,
  assertStartableProgramme,
} from '@/lib/training/buildProgramDaySession';
import {
  isPostSetupReconcileActive,
  POST_SETUP_RECONCILE_MS,
  resolveActiveSessionViewState,
} from '@/lib/training/activeSessionQueryTruth';
import { markTrainingSessionStartForHealthConnect } from '@/lib/health/exerciseSessionWriter';
import {
  loadTrainingPerformanceSeed,
  withTrainingPerformanceSeed,
  type TrainingPerformanceSeed,
} from '@/lib/training/trainingProgramPerformanceSeed';
import {
  createTrainingSession,
  createTrainingSessionItems,
  listTrainingSessions,
  getTrainingSession,
  getTrainingProfile,
  getFrozenProgramDayItems,
  getPreviousPrescriptions,
  logTrainingEvent,
  getActiveProgramInstance,
  getProgramDays,
  moveProgramDay,
  updateTrainingSession,
  deleteTrainingSession,
} from '@/lib/api';
import { readSessionWithLocalWork } from '@/lib/training/guidedSessionRead';
import { replayTrainingOfflineQueueAndRefreshUI } from '@/lib/training/offlineSync';
import { getQueueSize } from '@/lib/training/offlineQueue';
import { clearBufferedSessionWrites } from '@/lib/training/sessionWriteBuffer';
import TrainingSetupScreen from './training/TrainingSetupScreen';
import type { SessionPlan, SessionTemplate, MovementIntent, TrainingProfileSnapshot } from '@/lib/training/types';
import { suggestCatchUp, withCatchUpWork, type CatchUpDay, type DateMove } from '@/lib/training/missedSessions';
import {
  emptyChoices,
  readMissedSessionChoices,
  resolvedDayIds,
  saveMissedSessionChoices,
  type MissedSessionChoices,
} from '@/lib/training/missedSessionChoices';
import { logger } from '@/lib/logger';
import TrainingSessionView from '@/components/training/TrainingSessionView';
import TrainingHistoryView from '@/components/training/TrainingHistoryView';
import AlertSetupCard from '@/components/training/AlertSetupCard';
import SessionPreviewModal from '@/components/training/SessionPreviewModal';
import GuidedPrepScreen from '@/components/training/GuidedPrepScreen';
import WeekView from '@/components/training/WeekView';
import MissedSessionCard, { weekdayName } from '@/components/training/MissedSessionCard';
import WeeklyProgrammeReview from '@/components/training/WeeklyProgrammeReview';
import FourWeekPreview from '@/components/training/FourWeekPreview';
import { formatEstimatedDuration } from '@/components/training/uiFormat';
import TrainingAnalyticsScreen from './training/TrainingAnalyticsScreen';
import { getPrimaryIntentLabels } from '@/utils/trainingIntentLabels';
import type { DrawerParamList } from '@/navigation/types';
import { reconcileNotifications } from '@/lib/notifications/NotificationScheduler';
import {
  clearTrainingIntentsForSession,
  promoteGuidedStartPromptToNow,
} from '@/lib/notifications/trainingNotificationScheduler';
import { scheduleGuidedTrainingSessionStart } from '@/lib/training/scheduleGuidedTrainingAfterSetPersist';
import {
  guidedPreflightTrace,
  hasBlockingCheck,
  runGuidedPreflight,
  runGuidedPreflightFix,
  snoozeExactAlarmWarning,
  type GuidedPreflightFix,
  type GuidedPreflightResult,
} from '@/lib/training/guidedPreflight';
import { enterSingleFlight, leaveSingleFlight } from '@/lib/training/startSingleFlight';
import {
  formatIdleClosedMessage,
  listReopenableSessions,
  reopenIdleClosedSession,
  runIdleClosePass,
  subscribeIdleClosed,
  type IdleClosedSession,
} from '@/lib/training/idleSessionClose';
import { syncSessionActivity } from '@/lib/training/sessionActivityStore';
import {
  closedSinceLaunch,
  noteSessionClosed,
  sessionCloseCount,
  subscribeSessionClosed,
} from '@/lib/training/sessionCloseSignal';
import { historyToken, trainingPlanGate, type TokenedSeed } from '@/lib/training/trainingPlanGate';
import { repeatPreviousPrescriptions, type PreviousPrescription } from '@/lib/training/previousPrescription';
import { getUserSettings, type GuidedPrepSeconds } from '@/lib/userSettings';
import { formatLocalDateYYYYMMDD } from '@/lib/training/dateUtils';
import {
  dismissTrainingFirstVisitGuide,
  isTrainingFirstVisitGuideDismissed,
} from '@/lib/firstRunGuide';
import { useAuth } from '@/providers/AuthProvider';
import { finalizeTrainingSessionAndCleanup } from '@/lib/training/finalizeTrainingSession';
import { hasPendingClose } from '@/lib/training/closeTrainingSession';

type Tab = 'today' | 'history';
/** Normalized action passed to TrainingSessionView; route param may also include 'next_set' (normalized to set_done). */
type TrainingNotificationAction = {
  action: 'set_done' | 'edit_set';
  sessionId?: string;
  exerciseId?: string;
  setIndex?: number;
  guidedExternalSetDone?: import('@/lib/training/guidedExternalSetDoneTransition').GuidedExternalSetDonePayload;
  /** TRAINING_REST NEXT_SET — normalized to set_done; prefer SetFocus over edit when performed state is stale */
  fromRestNextSet?: boolean;
};

// CRITICAL: Use local date formatting to prevent weekday drift in timezones ahead of UTC
// See dateUtils.ts for rationale
function toYMD(d: Date) {
  return formatLocalDateYYYYMMDD(d);
}

function startOfWeekMonday(dateIn: Date) {
  const date = new Date(dateIn);
  const day = date.getDay(); // 0=Sun..6=Sat
  const diff = date.getDate() - day + (day === 0 ? -6 : 1); // Monday
  date.setDate(diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function addDays(dateIn: Date, days: number) {
  const d = new Date(dateIn);
  d.setDate(d.getDate() + days);
  return d;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isPast(date: Date, today: Date): boolean {
  const dateDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return dateDay < todayDay;
}

function withProfileLastPerformance(
  profileSnapshot: TrainingProfileSnapshot,
  seed: TrainingPerformanceSeed | undefined,
): TrainingProfileSnapshot {
  return withTrainingPerformanceSeed(profileSnapshot, seed);
}

/** End & save from alerts — same finalize path as in-app Complete. */
async function endInProgressSessionWithOptionalEnergySummary(session: {
  id: string;
  started_at: string | null;
  summary?: Record<string, any> | null;
}): Promise<void> {
  await finalizeTrainingSessionAndCleanup({
    sessionId: session.id,
    startedAt: session.started_at,
    existingSummary: session.summary ?? null,
    flushWriteBuffer: false,
  });
}

/**
 * N-0075 A5: prep finished in the app — the first-set prompt fires now (same session slot,
 * via the reconciler) instead of at the OS alarm time, which lags the countdown by the DB write.
 */
function promotePrepPrompt(sessionId: string): void {
  promoteGuidedStartPromptToNow(sessionId)
    .then((result) => logger.debug('[GUIDED_START] prep complete prompt', { sessionId, result }))
    .catch((e) => logger.warn('[GUIDED_START] prep complete prompt promotion failed', e));
}

export default function TrainingScreen() {
  const tabScroll = useReclaimTabScreenScroll('standard');
  const theme = useTheme();
  const appTheme = useAppTheme();
  const utilitySurface = useMemo(() => reclaimUtilityCardSurface(appTheme, 'journey'), [appTheme]);
  const primaryCapsule = useMemo(() => reclaimPrimaryCapsuleButton(appTheme), [appTheme]);
  const tertiaryCapsule = useMemo(() => reclaimTertiaryOutlineCapsuleButton(appTheme), [appTheme]);
  const ghostCapsule = useMemo(() => reclaimGhostCapsuleButton(appTheme), [appTheme]);
  const guidedShell = useMemo(() => reclaimGuidedActionCardShell(appTheme), [appTheme]);
  const qc = useQueryClient();
  const route = useRoute<RouteProp<DrawerParamList, 'Training'>>();
  const { session } = useAuth();

  // Bucket 2: Entry chain marker - TrainingScreen mount
  useEffect(() => {
    logger.debug(`[ENTRY_CHAIN] TrainingScreen mounted`);
  }, []);

  const [activeTab, setActiveTab] = useState<Tab>('today');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  activeSessionIdRef.current = activeSessionId;

  // used to focus a session in History later (safe to keep even if not yet wired)
  const [historySelectedSessionId, setHistorySelectedSessionId] = useState<string | null>(null);

  const [showSetup, setShowSetup] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [sessionMode, setSessionMode] = useState<'normal' | 'guided'>('normal');
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<SessionPlan | null>(null);
  const [selectedProgramDay, setSelectedProgramDay] = useState<any | null>(null);
  const [pendingNotificationAction, setPendingNotificationAction] = useState<TrainingNotificationAction | null>(null);
  const lastNotificationKeyRef = useRef<string | null>(null);
  /** Exit session UI without ending workout — blocks snapshot auto-resume until user taps Resume */
  const dismissedResumeSessionIdRef = useRef<string | null>(null);
  const [showGuidedPrep, setShowGuidedPrep] = useState(false);
  const [guidedPrepPayload, setGuidedPrepPayload] = useState<{
    plan: SessionPlan;
    programDay: any;
    notificationMode: 'normal' | 'guided';
    prepSeconds: number;
    /** Pre-generated session ID; set immediately so first-set notification can be pre-scheduled */
    prepSessionId: string;
  } | null>(null);
  /** Tracks whether the prep countdown has already completed (for mutation race) */
  const prepOnCompleteCalledRef = useRef(false);
  /** N-0075 A3: taken on the first line of the Start handler, released when the start settles. */
  const startInFlightRef = useRef(false);
  const [startInFlight, setStartInFlight] = useState(false);
  const releaseStartFlight = useCallback(() => {
    leaveSingleFlight(startInFlightRef);
    setStartInFlight(false);
  }, []);
  /** N-0075 A4: latest guided preflight shown in Session Preview. */
  const [guidedPreflight, setGuidedPreflight] = useState<GuidedPreflightResult | null>(null);
  const [preflightRunning, setPreflightRunning] = useState(false);
  /** N-0077: sessions closed for idleness today. Each can be reopened until the day ends. */
  const [idleClosed, setIdleClosed] = useState<IdleClosedSession[]>([]);
  const [reopeningId, setReopeningId] = useState<string | null>(null);
  const staleProgramInvalidatedRef = useRef<string | null>(null);

  // Bucket 5: Post-setup reconcile state to prevent CTA flash
  const [setupJustCompletedAt, setSetupJustCompletedAt] = useState<number | null>(null);
  const [planLoadGaveUp, setPlanLoadGaveUp] = useState(false);
  const planLoadWaitStartedRef = useRef<number | null>(null);

  // This drives the week currently shown in WeekView
  const [currentWeekAnchor, setCurrentWeekAnchor] = useState<Date>(new Date());
  const [showTrainingFirstVisitGuide, setShowTrainingFirstVisitGuide] = useState(false);

  // Load profile
  const profileQ = useQuery({
    queryKey: ['training:profile'],
    queryFn: () => getTrainingProfile(),
    retry: false,
    staleTime: 3_600_000, // 1 hour
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  // Load active program
  const activeProgramQ = useQuery({
    queryKey: ['training:activeProgram'],
    queryFn: () => getActiveProgramInstance(),
    retry: false,
    staleTime: 3_600_000, // 1 hour — active program rarely changes mid-day
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  // Compute current week range (Mon..Sun)
  const weekStart = useMemo(() => startOfWeekMonday(currentWeekAnchor), [currentWeekAnchor]);
  const weekEnd = useMemo(() => {
    const d = addDays(weekStart, 6);
    d.setHours(23, 59, 59, 999);
    return d;
  }, [weekStart]);

  // Compute 4-week range starting from the displayed week (Mon..Sun + 3 more weeks)
  const fourWeekStart = useMemo(() => weekStart, [weekStart]);
  const fourWeekEnd = useMemo(() => {
    const d = addDays(fourWeekStart, 27); // 4 weeks window (28 days)
    d.setHours(23, 59, 59, 999);
    return d;
  }, [fourWeekStart]);

  // Load program days for current week
  const programDaysWeekQ = useQuery({
    queryKey: ['training:programDays:week', activeProgramQ.data?.id, weekStart.toISOString()],
    queryFn: () => {
      if (!activeProgramQ.data) return [];
      return getProgramDays(activeProgramQ.data.id, toYMD(weekStart), toYMD(weekEnd));
    },
    enabled: !!activeProgramQ.data,
    staleTime: 1_800_000, // 30 min — queryKey changes on week navigation anyway
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  // Load program days for 4-week preview window
  const programDaysFourWeekQ = useQuery({
    queryKey: ['training:programDays:fourWeek', activeProgramQ.data?.id, fourWeekStart.toISOString()],
    queryFn: () => {
      if (!activeProgramQ.data) return [];
      return getProgramDays(activeProgramQ.data.id, toYMD(fourWeekStart), toYMD(fourWeekEnd));
    },
    enabled: !!activeProgramQ.data,
    staleTime: 1_800_000, // 30 min
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  const frozenWeekQ = useQuery({
    queryKey: ['training:frozenWeek', activeProgramQ.data?.id, programDaysWeekQ.data?.map(day => day.id)],
    queryFn: () => getFrozenProgramDayItems((programDaysWeekQ.data ?? []).map(day => day.id)),
    enabled: !!programDaysWeekQ.data?.length,
    staleTime: 0,
  });

  // Load sessions
  const sessionsQ = useQuery({
    queryKey: ['training:sessions'],
    queryFn: () => listTrainingSessions(50),
    retry: false,
    staleTime: 1_800_000, // 30 min — sessions list changes when a session is completed
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  // N-0078 order: idle close, then history, then plan. The token changes with every session-list
  // refresh and every close, and history is read only after the idle close for that token.
  const closeCount = useSyncExternalStore(subscribeSessionClosed, sessionCloseCount, sessionCloseCount);
  const planToken = historyToken(sessionsQ.dataUpdatedAt, closeCount);
  /** Token for which the idle-close pass finished. */
  const [idleCloseDoneFor, setIdleCloseDoneFor] = useState<string | null>(null);
  const userId = session?.user?.id;
  const lastPerfSeedQ = useQuery<TokenedSeed>({
    queryKey: ['training:perfSeed', userId, activeProgramQ.data?.id, planToken],
    queryFn: async () => ({
      token: planToken,
      seed: await loadTrainingPerformanceSeed(undefined, { activeSessionId: activeSessionIdRef.current }),
    }),
    // Nothing is planned while a session is on screen; closing it changes the token.
    enabled: !!userId && idleCloseDoneFor === planToken && !activeSessionId,
    staleTime: 0,
    retry: false, // The loader retries and falls back to the saved history itself.
    // Keeps the week on screen during a refresh. The gate below refuses to freeze from it.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === userId ? previous : undefined,
  });
  /** Set when the user chose to repeat their last prescriptions because history is unavailable. */
  const [previousPrescriptions, setPreviousPrescriptions] = useState<Record<string, PreviousPrescription> | null>(null);
  const [loadingPrevious, setLoadingPrevious] = useState(false);
  const historyGate = trainingPlanGate({ token: planToken, closedFor: idleCloseDoneFor, read: lastPerfSeedQ.data });
  const planGate = historyGate === 'history_unavailable' && previousPrescriptions ? 'ready' : historyGate;
  const refetchHistory = lastPerfSeedQ.refetch;
  const planningSeed = lastPerfSeedQ.data?.seed;
  const canShowPlans = planningSeed != null && (planningSeed.status !== 'unavailable' || previousPrescriptions != null);

  const userSettingsQ = useQuery({
    queryKey: ['user:settings'],
    queryFn: getUserSettings,
    staleTime: 60_000,
  });
  const adaptiveTrainingEnabled = userSettingsQ.data?.adaptiveTrainingEnabled === true;

  // Fix: Detect stale cached program (program exists in cache but no days in DB)
  useEffect(() => {
    if (
      activeProgramQ.data &&
      !programDaysWeekQ.isLoading &&
      !programDaysFourWeekQ.isLoading &&
      !programDaysWeekQ.isFetching &&
      !programDaysFourWeekQ.isFetching &&
      !programDaysWeekQ.isError &&
      !programDaysFourWeekQ.isError &&
      (programDaysWeekQ.data?.length ?? 0) === 0 &&
      (programDaysFourWeekQ.data?.length ?? 0) === 0
    ) {
      const activeProgramId = activeProgramQ.data.id;
      if (staleProgramInvalidatedRef.current === activeProgramId) {
        return;
      }
      staleProgramInvalidatedRef.current = activeProgramId;
      console.warn('[TrainingScreen] Stale program detected (0 days), invalidating cache');
      qc.invalidateQueries({ queryKey: ['training:activeProgram'] });
      qc.invalidateQueries({ queryKey: ['training:profile'] });
    }
  }, [
    activeProgramQ.data,
    programDaysWeekQ.isLoading,
    programDaysWeekQ.isFetching,
    programDaysWeekQ.isError,
    programDaysWeekQ.data,
    programDaysFourWeekQ.isLoading,
    programDaysFourWeekQ.isFetching,
    programDaysFourWeekQ.isError,
    programDaysFourWeekQ.data,
    qc,
  ]);

  // Get active session if exists
  const activeSessionQ = useQuery({
    queryKey: ['training:session', activeSessionId],
    queryFn: () => (activeSessionId ? readSessionWithLocalWork(activeSessionId) : null),
    enabled: !!activeSessionId,
    retry: false,
    staleTime: 2000,
  });

  // No polling: every set, from the phone or the watch, patches this query. The server is read
  // again when the app comes back to the foreground.
  useEffect(() => {
    if (!activeSessionId) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void qc.invalidateQueries({ queryKey: ['training:session', activeSessionId] });
    });
    return () => sub.remove();
  }, [activeSessionId, qc]);

  const activeSessionView = resolveActiveSessionViewState(activeSessionId, {
    status: activeSessionQ.status,
    isError: activeSessionQ.isError,
    data: activeSessionQ.data ?? null,
  });

  useEffect(() => {
    if (activeSessionView !== 'missing' || !activeSessionId) return;
    dismissedResumeSessionIdRef.current = activeSessionId;
    setActiveSessionId(null);
  }, [activeSessionView, activeSessionId]);

  // Check for in-progress session (started but not ended, and not pending close)
  const [pendingCloseIds, setPendingCloseIds] = useState<Set<string>>(() => new Set());
  /** False until hasPendingClose scan finishes — blocks auto-resume race. */
  const [pendingCloseReady, setPendingCloseReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const sessions = (sessionsQ.data as any[]) ?? [];
    if (!sessionsQ.data) {
      setPendingCloseReady(false);
      if (sessionsQ.isError) {
        // No session list at all: the pass works from its own read or the local records.
        runIdleClosePass()
          .catch((e) => logger.warn('[TrainingScreen] idle close failed', e))
          .finally(() => {
            if (!cancelled) setIdleCloseDoneFor(planToken);
          });
      }
      return () => {
        cancelled = true;
      };
    }
    const openIds = sessions
      .filter((s: any) => s?.started_at && !s?.ended_at && s?.id)
      .map((s: any) => String(s.id));
    setPendingCloseReady(false);
    (async () => {
      const next = new Set<string>();
      for (const id of openIds) {
        // Closed by this app while the list was still the old one.
        if (closedSinceLaunch(id)) next.add(id);
        try {
          if (await hasPendingClose(id)) next.add(id);
        } catch (e) {
          if (__DEV__) logger.debug('[TrainingScreen] hasPendingClose', e);
        }
      }
      // N-0077: close idle sessions before auto-resume can open them. The pass invalidates the
      // session queries itself when it closed something.
      const openRows = sessions.filter((s: any) => openIds.includes(String(s?.id)));
      try {
        const { closed } = await runIdleClosePass({ rows: openRows });
        for (const c of closed) next.add(c.sessionId);
      } catch (e) {
        logger.warn('[TrainingScreen] idle close failed', e);
      }
      if (!cancelled) {
        setPendingCloseIds(next);
        setPendingCloseReady(true);
        setIdleCloseDoneFor(planToken);
      }
    })().catch((e) => {
      logger.warn('[TrainingScreen] open-session check failed', e);
      if (!cancelled) {
        setPendingCloseReady(true);
        setIdleCloseDoneFor(planToken);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sessionsQ.data, sessionsQ.isError, planToken]);

  // Idle closes also happen from the foreground-service tick and on app foreground.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      listReopenableSessions()
        .then((rows) => {
          if (cancelled) return;
          setIdleClosed(rows);
          const onScreen = activeSessionIdRef.current;
          if (onScreen && rows.some((row) => row.sessionId === onScreen)) {
            dismissedResumeSessionIdRef.current = onScreen;
            setActiveSessionId(null);
          }
        })
        .catch((e) => {
          logger.warn('[TrainingScreen] reopen list failed', e);
        });
    };
    refresh();
    const unsubscribe = subscribeIdleClosed(refresh);
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => {
      cancelled = true;
      unsubscribe();
      appState.remove();
    };
  }, []);

  const handleReopenIdleClosed = useCallback(async (sessionId: string) => {
    setReopeningId(sessionId);
    try {
      await reopenIdleClosedSession(sessionId);
      setPendingCloseIds((prev) => {
        const next = new Set(prev);
        next.delete(sessionId);
        return next;
      });
      dismissedResumeSessionIdRef.current = null;
      setActiveSessionId(sessionId);
    } catch (e) {
      logger.warn('[TrainingScreen] reopen failed', e);
      Alert.alert('Couldn\'t reopen the session', 'Check your connection and try again.');
    } finally {
      setReopeningId(null);
    }
  }, []);

  const inProgressSession = useMemo(() => {
    if (!sessionsQ.data || !pendingCloseReady) return null;
    return (
      (sessionsQ.data as any[]).find(
        (s: any) => s.started_at && !s.ended_at && !pendingCloseIds.has(String(s.id)),
      ) || null
    );
  }, [sessionsQ.data, pendingCloseIds, pendingCloseReady]);

  // Keep dismissedResume across foreground — clearing it on AppState active re-opened
  // zombie sessions into the blank spinner loop. Explicit "Resume session" still works.

  // DB-based session resume (cold start / foreground). Cursor state (rest_started_at etc.) is read by session view.
  useEffect(() => {
    if (showSetup || showAnalytics) return;
    if (sessionsQ.isLoading || !pendingCloseReady) return;
    if (activeSessionIdRef.current) return;
    if (dismissedResumeSessionIdRef.current === inProgressSession?.id) return;
    if (route.params?.notification != null) return;

    if (inProgressSession) {
      setActiveSessionId(inProgressSession.id);
    }
  }, [
    showSetup,
    showAnalytics,
    sessionsQ.isLoading,
    pendingCloseReady,
    inProgressSession,
    route.params?.notification,
  ]);

  // Notification deep link → route into active session (do not start new)
  useEffect(() => {
    const notif = route.params?.notification;
    if (!notif) return;
    const key = JSON.stringify(notif);
    if (lastNotificationKeyRef.current === key) return;
    lastNotificationKeyRef.current = key;
    // "next_set" from TRAINING_REST action opens app and advances to next set (same UX as set_done)
    const normalized: TrainingNotificationAction =
      notif.action === 'next_set'
        ? { ...notif, action: 'set_done', fromRestNextSet: true }
        : { ...notif, action: notif.action };
    setPendingNotificationAction(normalized);
    if (notif.sessionId) {
      setActiveSessionId(notif.sessionId);
    } else if (inProgressSession && !activeSessionId) {
      setActiveSessionId(inProgressSession.id);
    }
  }, [route.params?.notification, inProgressSession, activeSessionId]);

  // Cast ProgramDayRow[] -> ProgramDay[] expected by WeekView/FourWeekPreview
  const programDaysWeekForUI = useMemo(() => {
    const raw = programDaysWeekQ.data || [];
    return raw.map((d: any) => ({
      ...d,
      template_key: (d.template_key as unknown) as SessionTemplate,
    }));
  }, [programDaysWeekQ.data]);

  const programDaysFourWeekForUI = useMemo(() => {
    const raw = programDaysFourWeekQ.data || [];
    return raw.map((d: any) => ({
      ...d,
      template_key: (d.template_key as unknown) as SessionTemplate,
    }));
  }, [programDaysFourWeekQ.data]);

  const repeatPrevious = useCallback(
    (plan: SessionPlan): SessionPlan =>
      planningSeed?.status === 'unavailable' && previousPrescriptions
        ? repeatPreviousPrescriptions(plan, previousPrescriptions)
        : plan,
    [planningSeed?.status, previousPrescriptions],
  );

  // Missed sessions: the user's answers, then the lifts they chose to add to later sessions.
  const missedChoicesQ = useQuery({
    queryKey: ['training:missedSessionChoices', activeProgramQ.data?.id],
    queryFn: () => readMissedSessionChoices(activeProgramQ.data!.id),
    enabled: !!activeProgramQ.data,
    staleTime: Infinity,
  });
  const missedChoices = missedChoicesQ.data;
  const withAcceptedLifts = useCallback(
    (programDayId: string, plan: SessionPlan, week: Map<number, SessionPlan>): SessionPlan =>
      withCatchUpWork(plan, (missedChoices?.spread ?? []).flatMap((choice) => choice.lifts.filter((lift) => lift.dayId === programDayId).flatMap((lift) => {
        const item = week.get(choice.dayIndex)?.exercises.find((entry) => entry.exerciseId === lift.exerciseId);
        return item ? [{ item, sets: lift.sets, fromLabel: choice.label }] : [];
      }))),
    [missedChoices],
  );

  const weekSessionVolume = useMemo(() => {
    const program = activeProgramQ.data;
    // Without history nothing is planned: baselines would undo earned progression.
    if (!program || programDaysWeekForUI.length === 0 || !canShowPlans) {
      return {
        weeklySetsLine: null as string | null,
        summaryEntries: undefined as Parameters<typeof weeklyProgrammeSummary>[0] | undefined,
        muscleSessionCounts: undefined as Record<string, number> | undefined,
        plansByDate: new Map<string, ReturnType<typeof buildProgramDaySession>>(),
      };
    }
    const snapshot = withProfileLastPerformance(
      program.profile_snapshot as TrainingProfileSnapshot,
      planningSeed,
    );
    const orderedDays = [...programDaysWeekForUI].sort((a: any, b: any) =>
      String(a.date).localeCompare(String(b.date)),
    );
    const muscleSessionCounts = undefined;
    const weeks = new Map<number, ReturnType<typeof programmeWeekProposal>>();
    const plansByDate = new Map<string, ReturnType<typeof buildProgramDaySession>>();
    for (const day of orderedDays) {
      if (!weeks.has(day.week_index)) weeks.set(day.week_index, programmeWeekProposal(program.plan, day.week_index, snapshot, { adaptiveTrainingEnabled }));
      const proposal = weeks.get(day.week_index)?.get(day.day_index) ?? buildProgramDaySession(programDayInput(day, program.plan), snapshot, { adaptiveTrainingEnabled });
      plansByDate.set(String(day.date), repeatPrevious(withAcceptedLifts(day.id, proposal, weeks.get(day.week_index)!)));
    }
    const summaryEntries = frozenWeekQ.isSuccess ? orderedDays.map(day => ({
      proposal: plansByDate.get(String(day.date))!, frozen: frozenWeekQ.data?.[day.id],
    })) : undefined;
    return {
      summaryEntries,
      weeklySetsLine: summaryEntries ? weeklyProgrammeSummary(summaryEntries) : 'Weekly recorded work unavailable',
      muscleSessionCounts,
      plansByDate,
    };
  }, [activeProgramQ.data, programDaysWeekForUI, planningSeed, canShowPlans, repeatPrevious, withAcceptedLifts, adaptiveTrainingEnabled, frozenWeekQ.data, frozenWeekQ.isSuccess]);

  const buildPlanForProgramDay = useCallback(
    (programDay: any) => {
      const program = activeProgramQ.data;
      if (!program || !canShowPlans) return null;
      const dated = programDay as { date?: string };
      const cached = dated.date ? weekSessionVolume.plansByDate.get(String(dated.date)) : undefined;
      if (cached) return cached;
      const snapshot = withProfileLastPerformance(
        program.profile_snapshot as TrainingProfileSnapshot,
        planningSeed,
      );
      const week = programmeWeekProposal(program.plan, programDay.week_index, snapshot, { adaptiveTrainingEnabled });
      const proposal = week.get(programDay.day_index)
        ?? buildProgramDaySession(programDayInput(programDay, program.plan), snapshot, { adaptiveTrainingEnabled });
      return repeatPrevious(withAcceptedLifts(programDay.id, proposal, week));
    },
    [activeProgramQ.data, planningSeed, canShowPlans, repeatPrevious, withAcceptedLifts, weekSessionVolume, adaptiveTrainingEnabled],
  );

  /**
   * Day the user asked to preview. The preview opens once the plan may be frozen, and is rebuilt
   * if a session closes while it is open.
   */
  const [previewDay, setPreviewDay] = useState<any | null>(null);
  const [pendingPlanToken, setPendingPlanToken] = useState<string | null>(null);
  const openPreview = useCallback((programDay: any) => {
    setSelectedProgramDay(programDay);
    setPreviewDay(programDay);
  }, []);
  const closePreview = useCallback(() => {
    setShowPreview(false);
    setPendingPlan(null);
    setPreviewDay(null);
  }, []);
  useEffect(() => {
    if (!previewDay || planGate !== 'ready') return;
    const plan = buildPlanForProgramDay(previewDay);
    if (!plan) return;
    setPendingPlan(plan);
    setPendingPlanToken(planToken);
    setShowPreview(true);
    // One build per request and per history read; other inputs do not replace an open preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewDay, planGate, planToken]);

  const handleUsePreviousPrescriptions = useCallback(async () => {
    setLoadingPrevious(true);
    try {
      setPreviousPrescriptions(await getPreviousPrescriptions());
    } catch (e) {
      logger.warn('[TrainingScreen] previous prescriptions unavailable', e);
      // Nothing is guessed: every loaded exercise asks for its weight.
      setPreviousPrescriptions({});
    } finally {
      setLoadingPrevious(false);
    }
  }, []);

  // Sync offline queue on mount
  useEffect(() => {
    (async () => {
      try {
        const queueSize = await getQueueSize();
        if (queueSize > 0) {
          await replayTrainingOfflineQueueAndRefreshUI();
        }
      } catch (e) {
        if (__DEV__) logger.debug('[TrainingScreen] replay offline queue', e);
      }
    })();
  }, []);

  // Bucket 5: Post-setup reconcile - show loading state for N seconds after setup completion
  const isInPostSetupReconcile = isPostSetupReconcileActive(setupJustCompletedAt, Date.now());
  const shouldShowLoading =
    !planLoadGaveUp &&
    (isInPostSetupReconcile ||
      profileQ.isLoading ||
      activeProgramQ.isLoading ||
      (isInPostSetupReconcile && (profileQ.isFetching || activeProgramQ.isFetching)));

  // ✅ FIX: hook must always run (never after early returns)
  useEffect(() => {
    if (setupJustCompletedAt !== null && profileQ.data && activeProgramQ.data) {
      setSetupJustCompletedAt(null);
    }
  }, [setupJustCompletedAt, profileQ.data, activeProgramQ.data]);

  useEffect(() => {
    if (setupJustCompletedAt == null) return;
    const remaining = POST_SETUP_RECONCILE_MS - (Date.now() - setupJustCompletedAt);
    const timer = setTimeout(() => setSetupJustCompletedAt(null), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [setupJustCompletedAt]);

  useEffect(() => {
    const waiting = profileQ.isLoading || activeProgramQ.isLoading || isInPostSetupReconcile;
    if (!waiting) {
      planLoadWaitStartedRef.current = null;
      setPlanLoadGaveUp(false);
      return;
    }
    if (planLoadWaitStartedRef.current == null) planLoadWaitStartedRef.current = Date.now();
    const remaining = 8_000 - (Date.now() - planLoadWaitStartedRef.current);
    const timer = setTimeout(() => setPlanLoadGaveUp(true), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [profileQ.isLoading, activeProgramQ.isLoading, isInPostSetupReconcile]);

  // Start new session
  const startSessionMutation = useMutation({
    mutationFn: async ({
      plan,
      programDay,
      notificationMode,
      prepSessionId,
      prepSeconds,
      guidedPreflight: guidedPreflightRecord,
    }: {
      plan: SessionPlan;
      programDay: any;
      notificationMode: 'normal' | 'guided';
      /** Pre-generated ID from guided-prep flow; if absent a new one is generated */
      prepSessionId?: string;
      /** Prep countdown duration — first-set notification scheduled after DB write */
      prepSeconds?: number;
      /** N-0075 A4: decision_trace.guidedPreflight (guided starts and explicit Normal fallbacks). */
      guidedPreflight?: Record<string, unknown>;
    }) => {
      assertStartableProgramme(plan);
      const sessionId = prepSessionId ?? `training_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const program = activeProgramQ.data;

      // GoalWeights -> Record<string, number>
      const goalsRecord: Record<string, number> = ({ ...(plan.goals as any) } as unknown) as Record<
        string,
        number
      >;

      await createTrainingSession({
        id: sessionId,
        mode: 'timed',
        goals: goalsRecord,
        startedAt: new Date().toISOString(),
        programId: program?.id,
        programDayId: programDay.id,
        weekIndex: programDay.week_index,
        dayIndex: programDay.day_index,
        sessionTypeLabel: programDay.label,
      });

      void markTrainingSessionStartForHealthConnect();
      syncSessionActivity(sessionId, {
        startedAt: new Date().toISOString(),
        label: programDay.label ?? null,
        run: plan.template === 'run',
      }).catch((e) => logger.warn('[IDLE_CLOSE] start not recorded', e));

      await updateTrainingSession(sessionId, {
        decisionTrace: {
          notificationMode,
          ...(guidedPreflightRecord ? { guidedPreflight: guidedPreflightRecord } : {}),
          planningProfile: {
            goals: plan.goals, equipment_access: plan.constraints.availableEquipment,
            constraints: { injuries: plan.constraints.injuries, forbiddenMovements: plan.constraints.forbiddenMovements, preferences: plan.constraints.preferences },
            experienceLevel: plan.userState.experienceLevel, baselines: plan.userState.estimated1RM, baselineUpdatedAt: plan.userState.baselineUpdatedAt,
          },
          ...(plan.template === 'run'
            ? { run: true, runTargetMinutes: plan.estimatedDurationMinutes }
            : {}),
        },
      });

      // Confirmed plan, snapshotted once. The session row already has started_at.
      // A later rebuild must use plannedItemsForSession and keep this snapshot.
      const items = materializePlannedSessionItems(sessionId, plan);

      await createTrainingSessionItems(sessionId, items);

      if (plan.template === 'run') {
        const { beginRunSession } = await import('@/lib/training/runSession');
        await beginRunSession(sessionId);
      } else if (notificationMode === 'guided' && prepSessionId && prepSeconds && prepSeconds > 0) {
        await scheduleGuidedTrainingSessionStart(sessionId, {
          delaySeconds: prepSeconds,
          deferReconcile: true,
        });
        await reconcileNotifications();
      }

      await logTrainingEvent('training_session_generated', {
        sessionId,
        programDayId: programDay.id,
        label: programDay.label,
        exercisesCount: plan.exercises.length,
      }).catch((e) => { if (__DEV__) logger.debug('[TrainingScreen]', e); });

      return { sessionId, plan };
    },
    onSuccess: (data, variables) => {
      closePreview();
      setSelectedProgramDay(null);
      qc.invalidateQueries({ queryKey: ['training:sessions'] });
      qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
      qc.invalidateQueries({ queryKey: ['training:sessions:analytics'] });

      if (variables.prepSessionId) {
        // Prep-mode: session was created during the countdown.
        // If the countdown already completed, activate now; otherwise onComplete handles it.
        if (prepOnCompleteCalledRef.current) {
          promotePrepPrompt(data.sessionId);
          setActiveSessionId(data.sessionId);
          setShowGuidedPrep(false);
          setGuidedPrepPayload(null);
          prepOnCompleteCalledRef.current = false;
        }
        // If prep still in progress: onComplete will call setActiveSessionId(prepSessionId)
        return;
      }

      // Normal (non-prep) flow
      setActiveSessionId(data.sessionId);
      setShowGuidedPrep(false);
      setGuidedPrepPayload(null);
    },
    onError: (error: any, variables) => {
      // Close prep screen on error so user isn't stuck
      setShowGuidedPrep(false);
      setGuidedPrepPayload(null);
      prepOnCompleteCalledRef.current = false;
      // Cancel the pre-scheduled first-set notification if any
      if (variables.prepSessionId) {
        clearTrainingIntentsForSession(variables.prepSessionId)
          .then(() => reconcileNotifications())
          .catch((e) => {
            if (__DEV__) logger.debug('[TrainingScreen] clear intents after start error', e);
          });
      }
      logger.warn('Failed to start training session', {
        message: error?.message,
        stack: error?.stack,
      });
      Alert.alert(
        'Couldn\'t start session',
        (error?.message === 'Network request failed' || /network request failed/i.test(String(error?.message ?? '')))
          ? 'No connection to the server. Check Wi‑Fi/mobile data and try again. A watch “tap to start” alert without Done buttons is not a real session — ignore it and retry from the phone.'
          : (error?.message || 'Something went wrong. Check your connection and try again.'),
        [
          { text: 'OK', style: 'cancel', onPress: closePreview },
          {
            text: 'Try again',
            onPress: () => {
              if (!variables || !enterSingleFlight(startInFlightRef)) return;
              setStartInFlight(true);
              startSessionMutation.mutate(variables);
            },
          },
        ]
      );
    },
    onSettled: () => {
      releaseStartFlight();
    },
  });

  const handleDayPress = useCallback(
    (programDay: any) => {
      // FIX: Check for active session before allowing new session preview
      if (inProgressSession) {
        Alert.alert(
          'Session in progress',
          `You have an active session from ${new Date(inProgressSession.started_at).toLocaleDateString()}. What would you like to do?`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Resume session', onPress: () => setActiveSessionId(inProgressSession.id) },
            { text: 'End & save', onPress: async () => {
              // End the active session first, then allow preview
              // Note: User will need to confirm starting new session after ending current one
              try {
                await endInProgressSessionWithOptionalEnergySummary(inProgressSession);
                await qc.invalidateQueries({ queryKey: ['training:sessions'] });
                await qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
                await qc.invalidateQueries({ queryKey: ['training:sessions:analytics'] });
                // The preview opens once history has been read again with that session closed.
                openPreview(programDay);
              } catch (error: any) {
                logger.warn('Failed to end active session', error);
                Alert.alert('Error', 'Failed to end active session. Please try again.');
              }
            }},
            {
              text: 'Cancel & delete',
              style: 'destructive',
              onPress: async () => {
                try {
                  const activeId = inProgressSession.id;
                  // Clear training intents to prevent stale notifications
                  await clearTrainingIntentsForSession(activeId);
                  await reconcileNotifications();

                  // Clear any buffered writes for this session (feature-flagged, safe regardless)
                  await clearBufferedSessionWrites(activeId);

                  await deleteTrainingSession(activeId);
                  await qc.invalidateQueries({ queryKey: ['training:sessions'] });
                  await qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
                  await qc.invalidateQueries({ queryKey: ['training:sessions:analytics'] });
                  await qc.invalidateQueries({ queryKey: ['training:session', activeId] });
                  setActiveSessionId(null);

                  noteSessionClosed(activeId);
                  openPreview(programDay);
                } catch (error: any) {
                  logger.error('Failed to cancel & delete active session', error);
                  Alert.alert('Error', error?.message || 'Failed to cancel and delete session. Please try again.');
                }
              },
            },
          ]
        );
        return;
      }

      openPreview(programDay);
      if (planGate === 'history_unavailable') {
        Alert.alert(
          'Couldn\'t load your training history',
          'Retry, or repeat the last prescription for each exercise.',
          [
            { text: 'Cancel', style: 'cancel', onPress: closePreview },
            { text: 'Use my last prescriptions', onPress: () => void handleUsePreviousPrescriptions() },
            { text: 'Retry', onPress: () => void refetchHistory() },
          ],
        );
      }
    },
    [openPreview, closePreview, inProgressSession, qc, planGate, handleUsePreviousPrescriptions, refetchHistory],
  );

  /** N-0075 A4: run (or re-run) the guided preflight shown in Session Preview. */
  const refreshGuidedPreflight = useCallback(async (): Promise<GuidedPreflightResult | null> => {
    setPreflightRunning(true);
    try {
      const result = await runGuidedPreflight();
      setGuidedPreflight(result);
      return result;
    } catch (error) {
      logger.warn('[GUIDED_PREFLIGHT] run failed', error);
      return null;
    } finally {
      setPreflightRunning(false);
    }
  }, []);

  // Guided selected in Session Preview → show the checklist; re-check when the user comes back from settings.
  useEffect(() => {
    if (!showPreview || sessionMode !== 'guided') return;
    void refreshGuidedPreflight();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refreshGuidedPreflight();
    });
    return () => sub.remove();
  }, [showPreview, sessionMode, refreshGuidedPreflight]);

  const handlePreflightFix = useCallback(
    async (fix: GuidedPreflightFix) => {
      await runGuidedPreflightFix(fix);
      await refreshGuidedPreflight();
    },
    [refreshGuidedPreflight],
  );

  const handleSnoozeExactAlarm = useCallback(async () => {
    await snoozeExactAlarmWarning();
    await refreshGuidedPreflight();
  }, [refreshGuidedPreflight]);

  /**
   * Start from Session Preview. `startInNormal` is the explicit "Start in Normal" choice
   * shown when guided preflight has a block — guided is never downgraded silently.
   */
  const handleConfirmSession = useCallback(async (options?: { startInNormal?: boolean }) => {
    // N-0075 A3: latch before any await; a second tap is ignored until this start settles.
    if (!enterSingleFlight(startInFlightRef)) return;
    setStartInFlight(true);
    let handedToMutation = false;
    try {
    if (!pendingPlan || !selectedProgramDay) return;
    if (planGate !== 'ready' || pendingPlanToken !== planToken) {
      // Built before the latest close or history read: rebuild instead of freezing it.
      setPreviewDay({ ...selectedProgramDay });
      return;
    }
    try { assertStartableProgramme(pendingPlan); } catch (error) {
      Alert.alert('Programme needs review', error instanceof Error ? error.message : 'Review training setup before starting.');
      return;
    }

    // FIX: Double-check for active session before starting (defensive check)
    if (inProgressSession) {
      Alert.alert(
        'Session in progress',
        `You have an active session from ${new Date(inProgressSession.started_at).toLocaleDateString()}. Please resume or end it first.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Resume session', onPress: () => setActiveSessionId(inProgressSession.id) },
          {
            text: 'End & save',
            onPress: async () => {
              try {
                await endInProgressSessionWithOptionalEnergySummary(inProgressSession);
                await qc.invalidateQueries({ queryKey: ['training:sessions'] });
                await qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
                await qc.invalidateQueries({ queryKey: ['training:sessions:analytics'] });
                setActiveSessionId(null);
              } catch (error: any) {
                logger.warn('Failed to end active session', error);
                Alert.alert('Error', 'Failed to end active session. Please try again.');
              }
            },
          },
          {
            text: 'Cancel & delete',
            style: 'destructive',
            onPress: async () => {
              try {
                const activeId = inProgressSession.id;
                await clearTrainingIntentsForSession(activeId);
                await reconcileNotifications();
                await clearBufferedSessionWrites(activeId);
                await deleteTrainingSession(activeId);
                await qc.invalidateQueries({ queryKey: ['training:sessions'] });
                await qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
                await qc.invalidateQueries({ queryKey: ['training:sessions:analytics'] });
                await qc.invalidateQueries({ queryKey: ['training:session', activeId] });
                setActiveSessionId(null);
              } catch (error: any) {
                logger.error('Failed to cancel & delete active session', error);
                Alert.alert('Error', error?.message || 'Failed to cancel and delete session. Please try again.');
              }
            },
          },
        ]
      );
      return;
    }

    let modeToStart: 'normal' | 'guided' = sessionMode;
    let preflightRecord: Record<string, unknown> | undefined;
    if (sessionMode === 'guided') {
      // Fresh result at the moment of Start (the checklist may be minutes old).
      const preflight = await runGuidedPreflight();
      setGuidedPreflight(preflight);
      if (options?.startInNormal === true) {
        modeToStart = 'normal';
        preflightRecord = guidedPreflightTrace(preflight, 'normal_chosen_by_user');
      } else if (hasBlockingCheck(preflight)) {
        // Session Preview now lists the blocks with Fix and "Start in Normal".
        logger.debug('[GUIDED_START] blocked by preflight', {
          blocks: preflight.checks.filter((c) => c.status === 'block').map((c) => c.id),
        });
        return;
      } else {
        preflightRecord = guidedPreflightTrace(preflight, 'guided');
      }
    }

    const settings = await getUserSettings();
    const prepSeconds = (settings.guidedPrepSeconds ?? 30) as GuidedPrepSeconds;

    if (modeToStart === 'guided' && prepSeconds > 0) {
      const prepSessionId = `training_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      prepOnCompleteCalledRef.current = false;
      setGuidedPrepPayload({
        plan: pendingPlan,
        programDay: selectedProgramDay,
        notificationMode: modeToStart,
        prepSeconds,
        prepSessionId,
      });
      setShowPreview(false);
      setShowGuidedPrep(true);
      logger.debug('[GUIDED_START] guided prep countdown opening', { prepSeconds, prepSessionId });
      setPreviewDay(null);
      startSessionMutation.mutate({
        plan: pendingPlan,
        programDay: selectedProgramDay,
        notificationMode: modeToStart,
        prepSessionId,
        prepSeconds,
        guidedPreflight: preflightRecord,
      });
      handedToMutation = true;
      return;
    }

    setPreviewDay(null);
    startSessionMutation.mutate({
      plan: pendingPlan,
      programDay: selectedProgramDay,
      notificationMode: modeToStart,
      guidedPreflight: preflightRecord,
    });
    handedToMutation = true;
    } finally {
      // Mutation onSettled releases a handed-off start; every other exit releases here.
      if (!handedToMutation) releaseStartFlight();
    }
  }, [
    pendingPlan,
    selectedProgramDay,
    startSessionMutation,
    inProgressSession,
    sessionMode,
    releaseStartFlight,
    session?.user?.id,
  ]);

  const handleResumeSession = useCallback(() => {
    if (inProgressSession) {
      setActiveSessionId(inProgressSession.id);
    }
  }, [inProgressSession]);

  const weekNumber = useMemo(() => {
    // Planner week_index is the label. Until that week's days arrive, do not
    // guess from today: the visible range may already be a later week.
    const fromProgram = (programDaysWeekForUI as { week_index?: number | null }[]).find(
      (d) => typeof d?.week_index === 'number' && d.week_index > 0,
    )?.week_index;
    return typeof fromProgram === 'number' ? fromProgram : null;
  }, [programDaysWeekForUI]);

  // Missed session of the current week: an offer only. It needs that week on screen, its started
  // sessions and its plans; a session in progress hides it.
  const todayYMD = toYMD(new Date());
  const missedSuggestion = useMemo(() => {
    const [monday, sunday] = [toYMD(weekStart), toYMD(weekEnd)];
    if (inProgressSession || !missedChoices || !frozenWeekQ.isSuccess || todayYMD < monday || todayYMD > sunday) return null;
    const plansByDayIndex = new Map<number, SessionPlan>();
    for (const day of programDaysWeekForUI) {
      const plan = weekSessionVolume.plansByDate.get(String(day.date));
      if (plan) plansByDayIndex.set(day.day_index, plan);
    }
    if (!plansByDayIndex.size) return null;
    const later = programDaysFourWeekForUI.filter((day) => String(day.date) > sunday);
    const days: CatchUpDay[] = [...programDaysWeekForUI, ...later].map((day) => ({
      id: String(day.id), date: String(day.date), label: day.label,
      done: frozenWeekQ.data?.[day.id] !== undefined,
      plan: plansByDayIndex.get(day.day_index) ?? null,
    }));
    return suggestCatchUp({ days, today: todayYMD, weekStart: monday, weekEnd: sunday, resolvedDayIds: resolvedDayIds(missedChoices) });
  }, [weekStart, weekEnd, todayYMD, inProgressSession, missedChoices, frozenWeekQ.isSuccess, frozenWeekQ.data, programDaysWeekForUI, programDaysFourWeekForUI, weekSessionVolume.plansByDate]);

  const [missedBusy, setMissedBusy] = useState(false);
  /** Last answer, so it can be undone. */
  const [missedUndo, setMissedUndo] = useState<{ message: string; moves?: DateMove[]; choices?: MissedSessionChoices } | null>(null);
  const saveMissedChoices = useCallback(async (next: MissedSessionChoices) => {
    await saveMissedSessionChoices(next);
    qc.setQueryData(['training:missedSessionChoices', next.programId], next);
  }, [qc]);
  const answerMissed = useCallback(async (work: () => Promise<typeof missedUndo>) => {
    setMissedBusy(true);
    try {
      setMissedUndo(await work());
    } catch (e: any) {
      logger.warn('[MISSED_SESSION] change not saved', e);
      Alert.alert('Not changed', e?.message || 'Your plan could not be changed. Check your connection and try again.');
    } finally {
      // A swap is two writes; the week is read again whether both, one or none arrived.
      await qc.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith('training:programDays') });
      await qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
      setMissedBusy(false);
    }
  }, [qc]);
  const moveDays = useCallback(async (moves: DateMove[]) => {
    for (const move of moves) await moveProgramDay(move.dayId, move.to);
  }, []);

  // Find next session (first program day >= today)
  const nextSession = useMemo(() => {
    if (!programDaysFourWeekQ.data || programDaysFourWeekQ.data.length === 0) return null;
    if (!activeProgramQ.data) return null;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const sorted = [...(programDaysFourWeekQ.data as any[])]
      .filter((pd) => {
        const pdDate = new Date(pd.date);
        pdDate.setHours(0, 0, 0, 0);
        return pdDate >= today;
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    if (sorted.length === 0) return null;

    const nextDay = sorted[0];
    try {
      const plan =
        weekSessionVolume.plansByDate.get(String(nextDay.date)) ??
        buildPlanForProgramDay(nextDay);
      if (!plan) return null;
      return {
        programDay: nextDay,
        plan,
        date: new Date(nextDay.date),
      };
    } catch (error) {
      if (__DEV__) logger.debug('[TrainingScreen] next programme proposal unavailable', error);
      return null;
    }
  }, [programDaysFourWeekQ.data, activeProgramQ.data, weekSessionVolume, buildPlanForProgramDay]);

  useEffect(() => {
    let cancelled = false;
    const uid = session?.user?.id ?? null;
    if (!uid) {
      setShowTrainingFirstVisitGuide(false);
      return;
    }
    void (async () => {
      const dismissed = await isTrainingFirstVisitGuideDismissed(uid);
      if (!cancelled) setShowTrainingFirstVisitGuide(!dismissed);
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  const handleDismissTrainingFirstVisitGuide = useCallback(async () => {
    setShowTrainingFirstVisitGuide(false);
    await dismissTrainingFirstVisitGuide(session?.user?.id);
  }, [session?.user?.id]);

  if (showSetup) {
    return (
      <TrainingSetupScreen
        onComplete={async (reason = 'saved') => {
          setShowSetup(false);

          // Prevent "Loading your updated plan..." loop for delete/close actions.
          const shouldReconcileAsSaved = reason === 'saved';
          setSetupJustCompletedAt(shouldReconcileAsSaved ? Date.now() : null);

          if (reason === 'deleted') {
            const openId = activeSessionIdRef.current ?? (inProgressSession?.id ? String(inProgressSession.id) : null);
            if (openId) dismissedResumeSessionIdRef.current = openId;
            setActiveSessionId(null);
            closePreview();
            staleProgramInvalidatedRef.current = null;
            qc.removeQueries({ queryKey: ['training:profile'] });
            qc.removeQueries({ queryKey: ['training:activeProgram'] });
            qc.removeQueries({ queryKey: ['training:programDays:week'] });
            qc.removeQueries({ queryKey: ['training:programDays:fourWeek'] });
          }

          if (reason === 'closed') return;

          await qc.invalidateQueries({ queryKey: ['training:profile'] });
          await qc.invalidateQueries({ queryKey: ['training:activeProgram'] });
          await qc.invalidateQueries({ queryKey: ['training:programDays:week'] });
          await qc.invalidateQueries({ queryKey: ['training:programDays:fourWeek'] });
        }}
      />
    );
  }

  if (showAnalytics) {
    return <TrainingAnalyticsScreen onClose={() => setShowAnalytics(false)} />;
  }

  if (activeSessionView === 'ready' && activeSessionId && activeSessionQ.data) {
    return (
      <TrainingSessionView
        sessionId={activeSessionId}
        sessionData={activeSessionQ.data}
        notificationMode={
          (activeSessionQ.data?.session as any)?.decision_trace?.notificationMode === 'guided'
            ? 'guided'
            : 'normal'
        }
        notificationAction={pendingNotificationAction ?? undefined}
        onNotificationActionHandled={() => setPendingNotificationAction(null)}
        onComplete={() => {
          if (activeSessionId) dismissedResumeSessionIdRef.current = activeSessionId;
          setActiveSessionId(null);
          qc.invalidateQueries({ queryKey: ['training:sessions'] });
          qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
          qc.invalidateQueries({ queryKey: ['training:sessions:analytics'] });
        }}
        onCancel={() => {
          if (activeSessionId) dismissedResumeSessionIdRef.current = activeSessionId;
          setActiveSessionId(null);
          qc.invalidateQueries({ queryKey: ['training:frozenWeek'] });
        }}
      />
    );
  }

  // Settled empty queries clear `activeSessionId` (missing). Only pending shows a spinner.
  if (activeSessionId && (activeSessionView === 'error' || activeSessionView === 'loading')) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: RECLAIM_SCREEN_HORIZONTAL,
        }}
      >
        {activeSessionView === 'error' ? (
          <>
            <Text style={{ color: theme.colors.onSurface, textAlign: 'center', marginBottom: 12 }}>
              Couldn’t load this session. Check your connection.
            </Text>
            <Button mode="contained" onPress={() => activeSessionQ.refetch()}>
              Try again
            </Button>
            <Button
              mode="text"
              onPress={() => {
                dismissedResumeSessionIdRef.current = activeSessionId;
                setActiveSessionId(null);
              }}
              style={{ marginTop: 8 }}
            >
              Back to training
            </Button>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" />
            <Text style={{ marginTop: appTheme.spacing.md, color: theme.colors.onSurfaceVariant }}>
              Opening session…
            </Text>
            <Button
              mode="text"
              onPress={() => {
                dismissedResumeSessionIdRef.current = activeSessionId;
                setActiveSessionId(null);
              }}
              style={{ marginTop: 16 }}
            >
              Cancel
            </Button>
          </>
        )}
      </View>
    );
  }

  if (shouldShowLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <ActivityIndicator size="large" />
        <Text style={{ marginTop: appTheme.spacing.md, color: theme.colors.onSurfaceVariant }}>
          {isInPostSetupReconcile ? 'Loading your updated plan...' : 'Loading...'}
        </Text>
      </View>
    );
  }

  // Guardrails - canonical setup CTA
  if (!activeProgramQ.data) {
    const hasError = profileQ.isError || activeProgramQ.isError;

    if (hasError) {
      return (
        <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[
              tabScroll,
              { justifyContent: 'center', alignItems: 'center' },
            ]}
          >
            <InformationalCard marginBottom={0} style={utilitySurface}>
              <FeatureCardHeader icon="alert-circle" title="Unable to load training plan" />
              <Text style={{ marginTop: 8, marginBottom: 12, color: theme.colors.onSurfaceVariant }}>
                There was an error loading your training profile. Please try again.
              </Text>
              {__DEV__ && (
                <Text style={{ marginBottom: 12, color: theme.colors.error, fontSize: 12 }}>
                  Profile: {profileQ.isError ? 'error' : 'ok'} | Program:{' '}
                  {activeProgramQ.isError ? 'error' : 'ok'}
                </Text>
              )}
              <Button
                mode="contained"
                onPress={() => {
                  qc.invalidateQueries({ queryKey: ['training:profile'] });
                  qc.invalidateQueries({ queryKey: ['training:activeProgram'] });
                }}
                buttonColor={theme.colors.primary}
                textColor={theme.colors.onPrimary}
                style={primaryCapsule.style}
                contentStyle={primaryCapsule.contentStyle}
                labelStyle={[primaryCapsule.labelStyle, { color: theme.colors.onPrimary }]}
              >
                Retry
              </Button>
            </InformationalCard>
          </ScrollView>
        </View>
      );
    }

    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={tabScroll}
        >
          <InformationalCard marginBottom={0} style={utilitySurface}>
            <FeatureCardHeader icon="dumbbell" title="Training Setup" subtitle="Get started in 60 seconds" />
            <Text style={{ marginTop: 8, marginBottom: 12, color: theme.colors.onSurfaceVariant }}>
              {!profileQ.data
                ? 'Set up your training profile to get personalized workout recommendations based on your goals, equipment, and experience level.'
                : 'Create your 4-week training program to get started.'}
            </Text>
            <Button
              mode="contained"
              onPress={() => setShowSetup(true)}
              buttonColor={theme.colors.primary}
              textColor={theme.colors.onPrimary}
              style={primaryCapsule.style}
              contentStyle={primaryCapsule.contentStyle}
              labelStyle={[primaryCapsule.labelStyle, { color: theme.colors.onPrimary }]}
            >
              {!profileQ.data ? 'Start setup' : 'Create program'}
            </Button>
          </InformationalCard>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {/* Tab switcher + Edit Program button */}
      <View
        style={{
          paddingHorizontal: RECLAIM_SCREEN_HORIZONTAL,
          paddingTop: RECLAIM_SCREEN_TOP_INSET,
          paddingBottom: appTheme.spacing.sm,
          flexDirection: 'row',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <View style={{ flex: 1, flexDirection: 'row', gap: 8, minWidth: 0 }} accessibilityRole="tablist">
          <Button
            mode={activeTab === 'today' ? 'contained' : 'outlined'}
            onPress={() => setActiveTab('today')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'today' }}
            accessibilityLabel="Today"
            buttonColor={activeTab === 'today' ? theme.colors.primary : undefined}
            textColor={activeTab === 'today' ? theme.colors.onPrimary : undefined}
            style={[{ flex: 1, minWidth: 0 }, activeTab === 'today' ? primaryCapsule.style : tertiaryCapsule.style]}
            contentStyle={[
              activeTab === 'today' ? primaryCapsule.contentStyle : tertiaryCapsule.contentStyle,
              { paddingHorizontal: 10 },
            ]}
            labelStyle={
              activeTab === 'today'
                ? [primaryCapsule.labelStyle, { color: theme.colors.onPrimary }]
                : tertiaryCapsule.labelStyle
            }
          >
            Today
          </Button>
          <Button
            mode={activeTab === 'history' ? 'contained' : 'outlined'}
            onPress={() => setActiveTab('history')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'history' }}
            accessibilityLabel="History"
            buttonColor={activeTab === 'history' ? theme.colors.primary : undefined}
            textColor={activeTab === 'history' ? theme.colors.onPrimary : undefined}
            style={[{ flex: 1, minWidth: 0 }, activeTab === 'history' ? primaryCapsule.style : tertiaryCapsule.style]}
            contentStyle={[
              activeTab === 'history' ? primaryCapsule.contentStyle : tertiaryCapsule.contentStyle,
              { paddingHorizontal: 10 },
            ]}
            labelStyle={
              activeTab === 'history'
                ? [primaryCapsule.labelStyle, { color: theme.colors.onPrimary }]
                : tertiaryCapsule.labelStyle
            }
          >
            History
          </Button>
        </View>
        <View style={{ flexDirection: 'row', flexShrink: 0 }}>
          <IconButton
            icon="chart-line"
            size={22}
            onPress={() => setShowAnalytics(true)}
            accessibilityLabel="View analytics"
          />
          <IconButton
            icon="cog"
            size={22}
            onPress={() => setShowSetup(true)}
            accessibilityLabel="Edit training program"
          />
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: RECLAIM_SCREEN_HORIZONTAL,
          paddingTop: 0,
          paddingBottom: tabScroll.paddingBottom,
        }}
      >
        {activeTab === 'today' ? (
          <>
            <AlertSetupCard />
            {idleClosed.length > 0 ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <InformationalCard marginBottom={0} style={utilitySurface}>
                  {idleClosed.map((closed) => (
                    <View
                      key={closed.sessionId}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: appTheme.spacing.sm }}
                    >
                      <Text variant="bodyMedium" style={{ flex: 1, color: theme.colors.onSurface }}>
                        {formatIdleClosedMessage(closed)}
                      </Text>
                      <Button
                        mode="text"
                        compact
                        loading={reopeningId === closed.sessionId}
                        // One open session at a time.
                        disabled={reopeningId != null || inProgressSession != null}
                        onPress={() => void handleReopenIdleClosed(closed.sessionId)}
                        accessibilityLabel={`Reopen ${closed.label ?? ''} session`.replace('  ', ' ')}
                      >
                        Reopen
                      </Button>
                    </View>
                  ))}
                </InformationalCard>
              </View>
            ) : null}
            {historyGate === 'history_unavailable' && !previousPrescriptions && !inProgressSession ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <ActionCard marginBottom={0}>
                  <FeatureCardHeader icon="cloud-off-outline" title="Couldn't load your training history" />
                  <Text style={{ marginTop: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>
                    Your next weights depend on it, so no session has been planned. Retry, or repeat the last
                    prescription for each exercise.
                  </Text>
                  <Button
                    mode="contained"
                    onPress={() => void refetchHistory()}
                    loading={lastPerfSeedQ.isFetching}
                    disabled={lastPerfSeedQ.isFetching || loadingPrevious}
                    buttonColor={theme.colors.primary}
                    textColor={theme.colors.onPrimary}
                    style={[primaryCapsule.style, { marginTop: appTheme.spacing.md }]}
                    contentStyle={primaryCapsule.contentStyle}
                    labelStyle={[primaryCapsule.labelStyle, { color: theme.colors.onPrimary }]}
                  >
                    Retry
                  </Button>
                  <Button
                    mode="text"
                    onPress={() => void handleUsePreviousPrescriptions()}
                    loading={loadingPrevious}
                    disabled={lastPerfSeedQ.isFetching || loadingPrevious}
                    style={{ marginTop: appTheme.spacing.xs }}
                  >
                    Use my last prescriptions
                  </Button>
                </ActionCard>
              </View>
            ) : previewDay && !showPreview && planGate === 'waiting' ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <InformationalCard marginBottom={0} style={utilitySurface}>
                  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                    Loading your training history…
                  </Text>
                </InformationalCard>
              </View>
            ) : null}
            {missedUndo && !inProgressSession ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <InformationalCard marginBottom={0} style={utilitySurface}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: appTheme.spacing.sm }}>
                    <Text variant="bodyMedium" style={{ flex: 1, color: theme.colors.onSurface }}>{missedUndo.message}</Text>
                    <Button
                      mode="text"
                      compact
                      disabled={missedBusy}
                      onPress={() => void answerMissed(async () => {
                        if (missedUndo.moves) {
                          await moveDays([...missedUndo.moves].reverse().map((move) => ({ ...move, from: move.to, to: move.from })));
                        }
                        if (missedUndo.choices) await saveMissedChoices(missedUndo.choices);
                        return null;
                      })}
                    >
                      Undo
                    </Button>
                  </View>
                </InformationalCard>
              </View>
            ) : null}
            {missedSuggestion ? (
              <MissedSessionCard
                suggestion={missedSuggestion}
                today={todayYMD}
                busy={missedBusy}
                onReschedule={() => void answerMissed(async () => {
                  const moves = missedSuggestion.reschedule!.moves;
                  await moveDays(moves);
                  return { moves, message: moves.map((move) => `${move.label} is now ${move.to === todayYMD ? 'today' : `on ${weekdayName(move.to)}`}.`).join(' ') };
                })}
                onSpread={() => void answerMissed(async () => {
                  const before = missedChoices ?? emptyChoices(activeProgramQ.data!.id);
                  const day = programDaysWeekForUI.find((entry) => String(entry.id) === missedSuggestion.missed.id)!;
                  await saveMissedChoices({ ...before, spread: [...before.spread, {
                    missedDayId: missedSuggestion.missed.id, label: missedSuggestion.missed.label, weekIndex: day.week_index, dayIndex: day.day_index,
                    lifts: missedSuggestion.spread!.map(({ exerciseId, sets, dayId }) => ({ exerciseId, sets, dayId })),
                  }] });
                  return { choices: before, message: `The main lifts from ${missedSuggestion.missed.label} were added to your next sessions.` };
                })}
                onLeave={() => void answerMissed(async () => {
                  const before = missedChoices ?? emptyChoices(activeProgramQ.data!.id);
                  await saveMissedChoices({ ...before, left: [...before.left, missedSuggestion.missed.id] });
                  return null;
                })}
              />
            ) : null}
            {inProgressSession ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <ActionCard marginBottom={0}>
                  <FeatureCardHeader icon="dumbbell" title="Session in progress" />
                  <Text
                    style={{
                      marginTop: appTheme.spacing.sm,
                      marginBottom: appTheme.spacing.md,
                      color: theme.colors.onSurfaceVariant,
                    }}
                  >
                    You have an active session. Resume to continue logging sets.
                  </Text>
                  <Button
                    mode="contained"
                    onPress={handleResumeSession}
                    buttonColor={theme.colors.primary}
                    textColor={theme.colors.onPrimary}
                    style={primaryCapsule.style}
                    contentStyle={primaryCapsule.contentStyle}
                    labelStyle={[primaryCapsule.labelStyle, { color: theme.colors.onPrimary }]}
                  >
                    Resume session
                  </Button>
                </ActionCard>
              </View>
            ) : nextSession ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <Card
                  mode="elevated"
                  style={[
                    guidedShell as any,
                    { borderRadius: appTheme.borderRadius.xl },
                  ]}
                  onPress={() => handleDayPress(nextSession.programDay)}
                >
                  <Card.Content style={{ padding: appTheme.spacing.md }}>
                    <View
                      style={{
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        marginBottom: appTheme.spacing.sm,
                        gap: appTheme.spacing.sm,
                      }}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          variant="titleMedium"
                          style={{
                            fontWeight: '700',
                            color: theme.colors.onPrimaryContainer,
                            marginBottom: appTheme.spacing.xs,
                          }}
                        >
                          Next Session
                        </Text>

                        <Text
                          variant="bodySmall"
                          style={{ color: theme.colors.onPrimaryContainer, marginBottom: appTheme.spacing.xs }}
                        >
                          {(() => {
                            const day = nextSession.programDay;
                            if (day.week_index && day.day_index !== undefined) {
                              return `Week ${day.week_index} • Day ${day.day_index} — ${day.label}`;
                            }
                            return day.label;
                          })()}
                        </Text>

                        {(() => {
                          const today = new Date();
                          today.setHours(0, 0, 0, 0);
                          const sessionDate = new Date(nextSession.date);
                          sessionDate.setHours(0, 0, 0, 0);

                          let dateLabel = 'Today';
                          if (!isSameDay(sessionDate, today)) {
                            const tomorrow = addDays(today, 1);
                            if (isSameDay(sessionDate, tomorrow)) {
                              dateLabel = 'Tomorrow';
                            } else {
                              dateLabel = sessionDate.toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                              });
                            }
                          }

                          return (
                            <Text variant="bodySmall" style={{ color: theme.colors.onPrimaryContainer, opacity: 0.8 }}>
                              {dateLabel}
                            </Text>
                          );
                        })()}
                      </View>

                      <View
                        style={{
                          flexDirection: 'row',
                          gap: appTheme.spacing.xs,
                          flexWrap: 'wrap',
                          justifyContent: 'flex-start',
                          alignItems: 'center',
                        }}
                      >
                        {getPrimaryIntentLabels((nextSession.programDay.intents || []) as MovementIntent[], 2).map(
                          (label, idx) => (
                            <Chip
                              key={`next_${idx}`}
                              mode="flat"
                              compact
                              textStyle={{
                                fontSize: 10,
                                fontWeight: '600',
                                color: theme.colors.onPrimary,
                              }}
                              style={{
                                backgroundColor: theme.colors.primary,
                                maxWidth: '100%',
                              }}
                            >
                              {label}
                            </Chip>
                          ),
                        )}
                      </View>
                    </View>

                    {nextSession.plan.estimatedDurationMinutes ? (
                      <Text
                        variant="bodySmall"
                        style={{
                          color: theme.colors.onPrimaryContainer,
                          opacity: 0.8,
                          marginBottom: appTheme.spacing.sm,
                        }}
                      >
                        {formatEstimatedDuration(nextSession.plan.estimatedDurationMinutes)}
                      </Text>
                    ) : null}

                    <Button
                      mode="contained"
                      compact
                      onPress={() => handleDayPress(nextSession.programDay)}
                      style={[primaryCapsule.style, { marginTop: appTheme.spacing.xs }]}
                      contentStyle={primaryCapsule.contentStyle}
                      labelStyle={primaryCapsule.labelStyle}
                      buttonColor={theme.colors.primary}
                      textColor={theme.colors.onPrimary}
                    >
                      {(() => {
                        const today = new Date();
                        today.setHours(0, 0, 0, 0);
                        const sessionDate = new Date(nextSession.date);
                        sessionDate.setHours(0, 0, 0, 0);
                        if (isSameDay(sessionDate, today)) return 'Start';
                        if (isPast(sessionDate, today)) return 'Review';
                        return 'Preview';
                      })()}
                    </Button>
                  </Card.Content>
                </Card>
              </View>
            ) : null}

            {showTrainingFirstVisitGuide && !inProgressSession ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <InformationalCard icon="information-outline" marginBottom={0} style={utilitySurface}>
                  <Text variant="titleMedium" style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                    Your training plan
                  </Text>
                  {nextSession ? (
                    <Text variant="bodySmall" style={{ marginTop: 8, color: theme.colors.onSurfaceVariant, lineHeight: 20 }}>
                      The rest of your week is in <Text style={{ fontWeight: '600', color: theme.colors.onSurface }}>This week</Text>{' '}
                      below—tap any day to preview or start.
                    </Text>
                  ) : (
                    <Text variant="bodySmall" style={{ marginTop: 8, color: theme.colors.onSurfaceVariant, lineHeight: 20 }}>
                      Tap a day in <Text style={{ fontWeight: '600', color: theme.colors.onSurface }}>This week</Text> below to
                      preview or start a session.
                    </Text>
                  )}
                  <Button
                    mode="text"
                    onPress={() => void handleDismissTrainingFirstVisitGuide()}
                    textColor={theme.colors.primary}
                    style={[ghostCapsule.style, { marginTop: 10, alignSelf: 'flex-start' }]}
                    contentStyle={ghostCapsule.contentStyle}
                    labelStyle={ghostCapsule.labelStyle}
                  >
                    Got it
                  </Button>
                </InformationalCard>
              </View>
            ) : null}

            {/* Current Week header + navigation */}
                       <View style={{ marginBottom: appTheme.spacing.md }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  marginBottom: appTheme.spacing.sm,
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <View style={{ flex: 1, minWidth: 160 }}>
                  <Text variant="titleMedium" style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                    This Week
                  </Text>
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {weekNumber != null ? `Week ${weekNumber} • ` : ''}{weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – {weekEnd.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, flexShrink: 0 }}>
                  <Button
                    mode="outlined"
                    compact
                    onPress={() => setCurrentWeekAnchor((prev) => addDays(prev, -7))}
                    style={tertiaryCapsule.style}
                    contentStyle={[tertiaryCapsule.contentStyle, { minWidth: 64 }]}
                    labelStyle={tertiaryCapsule.labelStyle}
                  >
                    Prev
                  </Button>
                  <Button
                    mode="outlined"
                    compact
                    onPress={() => setCurrentWeekAnchor((prev) => addDays(prev, 7))}
                    style={tertiaryCapsule.style}
                    contentStyle={[tertiaryCapsule.contentStyle, { minWidth: 64 }]}
                    labelStyle={tertiaryCapsule.labelStyle}
                  >
                    Next
                  </Button>
                </View>
              </View>

              <WeeklyProgrammeReview entries={weekSessionVolume.summaryEntries} />
              {weekSessionVolume.weeklySetsLine ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: appTheme.spacing.sm }}>
                  {weekSessionVolume.weeklySetsLine}
                </Text>
              ) : null}

              {programDaysWeekQ.isLoading ? (
                <View style={{ paddingVertical: 16 }}>
                  <ActivityIndicator />
                </View>
              ) : (
                <WeekView
                  programDays={programDaysWeekForUI as any}
                  currentDate={currentWeekAnchor}
                  onDayPress={handleDayPress}
                />
              )}
            </View>

            {/* 4-Week Preview */}
            <View style={{ marginBottom: appTheme.spacing.lg }}>
              <Text
                variant="titleMedium"
                style={{ fontWeight: '700', marginBottom: appTheme.spacing.md, color: theme.colors.onSurface }}
              >
                4-Week Program
              </Text>

              {programDaysFourWeekQ.isLoading ? (
                <View style={{ paddingVertical: 16 }}>
                  <ActivityIndicator />
                </View>
              ) : (
                <FourWeekPreview programDays={programDaysFourWeekForUI as any} />
              )}
            </View>

            {/* Recent sessions */}
            {sessionsQ.isLoading ? (
              <View style={{ paddingVertical: 24 }}>
                <ActivityIndicator />
              </View>
            ) : sessionsQ.data && sessionsQ.data.length > 0 ? (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <Text
                  variant="titleMedium"
                  style={{ marginBottom: appTheme.spacing.md, fontWeight: '700', color: theme.colors.onSurface }}
                >
                  Recent sessions
                </Text>

                {(sessionsQ.data as any[]).slice(0, 5).map((s: any) => (
                  <Card
                    key={s.id}
                    mode="outlined"
                    style={{
                      marginBottom: appTheme.spacing.sm,
                      backgroundColor: theme.colors.surface,
                      borderRadius: appTheme.borderRadius.xl,
                    }}
                    onPress={() => {
                      setHistorySelectedSessionId(s.id);
                      setActiveTab('history');
                    }}
                  >
                    <Card.Content>
                      <Text variant="titleSmall" style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                        {s.started_at ? new Date(s.started_at).toLocaleDateString() : 'Session'}
                      </Text>
                      <Text
                        variant="bodySmall"
                        style={{ color: theme.colors.onSurfaceVariant, marginTop: appTheme.spacing.xs }}
                      >
                        {s.mode === 'timed' ? 'Timed' : 'Manual'} • {Object.keys(s.goals || {}).length} exercise{Object.keys(s.goals || {}).length === 1 ? '' : 's'}
                      </Text>
                    </Card.Content>
                  </Card>
                ))}
              </View>
            ) : null}
          </>
        ) : (
          <TrainingHistoryView sessions={(sessionsQ.data as any[]) || []} isLoading={sessionsQ.isLoading} />
        )}
      </ScrollView>

      {/* Session Preview Modal */}
      <SessionPreviewModal
        visible={showPreview}
        plan={pendingPlan}
        diagnosticLocation={pendingPlan?.weeklyValidation && selectedProgramDay && activeProgramQ.data ? {
          weekIndex: selectedProgramDay.week_index,
          dayKey: String(selectedProgramDay.day_index),
          slots: programDayInput(selectedProgramDay, activeProgramQ.data.plan).allocation?.slots,
        } : undefined}
        sessionMode={sessionMode}
        onSessionModeChange={setSessionMode}
        weeklySetsLine={weekSessionVolume.weeklySetsLine}
        onConfirm={() => void handleConfirmSession()}
        onStartInNormal={() => void handleConfirmSession({ startInNormal: true })}
        startDisabled={startInFlight || startSessionMutation.isPending || planGate !== 'ready' || pendingPlanToken !== planToken}
        guidedPreflight={sessionMode === 'guided' ? guidedPreflight : null}
        preflightRunning={preflightRunning}
        onPreflightFix={(fix) => void handlePreflightFix(fix)}
        onSnoozeExactAlarm={() => void handleSnoozeExactAlarm()}
        onCancel={closePreview}
      />

      {/* Guided prep countdown - gives time to lock phone before first-set notification */}
      <GuidedPrepScreen
        visible={showGuidedPrep}
        secondsTotal={guidedPrepPayload?.prepSeconds ?? 30}
        isStarting={startSessionMutation.isPending}
        onComplete={() => {
          const prepId = guidedPrepPayload?.prepSessionId;
          if (prepId) {
            // If the DB write already finished, activate now; otherwise mark the flag
            // so onSuccess activates as soon as the mutation resolves.
            if (!startSessionMutation.isPending) {
              promotePrepPrompt(prepId);
              setActiveSessionId(prepId);
              setShowGuidedPrep(false);
              setGuidedPrepPayload(null);
              prepOnCompleteCalledRef.current = false;
            } else {
              prepOnCompleteCalledRef.current = true;
            }
          }
        }}
        onCancel={() => {
          const prepId = guidedPrepPayload?.prepSessionId;
          if (prepId) {
            clearTrainingIntentsForSession(prepId)
              .then(() => reconcileNotifications())
              .catch((e) => {
                if (__DEV__) logger.debug('[TrainingScreen] clear intents on prep cancel', e);
              });
          }
          prepOnCompleteCalledRef.current = false;
          setGuidedPrepPayload(null);
          setShowGuidedPrep(false);
          setPendingPlan(null);
          setSelectedProgramDay(null);
        }}
      />
    </View>
  );
}
