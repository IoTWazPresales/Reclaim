// Training Setup Wizard - Collect user preferences for training
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  ScrollView,
  Alert,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, useTheme, Chip, TextInput, Card, Switch } from 'react-native-paper';
import { useAppTheme } from '@/theme';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { InformationalCard } from '@/components/ui';
import { FeatureCardHeader } from '@/components/ui/FeatureCardHeader';
import { reclaimChip } from '@/theme/reclaimVisualLanguage';
import { OutcomePreviewPanel } from '@/components/training/OutcomePreviewPanel';
import {
  upsertTrainingProfile,
  getTrainingProfile,
  createProgramInstance,
  createProgramDays,
  logTrainingEvent,
  getActiveProgramInstance,
  updateProgramInstance,
  deleteProgramPlan,
} from '@/lib/api';
import { logger } from '@/lib/logger';
import { buildFourWeekPlan, generateProgramDays } from '@/lib/training/programPlanner';
import { programmeWeekProposal } from '@/lib/training/programmeWeekProposal';
import { getUserSettings, updateUserSettings } from '@/lib/userSettings';
import { EQUIPMENT_GROUPS, FULL_GYM_IDS, shouldOfferNewEquipment } from '@/lib/training/equipmentOptions';
import { DEFAULT_DUMBBELL_INCREMENT_KG, DUMBBELL_INCREMENT_OPTIONS_KG } from '@/lib/training/exerciseLoadingProfile';
import { assertStartableProgramme } from '@/lib/training/buildProgramDaySession';
import type { ExperienceLevel, TrainingGoal } from '@/lib/training/types';
import { resolveExperienceLevel } from '@/lib/training/experienceLevel';
import {
  nextSetupStep,
  prevSetupStep,
  resolveRunningDistanceKm,
  resolveRunningGoal,
  resolveTrainingMode,
  type RunningGoal,
  type TrainingMode,
} from '@/lib/training/trainingMode';
import {
  mapExerciseIdToBaselineKey,
  denormalizeEquipmentId,
} from '@/lib/training/setupMappings';
import { mapBaselineKeyToExerciseId } from '@/lib/training/setupMappings';
import { prepareTrainingSetup, type TrainingSetupDraft } from '@/lib/training/setupDraft';
import { availableSplitPreferences, resolveSplitPreference, SPLIT_PREFERENCE_LABELS, UPPER_LOWER_TWO_DAY_NOTE, type SplitPreference } from '@/lib/training/splitPreference';
import { estimate1RM } from '@/lib/training/progression';
import { formatLocalDateYYYYMMDD } from '@/lib/training/dateUtils';
import { createWorkoutEventsForDates } from '@/lib/calendar';

type SetupStep = 'goals' | 'schedule' | 'equipment' | 'constraints' | 'baselines' | 'complete';

const GOALS: TrainingGoal[] = ['build_muscle', 'build_strength', 'lose_fat', 'get_fitter'];
const GOAL_LABELS: Record<TrainingGoal, string> = {
  build_muscle: 'Build Muscle',
  build_strength: 'Build Strength',
  lose_fat: 'Lose Fat',
  get_fitter: 'Get Fitter',
};

const CONSTRAINT_OPTIONS = [
  { id: 'no_overhead', label: 'No Overhead Pressing' },
  { id: 'knee_pain', label: 'Knee Pain' },
  { id: 'back_sensitive', label: 'Back Sensitive' },
  { id: 'shoulder_issues', label: 'Shoulder Issues' },
  { id: 'wrist_issues', label: 'Wrist Issues' },
];

const BASELINE_EXERCISES = [
  { id: 'bench_press', label: 'Bench Press', placeholder: 'e.g., 60kg' },
  { id: 'squat', label: 'Squat', placeholder: 'e.g., 100kg' },
  { id: 'deadlift', label: 'Deadlift', placeholder: 'e.g., 120kg' },
  { id: 'overhead_press', label: 'Overhead Press', placeholder: 'e.g., 40kg' },
  { id: 'row', label: 'Barbell Row', placeholder: 'e.g., 70kg' },
];

interface TrainingSetupScreenProps {
  onComplete?: (reason?: 'saved' | 'deleted' | 'closed') => void;
}

function clamp01(n: number) {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Custom progress bar (no react-native-paper dependency)
 * - avoids export/version/type lint issues entirely
 */
function ProgressLine({
  progress,
  height = 10,
  backgroundColor,
  fillColor,
  radius = 999,
}: {
  progress: number;
  height?: number;
  backgroundColor: string;
  fillColor: string;
  radius?: number;
}) {
  const p = clamp01(progress);

  return (
    <View
      style={{
        height,
        width: '100%',
        backgroundColor,
        borderRadius: radius,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          height: '100%',
          width: `${Math.round(p * 100)}%`,
          backgroundColor: fillColor,
          borderRadius: radius,
        }}
      />
    </View>
  );
}

export default function TrainingSetupScreen({ onComplete }: TrainingSetupScreenProps) {
  const theme = useTheme();
  const appTheme = useAppTheme();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const compactFooter = winW < 400;

  const [step, setStep] = useState<SetupStep>('goals');

  const [goals, setGoals] = useState<Record<TrainingGoal, number>>({
    build_muscle: 0.4,
    build_strength: 0.4,
    lose_fat: 0.1,
    get_fitter: 0.1,
  });

  // UI values: Mon=1 .. Sun=7
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 3, 5]); // Mon, Wed, Fri

  const [muscleFrequency, setMuscleFrequency] = useState<'once' | 'twice' | 'auto'>('auto');
  const [splitPreference, setSplitPreference] = useState<SplitPreference>('auto');

  const [timePreference, setTimePreference] = useState<'morning' | 'evening' | 'flexible'>('flexible');
  const [timeStart, setTimeStart] = useState(6);
  const [timeEnd, setTimeEnd] = useState(10);

  const [equipment, setEquipment] = useState<string[]>(['barbell', 'dumbbells', 'bench']);
  /** Null until the user picks one, so an untouched wizard never overwrites the saved setting. */
  const [dumbbellStep, setDumbbellStep] = useState<number | null>(null);
  const [constraints, setConstraints] = useState<string[]>([]);
  const [includeSkillWork, setIncludeSkillWork] = useState(false);
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>('beginner');
  const [trainingMode, setTrainingMode] = useState<TrainingMode>('strength');
  const [runningGoal, setRunningGoal] = useState<RunningGoal>('5k');
  const [runningDistanceKm, setRunningDistanceKm] = useState('');
  const [baselines, setBaselines] = useState<Record<string, number>>({});
  // Store reps per baseline exercise (default 5)
  const [baselineUpdatedAt, setBaselineUpdatedAt] = useState<Record<string, string>>({});
  const [baselineReps, setBaselineReps] = useState<Record<string, number>>({});
  const setupDraft: TrainingSetupDraft = {
    goals, selectedWeekdays, equipment, constraints, baselines, baselineReps, baselineUpdatedAt,
    muscleFrequency, splitPreference, experienceLevel, includeSkillWork, trainingMode, runningGoal, runningDistanceKm,
  };
  // Only options with an approved weekly policy for these days (strength mode) are shown.
  const splitOptions = availableSplitPreferences(selectedWeekdays.length, trainingMode);
  const effectiveSplit = resolveSplitPreference(splitPreference, selectedWeekdays.length, trainingMode);
  
  // UI-only state for advanced options accordion (collapsed by default)
  const [advancedOptionsExpanded, setAdvancedOptionsExpanded] = useState(false);
  const [deletingPlan, setDeletingPlan] = useState(false);

  // Guard against double submission (mutate can be invoked before isPending updates)
  const saveInFlightRef = useRef(false);

  // Load existing profile and active program for prefill
  const profileQ = useQuery({
    queryKey: ['training:profile'],
    queryFn: () => getTrainingProfile(),
    retry: false,
    staleTime: 30000,
  });

  const activeProgramQ = useQuery({
    queryKey: ['training:activeProgram'],
    queryFn: () => getActiveProgramInstance(),
    retry: false,
    staleTime: 30000,
  });

  const userSettingsQ = useQuery({ queryKey: ['user:settings'], queryFn: getUserSettings, staleTime: 60_000 });
  const shownDumbbellStep = dumbbellStep ?? userSettingsQ.data?.dumbbellIncrementKg ?? DEFAULT_DUMBBELL_INCREMENT_KG;
  /** Profiles saved before the leg machines and benches were offered. */
  const offerNewEquipment = !!profileQ.data && shouldOfferNewEquipment((profileQ.data.equipment_access ?? []).map(String));

  // Hydrate UI state from saved profile (prefill)
  useEffect(() => {
    if (!profileQ.data) return; // No profile yet, use defaults

    const profile = profileQ.data;

    // 1. Goals: use saved goals (already normalized)
    if (profile.goals && Object.keys(profile.goals).length > 0) {
      const hydratedGoals: Record<TrainingGoal, number> = {
        build_muscle: profile.goals.build_muscle || 0,
        build_strength: profile.goals.build_strength || 0,
        lose_fat: profile.goals.lose_fat || 0,
        get_fitter: profile.goals.get_fitter || 0,
      };
      // Ensure total is reasonable (if all zeros, keep defaults)
      const total = Object.values(hydratedGoals).reduce((sum, v) => sum + v, 0);
      if (total > 0) {
        setGoals(hydratedGoals);
      }
    }

    // 2. Schedule: weekdays from active program or profile
    if (activeProgramQ.data?.selected_weekdays && Array.isArray(activeProgramQ.data.selected_weekdays)) {
      setSelectedWeekdays(activeProgramQ.data.selected_weekdays);
    } else if (profile.days_per_week) {
      // Fallback: use default pattern based on days_per_week
      const defaults: Record<number, number[]> = {
        3: [1, 3, 5], // Mon, Wed, Fri
        4: [1, 2, 4, 6], // Mon, Tue, Thu, Sat
        5: [1, 2, 3, 4, 5], // Mon-Fri
      };
      setSelectedWeekdays(defaults[profile.days_per_week] || [1, 3, 5]);
    }

    // Muscle frequency preference from constraints.preferences
    if (profile.constraints?.preferences?.muscle_frequency_preference) {
      const freq = profile.constraints.preferences.muscle_frequency_preference;
      if (freq === 'once' || freq === 'twice' || freq === 'auto') {
        setMuscleFrequency(freq);
      }
    }
    const savedSplit = profile.constraints?.preferences?.splitPreference;
    if (savedSplit === 'full_body' || savedSplit === 'upper_lower') {
      setSplitPreference(savedSplit);
    }
    if (profile.constraints?.preferences?.includeSkillWork === true) {
      setIncludeSkillWork(true);
    }
    setExperienceLevel(resolveExperienceLevel(profile.constraints?.experienceLevel));
    setTrainingMode(resolveTrainingMode(profile.constraints?.trainingMode));
    const hydratedRunningGoal = resolveRunningGoal(profile.constraints?.runningGoal);
    if (hydratedRunningGoal) setRunningGoal(hydratedRunningGoal);
    const hydratedDistance = resolveRunningDistanceKm(profile.constraints?.runningDistanceKm);
    if (hydratedDistance !== undefined) setRunningDistanceKm(String(hydratedDistance));

    // Time preference from preferred_time_window
    if (profile.preferred_time_window) {
      const tw = profile.preferred_time_window;
      if (tw.morning) {
        setTimePreference('morning');
        if (tw.startRange !== undefined) setTimeStart(tw.startRange);
        if (tw.endRange !== undefined) setTimeEnd(tw.endRange);
      } else if (tw.evening) {
        setTimePreference('evening');
        if (tw.startRange !== undefined) setTimeStart(tw.startRange);
        if (tw.endRange !== undefined) setTimeEnd(tw.endRange);
      }
    }

    // 3. Equipment: from equipment_access
    if (profile.equipment_access && Array.isArray(profile.equipment_access)) {
      const denormalized = profile.equipment_access.map((id) => denormalizeEquipmentId(String(id))).filter((id): id is string => id !== null);
      setEquipment(denormalized);
    }

    // 4. Constraints: map back from injuries + forbiddenMovements
    const hydratedConstraints: string[] = [];
    if (profile.constraints) {
      // Map injuries back to UI constraint IDs
      if (profile.constraints.injuries) {
        profile.constraints.injuries.forEach((injury) => {
          if (injury.includes('knee')) hydratedConstraints.push('knee_pain');
          if (injury.includes('back')) hydratedConstraints.push('back_sensitive');
          if (injury.includes('shoulder') || injury.includes('rotator')) hydratedConstraints.push('shoulder_issues');
          if (injury.includes('wrist')) hydratedConstraints.push('wrist_issues');
        });
      }
      // Map forbiddenMovements back to UI constraint IDs
      if (profile.constraints.forbiddenMovements) {
        if (profile.constraints.forbiddenMovements.includes('vertical_press')) {
          hydratedConstraints.push('no_overhead');
        }
      }
    }
    setConstraints(Array.from(new Set(hydratedConstraints))); // Deduplicate

    // 5. Restore entered values when available; older profiles retain the 5-rep fallback.
    if (profile.baselines && Object.keys(profile.baselines).length > 0) {
      const hydratedBaselines: Record<string, number> = {};
      const hydratedReps: Record<string, number> = {};
      const defaultReps = 5;

      for (const [exerciseId, e1RM] of Object.entries(profile.baselines)) {
        const setupKey = mapExerciseIdToBaselineKey(exerciseId);
        if (setupKey && e1RM > 0) {
          const entered = profile.constraints?.baselineInputs?.[setupKey];
          if (entered && Number.isFinite(entered.weightKg) && entered.weightKg > 0 && Number.isFinite(entered.reps) && entered.reps > 0) {
            hydratedBaselines[setupKey] = entered.weightKg;
            hydratedReps[setupKey] = entered.reps;
            continue;
          }
          // Reverse Epley: weight = e1RM / (1 + reps/30)
          const weight = e1RM / (1 + defaultReps / 30);
          hydratedBaselines[setupKey] = Math.round(weight * 10) / 10; // Round to 1 decimal
          hydratedReps[setupKey] = defaultReps;
        }
      }
      setBaselineUpdatedAt(profile.constraints?.baselineUpdatedAt ?? {});
      setBaselines(hydratedBaselines);
      setBaselineReps(hydratedReps);
    }
  }, [profileQ.data, activeProgramQ.data]);

  const saveProfileMutation = useMutation({
    mutationFn: async (draft: TrainingSetupDraft) => {
      if (saveInFlightRef.current) {
        throw new Error('Save already in progress');
      }
      saveInFlightRef.current = true;
      // N-0076 B4: the user's equipment steps govern the loads this build rounds to.
      if (dumbbellStep != null) {
        await updateUserSettings({ dumbbellIncrementKg: dumbbellStep });
        void qc.invalidateQueries({ queryKey: ['user:settings'] });
      } else {
        await getUserSettings();
      }

      const { profile: decisionProfile, profileWrite, programSnapshot, selectedWeekdaysJs } = prepareTrainingSetup(draft);
      const timeWindow: any = {};
      if (timePreference === 'morning') {
        timeWindow.morning = true;
        timeWindow.startRange = timeStart;
        timeWindow.endRange = timeEnd;
      } else if (timePreference === 'evening') {
        timeWindow.evening = true;
        timeWindow.startRange = timeStart;
        timeWindow.endRange = timeEnd;
      }

      // Resolve and validate before replacing the saved profile or active programme.
      const startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
      const plan = buildFourWeekPlan(decisionProfile, selectedWeekdaysJs, startDate);
      for (const week of plan.weeks) for (const proposal of programmeWeekProposal(plan, week.weekIndex, programSnapshot).values()) assertStartableProgramme(proposal);
      if (plan.weeks.some(week => week.compilation?.status === 'infeasible')) {
        throw new Error('This programme cannot meet your current requirements. Review equipment, constraints and training days before saving.');
      }

      // 1) Save/Upsert profile
      const profile = await upsertTrainingProfile({
        ...profileWrite,
        preferred_time_window: timeWindow,
      });

      // 2) Deactivate any existing active program (single active program invariant)
      const existingProgram = await getActiveProgramInstance();
      if (existingProgram?.id) {
        await updateProgramInstance(existingProgram.id, { status: 'abandoned' });
      }

      // 3) Create a 4-week program instance
      const programInstance = await createProgramInstance({
        // CRITICAL: Use local date formatting to prevent weekday drift in timezones ahead of UTC
        // See dateUtils.ts for rationale
        start_date: formatLocalDateYYYYMMDD(startDate),
        duration_weeks: 4,
        // store UI weekdays in DB (fine)
        selected_weekdays: draft.selectedWeekdays,
        plan,
        profile_snapshot: programSnapshot,
        status: 'active',
      });

      // 4) Generate and insert program days
      const programDays = generateProgramDays(programInstance.id, programInstance.user_id, plan, startDate);

      if (!Array.isArray(programDays) || programDays.length === 0) {
        await logTrainingEvent('training_program_days_generated_empty', {
          programId: programInstance.id,
          selectedWeekdaysUI: draft.selectedWeekdays,
          selectedWeekdaysJS: selectedWeekdaysJs,
          startDate: formatLocalDateYYYYMMDD(startDate),
        }).catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });
        throw new Error('Program days generation returned 0 days. (Weekday mapping mismatch)');
      }

      // Log before insert for debugging
      console.log('[TrainingSetup] Inserting program days:', {
        programId: programInstance.id,
        userId: programInstance.user_id,
        generatedCount: programDays.length,
        sampleDay: programDays[0],
      });

      const inserted = await createProgramDays(programDays);

      if (!Array.isArray(inserted) || inserted.length === 0) {
        await logTrainingEvent('training_program_days_inserted_empty', {
          programId: programInstance.id,
          generatedCount: programDays.length,
        }).catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });
        throw new Error('Program days insert returned 0 rows. Check Supabase RLS or insert payload.');
      }

      // Runtime verification: query actual count from DB
      const expectedDays = 4 * selectedWeekdaysJs.length; // 4 weeks * days per week
      const actualCount = inserted.length;

      console.log('[TrainingSetup] Program days verification:', {
        programId: programInstance.id,
        instanceId: programInstance.id,
        expectedDays,
        actualCount,
        match: actualCount === expectedDays,
      });

      if (actualCount !== expectedDays) {
        const errorMsg = `Program days count mismatch! program_id=${programInstance.id}, instance_id=${programInstance.id}, expected=${expectedDays}, actual=${actualCount}`;
        console.error('[TrainingSetup] VERIFICATION FAILED:', errorMsg);
        await logTrainingEvent('training_program_days_count_mismatch', {
          programId: programInstance.id,
          expectedDays,
          actualCount,
        }).catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });
        throw new Error(errorMsg);
      }

      await logTrainingEvent('training_setup_saved_program', {
        programId: programInstance.id,
        programDaysInserted: inserted.length,
        selectedWeekdaysUI: draft.selectedWeekdays,
        selectedWeekdaysJS: selectedWeekdaysJs,
      }).catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });

      return { profile, inserted };
    },

    onSuccess: async (data) => {
      const { profile, inserted } = data;

      // Fire-and-forget: calendar sync (don't block UI/navigation)
      const dates = (inserted as Array<{ date: string }>).map((d) => new Date(d.date));
      createWorkoutEventsForDates(dates, 'Workout').catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });

      try {
        await logTrainingEvent('training_setup_completed', {
          daysPerWeek: profile?.days_per_week,
          goals: Object.keys(profile?.goals || {}),
        }).catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });
      } catch {
        // Ignore event logging failures
      }

      try {
        const keys = [
          ['training:profile'],
          ['training:activeProgram'],
          ['training:programDays:week'],
          ['training:programDays:fourWeek'],
          ['training:sessions'],
          ['training:sessions:analytics'],
        ];
        logger.debug('[TRAIN_SETUP_CACHE] invalidate', keys.map((k) => k[0]));
        await Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
      } catch (error) {
        logger.warn('[TRAIN_SETUP_CACHE] invalidate failed', error);
      }

      onComplete?.('saved');

      // Refetch in background (don't block navigation)
      void Promise.all([
        qc.refetchQueries({ queryKey: ['training:profile'] }),
        qc.refetchQueries({ queryKey: ['training:activeProgram'] }),
      ]).catch((e) => { if (__DEV__) logger.debug('[TrainingSetupScreen]', e); });
    },

    onError: (error: any) => {
      logger.warn('Failed to save training profile/setup', error);
      Alert.alert('Error', error?.message || 'Failed to save profile/setup');
    },

    onSettled: () => {
      saveInFlightRef.current = false;
    },
  });

  const updateGoal = useCallback((goal: TrainingGoal, value: number) => {
    setGoals((prev) => {
      const updated = { ...prev, [goal]: Math.max(0, Math.min(1, value)) };
      const total = Object.values(updated).reduce((sum, v) => sum + v, 0);
      if (total > 1) {
        for (const key in updated) {
          updated[key as TrainingGoal] = updated[key as TrainingGoal] / total;
        }
      }
      return updated;
    });
  }, []);

  const toggleEquipment = useCallback((id: string) => {
    setEquipment((prev) => (prev.includes(id) ? prev.filter((e) => e !== id) : [...prev, id]));
  }, []);

  const toggleConstraint = useCallback((id: string) => {
    setConstraints((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }, []);

  const updateBaseline = useCallback((exerciseId: string, value: string) => {
    const id = mapBaselineKeyToExerciseId(exerciseId);
    if (id) setBaselineUpdatedAt(prev => ({ ...prev, [id]: new Date().toISOString() }));
    const num = parseFloat(value);
    setBaselines((prev) => ({
      ...prev,
      [exerciseId]: isNaN(num) ? 0 : num,
    }));
  }, []);

  const updateBaselineReps = useCallback((exerciseId: string, reps: number) => {
    const id = mapBaselineKeyToExerciseId(exerciseId);
    if (id) setBaselineUpdatedAt(prev => ({ ...prev, [id]: new Date().toISOString() }));
    setBaselineReps((prev) => ({
      ...prev,
      [exerciseId]: reps,
    }));
  }, []);

  const nextStep = () => {
    const next = nextSetupStep(step, trainingMode);
    if (next === 'save') {
      if (saveInFlightRef.current) return;
      saveProfileMutation.mutate(setupDraft);
      return;
    }
    setStep(next);
  };

  const prevStep = useCallback(() => {
    setStep(prevSetupStep(step, trainingMode));
  }, [step, trainingMode]);

  const stepProgress =
    {
      goals: 0.2,
      schedule: 0.4,
      equipment: 0.6,
      constraints: 0.8,
      baselines: 0.9,
      complete: 1.0,
    }[step] ?? 0.2;

  const TimePrefButton = ({ value, label }: { value: 'morning' | 'evening' | 'flexible'; label: string }) => (
    <Button
      mode={timePreference === value ? 'contained' : 'outlined'}
      onPress={() => setTimePreference(value)}
      style={{ flex: 1, minWidth: 0 }}
      compact={winW < 400}
    >
      {label}
    </Button>
  );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 56 : 0}
    >
      <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: appTheme.spacing.lg, paddingTop: appTheme.spacing.lg }}>
        {/* Custom progress bar (paper-free) */}
        <ProgressLine
          progress={stepProgress}
          backgroundColor={theme.colors.surfaceVariant}
          fillColor={theme.colors.primary}
          height={10}
        />

        <Text
          variant="titleMedium"
          numberOfLines={2}
          style={{
            marginTop: appTheme.spacing.lg,
            marginBottom: appTheme.spacing.sm,
            fontWeight: '700',
            color: theme.colors.onSurface,
          }}
        >
          {step === 'goals' && 'Training Goals'}
          {step === 'schedule' && 'Schedule Preferences'}
          {step === 'equipment' && 'Available Equipment'}
          {step === 'constraints' && 'Constraints & Injuries'}
          {step === 'baselines' && 'Strength Baselines (Optional)'}
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingHorizontal: appTheme.spacing.lg,
          paddingTop: appTheme.spacing.md,
          paddingBottom: appTheme.spacing.lg,
          flexGrow: 1,
        }}
      >
        {step === 'goals' && (
          <View>
            <Text style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>
              Training mode. Strength is used until you choose otherwise.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.lg }}>
              {(
                [
                  ['strength', 'Strength'],
                  ['running', 'Running'],
                  ['hybrid', 'Hybrid'],
                ] as const
              ).map(([id, label]) => (
                <Chip
                  key={id}
                  selected={trainingMode === id}
                  onPress={() => setTrainingMode(id)}
                  style={{ marginBottom: 0 }}
                >
                  {label}
                </Chip>
              ))}
            </View>
            <Text style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }} numberOfLines={3}>
              Select 2-3 goals and adjust their importance. Weights auto-adjust to add up to 100%.
            </Text>

            <Text variant="bodySmall" style={{ marginBottom: appTheme.spacing.lg, color: theme.colors.primary, fontWeight: '600' }}>
              Total: {Math.round(Object.values(goals).reduce((sum, v) => sum + v, 0) * 100)}%
            </Text>

            {GOALS.map((goal) => (
              <View key={goal} style={{ marginBottom: appTheme.spacing.lg }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                  <Text variant="bodyLarge" style={{ color: theme.colors.onSurface }}>
                    {GOAL_LABELS[goal]}
                  </Text>
                  <Text variant="bodyMedium" style={{ color: theme.colors.primary }}>
                    {Math.round(goals[goal] * 100)}%
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ marginRight: appTheme.spacing.sm, minWidth: 40, color: theme.colors.onSurfaceVariant }}>0%</Text>
                  <View style={{ flex: 1 }}>
                    <ProgressLine
                      progress={goals[goal]}
                      backgroundColor={theme.colors.surfaceVariant}
                      fillColor={theme.colors.primary}
                      height={10}
                    />
                  </View>
                  <Text style={{ marginLeft: appTheme.spacing.sm, minWidth: 40, color: theme.colors.onSurfaceVariant }}>100%</Text>
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: appTheme.spacing.sm }}>
                  <Button mode="outlined" compact onPress={() => updateGoal(goal, goals[goal] - 0.1)} disabled={goals[goal] <= 0}>
                    -
                  </Button>
                  <Button mode="outlined" compact onPress={() => updateGoal(goal, goals[goal] + 0.1)} disabled={goals[goal] >= 1}>
                    +
                  </Button>
                </View>
              </View>
            ))}

          </View>
        )}

        {step === 'schedule' && (
          <View>
            <Text style={{ marginBottom: appTheme.spacing.lg, color: theme.colors.onSurfaceVariant }}>
              Which days of the week do you want to train?
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.xxl, alignItems: 'flex-start' }}>
              {[
                { value: 1, label: 'Mon' },
                { value: 2, label: 'Tue' },
                { value: 3, label: 'Wed' },
                { value: 4, label: 'Thu' },
                { value: 5, label: 'Fri' },
                { value: 6, label: 'Sat' },
                { value: 7, label: 'Sun' },
              ].map((day) => {
                const isSelected = selectedWeekdays.includes(day.value);
                const chip = reclaimChip(appTheme, isSelected ? 'selected' : 'actionable');
                return (
                  <Pressable
                    key={day.value}
                    onPress={() => {
                      setSelectedWeekdays((prev) =>
                        prev.includes(day.value)
                          ? prev.filter((d) => d !== day.value)
                          : [...prev, day.value].sort((a, b) => a - b),
                      );
                    }}
                    style={[chip.container as object, { minWidth: 60 }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${day.label}${isSelected ? ', selected' : ''}`}
                  >
                    <Text style={chip.label as object}>{day.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text variant="bodySmall" style={{ marginBottom: appTheme.spacing.lg, color: theme.colors.primary }}>
              Selected: {selectedWeekdays.length} days/week
            </Text>

            {trainingMode !== 'strength' && (
              <View style={{ marginBottom: appTheme.spacing.lg }}>
                <Text style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>
                  Your distance goal will be saved when you confirm. It does not prescribe a pace or determine the timed session duration.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm }}>
                  {(
                    [
                      ['5k', '5 km'],
                      ['10k', '10 km'],
                      ['custom', 'A distance you choose'],
                    ] as const
                  ).map(([id, label]) => (
                    <Chip
                      key={id}
                      selected={runningGoal === id}
                      onPress={() => setRunningGoal(id)}
                      style={{ marginBottom: 0 }}
                    >
                      {label}
                    </Chip>
                  ))}
                </View>
                {runningGoal === 'custom' && (
                  <TextInput
                    mode="outlined"
                    label="Distance (km)"
                    value={runningDistanceKm}
                    onChangeText={setRunningDistanceKm}
                    keyboardType="decimal-pad"
                    style={{ marginTop: appTheme.spacing.sm }}
                  />
                )}
              </View>
            )}

            <Text style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>Preferred training time? Saved for your profile; it does not change this plan.</Text>

            <View style={{ flexDirection: compactFooter ? 'column' : 'row', gap: 10 }}>
              <TimePrefButton value="morning" label="Morning" />
              <TimePrefButton value="evening" label="Evening" />
              <TimePrefButton value="flexible" label="Flexible" />
            </View>
          </View>
        )}

        {step === 'equipment' && (
          <View>
            <Text style={{ marginBottom: appTheme.spacing.md, color: theme.colors.onSurfaceVariant }}>
              Pick everything you can use. Reclaim only plans exercises this equipment allows.
            </Text>
            {offerNewEquipment ? (
              <InformationalCard marginBottom={appTheme.spacing.md}>
                <Text style={{ color: theme.colors.onSurface }}>
                  This list was missing leg curl, leg extension, calf machines and incline benches. Add any your gym has so they can be used in your plan.
                </Text>
              </InformationalCard>
            ) : null}
            <View style={{ flexDirection: 'row', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.md }}>
              <Button mode="outlined" onPress={() => setEquipment((prev) => Array.from(new Set([...prev, ...FULL_GYM_IDS])))}>
                Full gym
              </Button>
              <Button mode="text" onPress={() => setEquipment([])} disabled={equipment.length === 0}>
                Clear
              </Button>
            </View>

            {EQUIPMENT_GROUPS.map((group) => (
              <View key={group.title} style={{ marginBottom: appTheme.spacing.md }}>
                <Text variant="labelLarge" style={{ marginBottom: appTheme.spacing.xs, color: theme.colors.onSurface }}>
                  {group.title}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, alignItems: 'flex-start' }}>
                  {group.options.map((opt) => (
                    <Chip
                      key={opt.id}
                      selected={equipment.includes(opt.id)}
                      onPress={() => toggleEquipment(opt.id)}
                      style={{ marginBottom: 0 }}
                    >
                      {opt.label}
                    </Chip>
                  ))}
                </View>
              </View>
            ))}

            {equipment.includes('dumbbells') ? (
              <View>
                <Text variant="labelLarge" style={{ color: theme.colors.onSurface }}>How big is the jump between your dumbbells?</Text>
                <Text variant="bodySmall" style={{ marginBottom: appTheme.spacing.xs, color: theme.colors.onSurfaceVariant }}>
                  Your next weights only use dumbbells that exist.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm }}>
                  {DUMBBELL_INCREMENT_OPTIONS_KG.map((kg) => (
                    <Chip
                      key={`db-${kg}`}
                      selected={shownDumbbellStep === kg}
                      onPress={() => setDumbbellStep(kg)}
                      accessibilityLabel={`Dumbbells go up in ${kg} kilograms`}
                    >
                      {`${kg} kg`}
                    </Chip>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        )}

        {step === 'constraints' && (
          <View>
            <Text style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>
              Training experience sets starting loads. Beginner is used until you choose otherwise.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.lg }}>
              {(['beginner', 'intermediate', 'advanced'] as ExperienceLevel[]).map((level) => (
                <Chip
                  key={level}
                  selected={experienceLevel === level}
                  onPress={() => setExperienceLevel(level)}
                  style={{ marginBottom: 0 }}
                >
                  {level === 'beginner' ? 'Beginner' : level === 'intermediate' ? 'Intermediate' : 'Advanced'}
                </Chip>
              ))}
            </View>

            <Text style={{ marginBottom: appTheme.spacing.lg, color: theme.colors.onSurfaceVariant }} numberOfLines={2}>
              Select any constraints or injuries that apply:
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, alignItems: 'flex-start' }}>
              {CONSTRAINT_OPTIONS.map((opt) => (
                <Chip
                  key={opt.id}
                  selected={constraints.includes(opt.id)}
                  onPress={() => toggleConstraint(opt.id)}
                  style={{ marginBottom: 0 }}
                >
                  {opt.label}
                </Chip>
              ))}
            </View>

            <Card mode="outlined" style={{ marginTop: appTheme.spacing.lg, borderRadius: appTheme.borderRadius.xl }}>
              <Card.Content style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: appTheme.spacing.md }}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleSmall" style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                    Include skill work
                  </Text>
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
                    Allow handstand-style skill movements in auto-generated sessions (off by default).
                  </Text>
                </View>
                <Switch value={includeSkillWork} onValueChange={setIncludeSkillWork} />
              </Card.Content>
            </Card>
          </View>
        )}

        {step === 'baselines' && (
          <View>
            <Text style={{ marginBottom: appTheme.spacing.lg, color: theme.colors.onSurfaceVariant }}>
              Optional: Enter your typical working weight for these exercises. This helps us suggest better starting weights.
            </Text>

            <Button
              mode="text"
              onPress={() => {
                if (saveInFlightRef.current) return;
                setBaselines({});
                setBaselineReps({});
                saveProfileMutation.mutate({ ...setupDraft, baselines: {}, baselineReps: {} });
              }}
              style={{ marginBottom: appTheme.spacing.lg }}
            >
              Skip baselines
            </Button>

            {BASELINE_EXERCISES.map((ex) => (
              <View key={ex.id} style={{ marginBottom: appTheme.spacing.lg }}>
                <Text variant="bodyMedium" style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurface }}>
                  {ex.label}
                </Text>
                <View style={{ flexDirection: 'row', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.sm }}>
                  <TextInput
                    mode="outlined"
                    placeholder={ex.placeholder}
                    value={baselines[ex.id] ? baselines[ex.id].toString() : ''}
                    onChangeText={(text: string) => updateBaseline(ex.id, text)}
                    keyboardType="numeric"
                    style={{ flex: 1 }}
                  />
                  <View style={{ flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 4 }}>
                      Reps
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      {[3, 5, 8].map((reps) => (
                        <Chip
                          key={reps}
                          selected={(baselineReps[ex.id] || 5) === reps}
                          onPress={() => updateBaselineReps(ex.id, reps)}
                          style={{ minWidth: 50 }}
                        >
                          {reps}
                        </Chip>
                      ))}
                    </View>
                  </View>
                </View>
                {baselines[ex.id] && baselines[ex.id] > 0 && (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
                    Est. 1RM: {Math.round(estimate1RM(baselines[ex.id], baselineReps[ex.id] || 5))}kg
                  </Text>
                )}
              </View>
            ))}

            {/* Advanced training options - collapsed by default */}
            <Card
              mode="outlined"
              style={{
                marginTop: appTheme.spacing.lg,
                backgroundColor: theme.colors.surface,
              }}
            >
              <Pressable
                onPress={() => setAdvancedOptionsExpanded(!advancedOptionsExpanded)}
                accessibilityRole="button"
                accessibilityLabel={advancedOptionsExpanded ? 'Collapse advanced options' : 'Expand advanced options'}
              >
                <Card.Content
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingVertical: appTheme.spacing.sm,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="titleSmall" style={{ color: theme.colors.onSurface }}>
                      Advanced training options
                    </Text>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
                      Optional controls for experienced lifters.
                    </Text>
                  </View>
                  <Text variant="bodyMedium" style={{ color: theme.colors.primary }}>
                    {advancedOptionsExpanded ? '−' : '+'}
                  </Text>
                </Card.Content>
              </Pressable>

              {advancedOptionsExpanded && (
                <Card.Content style={{ paddingTop: 0 }}>
                  {splitOptions.length > 1 && (
                    <>
                      <Text style={{ marginBottom: appTheme.spacing.sm, marginTop: appTheme.spacing.md, color: theme.colors.onSurfaceVariant }}>
                        Weekly split
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.sm }}>
                        {splitOptions.map((option) => (
                          <Chip
                            key={option}
                            selected={effectiveSplit === option}
                            onPress={() => setSplitPreference(option)}
                            style={{ minWidth: 100 }}
                            accessibilityLabel={`Weekly split ${SPLIT_PREFERENCE_LABELS[option]}`}
                          >
                            {option === 'auto' ? 'Auto (recommended)' : SPLIT_PREFERENCE_LABELS[option]}
                          </Chip>
                        ))}
                      </View>
                      {effectiveSplit === 'upper_lower' && selectedWeekdays.length === 2 && (
                        <Text variant="bodySmall" style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>
                          {UPPER_LOWER_TWO_DAY_NOTE}
                        </Text>
                      )}
                    </>
                  )}
                  <Text style={{ marginBottom: appTheme.spacing.sm, marginTop: appTheme.spacing.md, color: theme.colors.onSurfaceVariant }}>
                    How often per week do you want to hit each muscle group?
                  </Text>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: appTheme.spacing.sm, marginBottom: appTheme.spacing.md }}>
                    <Chip
                      selected={muscleFrequency === 'once'}
                      onPress={() => setMuscleFrequency('once')}
                      style={{ minWidth: 100 }}
                    >
                      Once per week
                    </Chip>
                    <Chip
                      selected={muscleFrequency === 'twice'}
                      onPress={() => setMuscleFrequency('twice')}
                      style={{ minWidth: 100 }}
                    >
                      Twice per week
                    </Chip>
                    <Chip
                      selected={muscleFrequency === 'auto'}
                      onPress={() => setMuscleFrequency('auto')}
                      style={{ minWidth: 100 }}
                    >
                      Auto (recommended)
                    </Chip>
                  </View>

                  {muscleFrequency === 'once' && selectedWeekdays.length < 3 && (
                    <Text variant="bodySmall" style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.error }}>
                      Note: Once-per-week frequency requires at least 3 training days. Consider adding more days or selecting "Auto".
                    </Text>
                  )}

                  {muscleFrequency === 'twice' && selectedWeekdays.length < 2 && (
                    <Text variant="bodySmall" style={{ marginBottom: appTheme.spacing.sm, color: theme.colors.error }}>
                      Note: Twice-per-week frequency requires at least 2 training days. Consider adding more days or selecting "Auto".
                    </Text>
                  )}
                </Card.Content>
              )}
            </Card>
          </View>
        )}

        {(step === 'goals' || nextSetupStep(step, trainingMode) === 'save') && (
          <OutcomePreviewPanel {...setupDraft} />
        )}
      </ScrollView>

      <View
        style={{
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outlineVariant,
          paddingHorizontal: appTheme.spacing.lg,
          paddingTop: appTheme.spacing.md,
          paddingBottom: Math.max(insets.bottom, appTheme.spacing.md),
          backgroundColor: theme.colors.background,
          flexDirection: compactFooter ? 'column-reverse' : 'row',
          alignItems: compactFooter ? 'stretch' : 'center',
          justifyContent: 'space-between',
          gap: appTheme.spacing.sm,
        }}
      >
        <View
          style={{
            flexDirection: compactFooter ? 'column' : 'row',
            flexWrap: 'wrap',
            gap: appTheme.spacing.sm,
            flex: compactFooter ? 0 : 1,
            flexShrink: 1,
            minWidth: 0,
            alignItems: compactFooter ? 'stretch' : 'center',
          }}
        >
          <Button mode="outlined" onPress={prevStep} disabled={step === 'goals'} style={compactFooter ? undefined : { flexShrink: 0 }}>
            Back
          </Button>
          {profileQ.data && (
            <>
              <Button
                mode="text"
                onPress={() => {
                  onComplete?.('closed');
                }}
                textColor={theme.colors.error}
                style={compactFooter ? undefined : { flexShrink: 1, minWidth: 0 }}
              >
                Exit
              </Button>
              {activeProgramQ.data && (
                <Button
                  mode="text"
                  loading={deletingPlan}
                  disabled={deletingPlan}
                  onPress={() => {
                    Alert.alert(
                      'Delete program?',
                      'This will remove your program plan so you can start from scratch. Your past workout history will be kept.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: async () => {
                            if (deletingPlan) return;
                            setDeletingPlan(true);
                            try {
                              await deleteProgramPlan();
                              await qc.invalidateQueries({ queryKey: ['training:profile'] });
                              await qc.invalidateQueries({ queryKey: ['training:activeProgram'] });
                              await qc.invalidateQueries({ queryKey: ['training:programDays:week'] });
                              await qc.invalidateQueries({ queryKey: ['training:programDays:fourWeek'] });
                              onComplete?.('deleted');
                            } catch (e: any) {
                              setDeletingPlan(false);
                              Alert.alert('Error', e?.message ?? 'Failed to delete program.');
                            }
                          },
                        },
                      ],
                    );
                  }}
                  textColor={theme.colors.error}
                  style={compactFooter ? undefined : { flexShrink: 1, minWidth: 0 }}
                >
                  Delete program
                </Button>
              )}
            </>
          )}
        </View>
        <Button
          mode="contained"
          onPress={nextStep}
          loading={saveProfileMutation.isPending}
          disabled={saveProfileMutation.isPending}
          style={compactFooter ? undefined : { flexShrink: 0, maxWidth: '46%' }}
          contentStyle={compactFooter ? undefined : { paddingHorizontal: 12 }}
        >
          {nextSetupStep(step, trainingMode) === 'save' ? 'Save' : 'Next'}
        </Button>
      </View>
      </View>
    </KeyboardAvoidingView>
  );
}
