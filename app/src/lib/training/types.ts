// Training module types

export type MovementIntent =
  | 'horizontal_press'
  | 'vertical_press'
  | 'horizontal_pull'
  | 'vertical_pull'
  | 'knee_dominant'
  | 'hip_hinge'
  | 'elbow_extension'
  | 'elbow_flexion'
  | 'trunk_stability'
  | 'shoulder_isolation'
  | 'carry'
  | 'conditioning';

export type TrainingGoal = 'build_muscle' | 'build_strength' | 'lose_fat' | 'get_fitter';

export type SessionTemplate = 'push' | 'pull' | 'legs' | 'upper' | 'lower' | 'full_body' | 'conditioning' | 'run';

/** Core pattern for trunk/carry-adjacent exercises (diversity + swap grouping). */
export type CoreSubtype = 'anti_rotation' | 'anti_extension' | 'flexion' | 'general_stability' | 'loaded_carry_bracing';

export type SelectionPhase = 'required' | 'optional';

export interface SessionSelectionHints {
  template: SessionTemplate;
  phase: SelectionPhase;
  /** Which required intent we're filling (0..n-1) when phase === required */
  requiredOrdinal: number;
  /** Core subtypes already used this session (trunk_stability diversity) */
  usedCoreSubtypes: CoreSubtype[];
  /**
   * When set, exercises whose primary-slot role tier exceeds this value receive score 0.
   * Used by the engine for required compound slots (progressive relaxation when needed).
   */
  primarySlotMaxTier?: number;
}

export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced';

export type ExercisePriority = 'primary' | 'accessory' | 'isolation';

export type ProgressionType = 'double' | 'linear';

export type SessionMode = 'timed' | 'manual';

// Equipment classification for preference scoring
export type EquipmentClass = 'machine' | 'free_weight' | 'bodyweight' | 'other';

export interface Exercise {
  id: string;
  name: string;
  aliases: string[];
  intents: MovementIntent[];
  // Legacy field: treated as ANY-of by default (user needs at least one)
  equipment: string[];
  // New field: ALL equipment in this array must be available (e.g., barbell + bench for bench press)
  equipmentAll?: string[];
  // New field: at least ONE of these must be available (explicit ANY-of)
  equipmentAny?: string[];
  musclesPrimary: string[];
  musclesSecondary: string[];
  difficulty: ExperienceLevel;
  contraindications: string[];
  substitutionTags: string[];
  unilateral: boolean;
  /** Target reps are counted per side ("8 per side"). Set on every unilateral exercise and per-side core work. Display only. */
  repsPerSide?: boolean;
  notes?: string;
  /** Setup / brace / move / breathe cue lines for in-app guidance. */
  cues?: string[];
}

export interface GoalWeights {
  build_muscle?: number;
  build_strength?: number;
  lose_fat?: number;
  get_fitter?: number;
}

export interface TrainingConstraints {
  availableEquipment: string[];
  injuries: string[];
  forbiddenMovements: MovementIntent[];
  timeBudgetMinutes: number;
  // Priority intents - these get processed first and receive a scoring bonus
  priorityIntents?: MovementIntent[];
  preferences?: {
    hatesExercises?: string[];
    prefersMachines?: boolean;
    prefersFreeWeights?: boolean;
    /** When true, Skill-tier movements (e.g. handstand) may be auto-selected. Default false. */
    includeSkillWork?: boolean;
    muscle_frequency_preference?: 'once' | 'twice' | 'auto';
    /** Weekly split shape (2026-11-04); absent means Auto. */
    splitPreference?: 'auto' | 'full_body' | 'upper_lower';
  };
}

export interface UserState {
  experienceLevel: ExperienceLevel;
  performanceHistory?: PerformanceHistoryStatus;
  lastSessionPerformance?: Record<string, ExercisePerformance>;
  /** Recent per-session history (newest first) — enables hold-streak / deload detection. */
  recentSessionPerformance?: Record<string, ExercisePerformance[]>;
  estimated1RM?: Record<string, number>;
  baselineUpdatedAt?: Record<string, string>;
  /** Historical replay opts into the original ceiling and caps. */
  prescriptionPolicy?: 'v1' | 'v2';
  fatigueProxy?: number; // 0-1, higher = more fatigued
}

export interface ExercisePerformance {
  exerciseId: string;
  sets: SetLog[];
  date: string;
  plannedSetCount?: number;
  sessionComplete?: boolean;
  /** Original frozen prescription, never reconstructed from performed reps. */
  prescription?: {
    sets: Array<Pick<PlannedSet, 'setIndex' | 'targetReps' | 'suggestedWeight' | 'loadRequiresConfirmation'>>;
    context?: PrescriptionContext;
    adjusted: boolean;
  };
  evidence?: {
    source: 'training_session_items.performed.sets';
    status: 'qualified' | 'incomplete' | 'unsupported';
    reasons: string[];
    sessionId: string;
    itemId: string;
    loadUnit: 'kg';
    loadDisplayMode: import('./exerciseLoadingProfile').LoadDisplayMode;
    prescriptionType: import('./exerciseLoadingProfile').PrescriptionType;
    plannedSetIndices: number[];
  };
}

export interface PerformanceHistoryStatus {
  source: 'training_session_items.performed.sets';
  status: 'available' | 'missing' | 'unavailable';
  requestedExerciseIds: string[];
}

export interface SetLog {
  setIndex: number;
  weight: number;
  reps: number;
  rpe?: number;
  completedAt: string;
}

export interface PlannedSet {
  setIndex: number;
  targetReps: number;
  suggestedWeight: number;
  /** New-build unknown load: zero is storage only; ask for a load without displaying kg. */
  loadRequiresConfirmation?: boolean;
  restSeconds: number;
}

export interface PlannedExercise {
  exerciseId: string;
  exercise: Exercise;
  orderIndex: number;
  priority: ExercisePriority;
  intents: MovementIntent[];
  plannedSets: PlannedSet[];
  /** First compound of the day only. Not working sets and not progression. */
  warmupSets?: Array<{ weight: number; reps: number }>;
  decisionTrace: DecisionTrace;
}

export interface PrescriptionContext {
  policyVersion: 'double-20261103';
  repRange: [number, number];
  /** Declared weekly exposure role (N-0074). Absent on single-role slots and older history. */
  exposure?: import('./weeklyProgrammeTypes').ExposureRole;
}

export interface DecisionTrace {
  intent: MovementIntent[];
  goalBias: GoalWeights;
  constraintsApplied: string[];
  selectionReason: string;
  rankedAlternatives: string[];
  /** Same order as `rankedAlternatives` when provided — preferred for swap UI (stable ids). */
  rankedAlternativeIds?: string[];
  /** Short labels from selection/scoring (equipment, role, variety). */
  selectionTags?: string[];
  // Top 3 alternatives with reason summary
  alternativesSummary?: Array<{ name: string; reason: string }>;
  confidence: number;
  progressionReason?: string; // Why weight changed from last time
  prescriptionContext?: PrescriptionContext;
  /** N-0074 follower exposure: "Weight follows your <day> <exercise> sets." */
  loadFollows?: string;
  /** N-0076 (B1): capacity evidence that set the load, or logged sets ignored as entry errors. */
  capacityEvidence?: import('./progression').CapacityTrace;
  whyNotTopAlt?: string; // One line: why the best alternative wasn't chosen
  /** Whether this exercise came from a required or optional program slot */
  selectionPhase?: SelectionPhase;
  /** When primary-slot tier gates were relaxed to find any valid exercise */
  primarySlotGateNote?: string;
  /** When the exercise was moved in the final coach-ordered session sequence */
  coachOrderingNote?: string;
}

export interface SessionPlan {
  id: string;
  template: SessionTemplate;
  goals: GoalWeights;
  constraints: TrainingConstraints;
  userState: UserState;
  exercises: PlannedExercise[];
  estimatedDurationMinutes: number;
  createdAt: string;
  sessionLabel?: string; // Optional: label from program day (e.g., "Upper Strength")
  /** The user chose the short version of this day (N-0088). */
  shortSession?: true;
  /**
   * Planner week 1–4 when the program day named one.
   * Recording the week does not scale sets, load, or RIR. No week multiplier
   * or RIR target is defined in the routine audit or rules.v1.json.
   */
  weekIndex?: number;
  /** Intents from intentOverrides that produced zero candidates (equipment/injury filtered) */
  skippedOverrideIntents?: MovementIntent[];
  /** Whole-week diagnostics, separate from daily feasibility. Absent on legacy snapshots. */
  weeklyValidation?: import('./weeklyProgrammeValidator').ProgrammeValidationResult & {
    weekIndex: number;
    policyVersion: string;
    strategyId: string;
  };
  programmeValidation?: {
    policyVersion: string;
    status: 'feasible' | 'infeasible' | 'legacy';
    issues: import('./weeklyProgrammeTypes').ProgrammeIssue[];
  };
}

export interface SessionState {
  sessionId: string;
  plan: SessionPlan;
  startedAt: string;
  currentExerciseIndex: number;
  completedExercises: string[];
  skippedExercises: string[];
  loggedSets: Record<string, SetLog[]>;
  elapsedTimeSeconds: number;
  mode: SessionMode;
}

export interface ExerciseScore {
  exerciseId: string;
  score: number;
  reasons: string[];
}

export interface SessionSummary {
  sessionId: string;
  durationMinutes: number;
  totalVolume: number; // estimated kg
  exercisesCompleted: number;
  exercisesSkipped: number;
  prs: PersonalRecord[];
  topInsights: string[];
  levelUpEvents?: Array<{
    exerciseId: string;
    exerciseName: string;
    metric: string;
    value: number;
    message: string;
  }>;
}

export interface PersonalRecord {
  exerciseId: string;
  exerciseName: string;
  metric: 'weight' | 'reps' | 'e1rm' | 'volume';
  value: number;
  previousValue?: number;
  date: string;
}

export interface BuildSessionInput {
  template: SessionTemplate;
  goals: GoalWeights;
  constraints: TrainingConstraints;
  userState: UserState;
  /** When provided, replaces sessionTemplates[template].requiredIntents from rules.v1.json */
  intentOverrides?: MovementIntent[];
  /**
   * Primary-muscle → sessions-per-week count from the active program week.
   * Drives lowFrequencyIsolationBump (+1 isolation set when ≤1 session/week).
   */
  weeklyMuscleSessionCounts?: Record<string, number>;
  /**
   * Exercise ids already chosen on an earlier day this week.
   * A later day uses a different exercise when one is available.
   */
  avoidExerciseIds?: string[];
  /**
   * Opt-in adaptive load suggestions (Settings). Default undefined/false = identical to today’s planner.
   */
  adaptiveTrainingEnabled?: boolean;
  /**
   * Optional tighter user ceilings. New builds also enforce v2 exercise,
   * owner-muscle, 24-set and 60-minute limits; v1 replay reads rules.v1.json.
   */
  prescriptionPolicy?: 'v1' | 'v2';
  volumeCaps?: {
    perPriority: { primary: number; accessory: number; isolation: number };
    perSessionTotal: number;
  };
}

export interface ChooseExerciseInput {
  intent: MovementIntent;
  constraints: TrainingConstraints;
  userState: UserState;
  goalWeights: GoalWeights;
  alreadySelected: string[]; // exercise IDs already in session
  /** Slot-aware ranking (primary defaults, core variety, carry intent). */
  selectionHints?: SessionSelectionHints;
}

export interface SuggestLoadingInput {
  exercise: Exercise;
  userState: UserState;
  goalWeights: GoalWeights;
  plannedReps: number;
  priority?: ExercisePriority; // Added: priority affects rep range used for progression
  plannedSetCount?: number;
  /** Declared weekly exposure range (policy v4); otherwise priority × goal blend. */
  repRange?: [number, number];
  /** Declared weekly exposure role and, for a follower, its same-week benchmark (N-0074). */
  exposure?: import('./progression').ExposureContext;
}

export interface ExercisePrescription {
  reps: number;
  weight: number;
  reason?: string;
  prescriptionContext?: PrescriptionContext;
  progression?: import('./progression').DoubleProgressionDecision;
  /** N-0074 follower copy for setup/preview. */
  loadFollows?: string;
}

export interface AdaptSessionInput {
  sessionState: SessionState;
  reason: 'skip' | 'fatigue' | 'time_pressure' | 'equipment_unavailable';
}

// ===== PROGRAM LAYER TYPES =====

export interface ProgramInstance {
  id: string;
  user_id: string;
  start_date: string; // YYYY-MM-DD
  duration_weeks: number;
  selected_weekdays: number[]; // 1=Monday, 7=Sunday
  plan: FourWeekProgramPlan;
  profile_snapshot: TrainingProfileSnapshot;
  status: 'active' | 'completed' | 'abandoned';
  created_at: string;
  updated_at: string;
}

export interface ProgramDay {
  id: string;
  program_id: string;
  user_id: string;
  date: string; // YYYY-MM-DD
  week_index: number;
  day_index: number;
  label: string;
  intents: MovementIntent[];
  template_key: SessionTemplate;
  created_at: string;
}

export interface PostSessionCheckin {
  id: string;
  user_id: string;
  session_id: string;
  felt: 'energized' | 'neutral' | 'drained' | 'frustrated' | 'proud' | 'accomplished';
  note?: string;
  created_at: string;
}

export interface FourWeekProgramPlan {
  weeks: WeekPlan[];
  selectedWeekdays: number[];
  goals: Record<TrainingGoal, number>;
}

export interface WeekPlan {
  weekIndex: number;
  days: Record<number, ProgramDayPlan>;
  compilation?: import('./weeklyProgrammeTypes').CompiledProgrammeWeek;
}

export interface ProgramDayPlan {
  weekday: number;
  label: string;
  intents: MovementIntent[];
  template: SessionTemplate;
  /**
   * A separate run on this day. Never set on a leg-bearing template, and never
   * mixed into the lifting intents. RUNNING_DESIGN.md RD-004.
   */
  scheduledRun?: boolean;
  strategyId?: string;
  allocation?: import('./weeklyProgrammeTypes').AllocatedProgrammeDay;
}

export interface TrainingProfileSnapshot {
  performanceHistory?: PerformanceHistoryStatus;
  goals: Record<TrainingGoal, number>;
  equipment_access: string[];
  constraints?: {
    injuries?: string[];
    forbiddenMovements?: string[];
    preferences?: TrainingConstraints['preferences'];
  };
  baselines?: Record<string, number>;
  baselineUpdatedAt?: Record<string, string>;
  /** Entered setup values; baselines remain the canonical estimated 1RM input. */
  baselineInputs?: Record<string, { weightKg: number; reps: number }>;
  lastSessionPerformance?: UserState['lastSessionPerformance'];
  recentSessionPerformance?: UserState['recentSessionPerformance'];
  experienceLevel?: ExperienceLevel;
  /** Unset means strength. RUNNING_DESIGN.md RD-003 names the running goal; it is not a pace. */
  trainingMode?: 'strength' | 'running' | 'hybrid';
  runningGoal?: '5k' | '10k' | 'custom';
  /** Kilometres typed for a custom distance. The planner does not turn this into minutes. */
  runningDistanceKm?: number;
}

export interface LastPerformance {
  exercise_id: string;
  session_date: string;
  weight: number;
  reps: number;
  rpe?: number;
  session_type_label?: string;
}

// ===== SESSION RUNTIME TYPES (Phase 2) =====

/**
 * Adaptation reason for autoregulation adjustments
 */
export type AdaptationReason =
  | 'high_rpe'              // RPE >= 9
  | 'reps_drop'             // Significant rep decrease from previous set
  | 'strong_performance'    // Hit top of range with low RPE
  | 'fatigue_detected'      // Multiple fatigue signals
  | 'user_override'         // Manual user adjustment
  | 'first_set_baseline';   // No adjustment needed on first set

/**
 * Trace entry for each autoregulation decision
 */
export interface AdaptationTrace {
  timestamp: string;
  exerciseId: string;
  setIndex: number;
  reason: AdaptationReason;
  ruleId: string;
  input: {
    previousSetRpe?: number;
    previousSetReps?: number;
    previousSetWeight?: number;
    targetReps: number;
    suggestedWeight: number;
  };
  output: {
    adjustedWeight?: number;
    adjustedTargetReps?: number;
    message: string;
  };
  confidence: number; // 0-1, deterministic based on data quality
}

/**
 * Adjustment returned by autoregulation rules
 */
export interface AutoregulationAdjustment {
  weightMultiplier?: number;      // e.g., 0.95 = reduce 5%
  weightDelta?: number;           // absolute change in kg
  targetRepsDelta?: number;       // e.g., -2 = reduce by 2 reps
  skipRemainingSets?: boolean;    // severe fatigue
  message: string;
  ruleId: string;
  confidence: number;
}

/**
 * Runtime state for an active training session
 */
export interface SessionRuntimeState {
  sessionId: string;
  startedAt: string;
  mode: SessionMode;
  
  // Exercise tracking
  currentExerciseIndex: number;
  exerciseStates: Record<string, ExerciseRuntimeState>;
  
  // Set logging
  allLoggedSets: SetLogEntry[];
  
  // Adaptation history
  adaptationTrace: AdaptationTrace[];
  
  // Session metadata
  elapsedSeconds: number;
  lastTickAt: string;
  
  // Status
  status: 'active' | 'paused' | 'completing' | 'completed';
}

/**
 * Runtime state for a single exercise within a session
 */
export interface ExerciseRuntimeState {
  exerciseId: string;
  itemId: string; // training_session_items.id
  status: 'pending' | 'in_progress' | 'completed' | 'skipped';
  
  // Sets
  plannedSets: PlannedSet[];
  completedSets: SetLogEntry[];
  currentSetIndex: number;
  
  // Autoregulation adjustments for remaining sets
  adjustments: Record<number, AutoregulationAdjustment>; // setIndex -> adjustment
  
  // Skip reason if skipped
  skipReason?: string;
}

/**
 * Set log entry (matches what we store in training_set_logs)
 */
export interface SetLogEntry {
  id: string;
  exerciseId: string;
  sessionItemId: string;
  setIndex: number;
  weight: number;
  reps: number;
  rpe?: number;
  completedAt: string;
  
  // Optional: what was originally planned vs what was adjusted
  originalPlan?: {
    targetReps: number;
    suggestedWeight: number;
  };
  adjustmentApplied?: AutoregulationAdjustment;
}

/**
 * Result of ending a session
 */
export interface SessionRuntimeResult {
  sessionId: string;
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  
  // Stats
  exercisesCompleted: number;
  exercisesSkipped: number;
  totalSets: number;
  totalVolume: number; // weight * reps across all sets
  
  // PRs detected
  prs: PersonalRecord[];
  
  // Full trace for debugging/transparency
  adaptationTrace: AdaptationTrace[];
  
  // Level-up events (for UI celebration)
  levelUpEvents: Array<{
    exerciseId: string;
    exerciseName: string;
    metric: string;
    value: number;
    message: string;
  }>;
}

// ===== ANALYTICS TYPES (Phase 3) =====

/**
 * A single data point for trend analysis
 */
export interface TrendPoint {
  date: string; // YYYY-MM-DD
  value: number;
  sessionId?: string;
  metadata?: Record<string, any>;
}

/**
 * E1RM trend for an exercise
 */
export interface E1RMTrend {
  exerciseId: string;
  exerciseName: string;
  points: TrendPoint[];
  currentE1RM?: number;
  peakE1RM?: number;
  peakDate?: string;
}

/**
 * Volume trend for an exercise or session
 */
export interface VolumeTrend {
  exerciseId?: string;
  exerciseName?: string;
  points: TrendPoint[];
  totalVolume: number;
  averageVolume: number;
}

/**
 * Session volume breakdown by intent
 */
export interface VolumeByIntent {
  intent: MovementIntent;
  volume: number;
  percentage: number;
  exerciseCount: number;
}

/**
 * Adherence statistics
 */
export interface AdherenceStats {
  totalProgramDays: number;
  completedSessions: number;
  skippedDays: number;
  adherencePercentage: number;
  currentStreak: number;
  longestStreak: number;
}

/**
 * Fatigue indicator from session data
 */
export interface FatigueIndicator {
  date: string;
  sessionId: string;
  fatigueScore: number; // 0-1
  indicators: {
    rpeAverage?: number;
    repDropPercentage?: number;
    exercisesSkipped?: number;
    sessionDurationVariance?: number;
  };
}
