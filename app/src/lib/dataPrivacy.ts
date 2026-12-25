import AsyncStorage from '@react-native-async-storage/async-storage';
// The plain 'expo-file-system' import throws for writeAsStringAsync since SDK 54, so every export failed.
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { exportLocalDataSectionForUser, clearAllLocalDataForUser, type LocalDataExportSection } from '@/lib/localData/localDataPrivacy';
import { MEDITATION_LEGACY_ASYNC_STORAGE_KEY } from '@/lib/localData/meditationSessionsRepository';
import { RECOVERY_PROGRESS_LEGACY_STORAGE_KEY } from '@/lib/localData/recoveryProgressRepository';
import { MOOD_LEGACY_IMPORT_STATE_KEY_V2, MOOD_LEGACY_KEY_V1, MOOD_PENDING_KEY_V2 } from '@/lib/mood/moodOutbox';
import { supabase, clearDeletedAccountSession, flushAuthStorageMutations } from '@/lib/supabase';
import { beginPrivacyOperation, PrivacyIdentityChangedError } from '@/lib/privacyOperation';
import { queryClient } from '@/lib/queryClient';
import { ROUTINE_DAY_LEGACY_STORAGE_PREFIX, ROUTINE_INTENT_KEY } from '@/lib/routines';
import { logger } from '@/lib/logger';
import { clearAllIntents } from '@/lib/notifications/NotificationIntentStore';
import { reconcileNotifications } from '@/lib/notifications/NotificationScheduler';
import { PERSONAL_DATA_USER_ID_DELETE_TABLES, PERSONAL_DATA_SERVICE_ROLE_USER_ID_TABLES } from '@/lib/personalDataTables';
import { setHasOnboarded } from '@/state/onboarding';
import { resetProviderOnboardingComplete } from '@/state/providerPreferences';

type ExportPayload = {
  generatedAt: string;
  userId: string;
  meds: any[];
  meds_log: any[];
  mood_entries: any[];
  mood_checkins: any[];
  sleep_sessions: any[];
  sleep_candidates: any[];
  mindfulness_events: any[];
  meditation_sessions: any[];
  entries: any[];
  training_sessions: any[];
  training_program_instances: any[];
  training_profiles: any[];
  /** On-device SQLite mirrors (see `localDataPrivacy`). Never includes auth/session secrets. */
  localData: LocalDataExportSection | { error: string; note?: string };
};

/** Must match `MedDoseOfflineQueue` internal queue key. */
const MED_DOSE_QUEUE_LEGACY_KEY = '@reclaim/notifications/medDoseQueue';
/** Must match `api.ts` MED_LOGS_KEY. */
const MED_LOGS_LEGACY_KEY = '@reclaim/meds/logs/v1';

const SYNC_TIMESTAMP_KEYS = [
  '@reclaim/sync/last',
  '@reclaim/sync/health/last_attempt',
  '@reclaim/sync/health/last_success',
] as const;

const ASYNC_KEYS_TO_CLEAR = [
  '@reclaim/providerPreference:v1',
  'streaks:v1',
  'settings:user:v1',
  'settings:notificationPrefs',
  '@reclaim/refillReminders:v1',
];

async function fetchTable(table: string, userId: string) {
  const { data, error } = await supabase.from(table).select('*').eq('user_id', userId);
  if (error) throw error;
  return data ?? [];
}

/**
 * Removes known personal-data keys and prefix patterns from AsyncStorage (legacy + compatibility).
 * Does not touch SecureStore session material.
 */
async function clearPersonalAsyncStorageKeys(): Promise<void> {
  const keys = new Set<string>([
    ...ASYNC_KEYS_TO_CLEAR,
    MOOD_LEGACY_KEY_V1,
    MOOD_PENDING_KEY_V2,
    MOOD_LEGACY_IMPORT_STATE_KEY_V2,
    MEDITATION_LEGACY_ASYNC_STORAGE_KEY,
    RECOVERY_PROGRESS_LEGACY_STORAGE_KEY,
    MED_DOSE_QUEUE_LEGACY_KEY,
    MED_LOGS_LEGACY_KEY,
    ROUTINE_INTENT_KEY,
    '@reclaim/meditations/active',
    '@reclaim/meditation/settings/v1',
    '@reclaim/training/offline_queue',
    '@reclaim/training/pending_close_v1',
    '@reclaim/training/session_activity_v1',
    '@reclaim/training/idle_closed_v1',
    '@reclaim/sleep/settings',
    '@reclaim/sleep/wakeDetections',
    '@reclaim/health/connections',
    '@reclaim/health/preferredIntegration',
    '@reclaim/notifications/planFingerprint',
    '@reclaim/notifications/lastScheduled',
    '@reclaim/notifications/intents',
    '@reclaim/notifications/actionProcessed',
    '@reclaim/daily_signal/lastScheduled',
    '@reclaim/daily_signal/lastInsightId',
    '@reclaim/weekly_narrative/lastWeekNumber',
    '@reclaim/alpha_feedback_queue',
    '@reclaim/just_onboarded_hint',
    ...SYNC_TIMESTAMP_KEYS,
  ]);

  const allKeys = await AsyncStorage.getAllKeys();
  for (const k of allKeys) {
    // Auth storage is owned by the SDK; data-only deletion must preserve it.
    if (k.startsWith(ROUTINE_DAY_LEGACY_STORAGE_PREFIX)) keys.add(k);
    if (k.startsWith('@reclaim/training/sessionWriteBuffer/')) keys.add(k);
    if (k.startsWith('@reclaim/insights:seen:v1:')) keys.add(k);
    if (k.startsWith('@reclaim/wellness/')) keys.add(k);
    if (k.startsWith('@reclaim/health/notifications/last_')) keys.add(k);
  }

  await AsyncStorage.multiRemove([...keys]);
}

export async function exportUserData(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  const user = data.user;
  if (!user) throw new Error('No active session');

  const [
    meds,
    medLogs,
    moodEntries,
    moodCheckins,
    sleepSessions,
    sleepCandidates,
    mindfulness,
    meditation,
    entries,
    trainingSessions,
    trainingPrograms,
    trainingProfiles,
  ] = await Promise.all([
    fetchTable('meds', user.id),
    fetchTable('meds_log', user.id),
    fetchTable('mood_entries', user.id),
    fetchTable('mood_checkins', user.id),
    fetchTable('sleep_sessions', user.id),
    fetchTable('sleep_candidates', user.id),
    fetchTable('mindfulness_events', user.id),
    fetchTable('meditation_sessions', user.id),
    fetchTable('entries', user.id),
    fetchTable('training_sessions', user.id),
    fetchTable('training_program_instances', user.id),
    fetchTable('training_profiles', user.id),
  ]);

  const localDataResult = await exportLocalDataSectionForUser(user.id);
  const localData: ExportPayload['localData'] =
    'error' in localDataResult
      ? {
          error: localDataResult.error,
          note: 'On-device database export failed; other sections are from the cloud.',
        }
      : localDataResult;

  const payload: ExportPayload = {
    generatedAt: new Date().toISOString(),
    userId: user.id,
    meds,
    meds_log: medLogs,
    mood_entries: moodEntries,
    mood_checkins: moodCheckins,
    sleep_sessions: sleepSessions,
    sleep_candidates: sleepCandidates,
    mindfulness_events: mindfulness,
    meditation_sessions: meditation,
    entries,
    training_sessions: trainingSessions,
    training_program_instances: trainingPrograms,
    training_profiles: trainingProfiles,
    localData,
  };

  const fsModule = FileSystem as unknown as { cacheDirectory?: string | null; documentDirectory?: string | null };
  const cacheDir = fsModule.cacheDirectory ?? fsModule.documentDirectory ?? '';
  const fileUri = `${cacheDir}reclaim-export-${Date.now()}.json`;
  await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(payload, null, 2));

  const sharingAvailable = await Sharing.isAvailableAsync();
  if (sharingAvailable) {
    await Sharing.shareAsync(fileUri);
  }

  return fileUri;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

export async function exportUserDataPdf(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  const user = data.user;
  if (!user) throw new Error('No active session');

  const [meds, medLogs, moodEntries, sleepSessions] = await Promise.all([
    fetchTable('meds', user.id),
    fetchTable('meds_log', user.id),
    fetchTable('mood_entries', user.id),
    fetchTable('sleep_sessions', user.id),
  ]);

  const medNameMap = new Map<string, string>();
  meds.forEach((med: any) => {
    if (med?.id) medNameMap.set(String(med.id), med.name ?? med.title ?? med.id);
  });

  const moodRows = moodEntries
    .slice(0, 90)
    .reverse()
    .map(
      (e: any) =>
        `<tr><td>${escapeHtml(formatDate(e.created_at ?? ''))}</td><td>${escapeHtml(String(e.rating ?? '—'))}</td><td>${escapeHtml(String(e.energy ?? '—'))}</td><td>${escapeHtml(String(e.note ?? '').slice(0, 100))}</td></tr>`,
    )
    .join('');
  const sleepRows = sleepSessions
    .slice(0, 30)
    .reverse()
    .map(
      (s: any) =>
        `<tr><td>${escapeHtml(formatDate(s.start_time ?? ''))}</td><td>${escapeHtml(formatDate(s.end_time ?? ''))}</td><td>${escapeHtml(String(s.duration_min ?? s.durationMinutes ?? '—'))}</td><td>${escapeHtml(String(s.source ?? '—'))}</td></tr>`,
    )
    .join('');
  const medLogRows = medLogs
    .slice(0, 90)
    .reverse()
    .map((l: any) => {
      const medName = medNameMap.get(String(l.med_id)) ?? l.med_id ?? 'unknown';
      return `<tr><td>${escapeHtml(formatDate(l.taken_at ?? l.created_at ?? ''))}</td><td>${escapeHtml(medName)}</td><td>${escapeHtml(String(l.status ?? '—'))}</td></tr>`;
    })
    .join('');

  const generatedAt = formatDate(new Date().toISOString());
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: system-ui, sans-serif; font-size: 12px; padding: 20px; color: #1a1a1a; }
    h1 { font-size: 18px; margin-bottom: 4px; }
    .meta { color: #666; margin-bottom: 20px; font-size: 11px; }
    h2 { font-size: 14px; margin-top: 24px; margin-bottom: 8px; border-bottom: 1px solid #ddd; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #eee; font-size: 11px; }
    th { background: #f5f5f5; font-weight: 600; }
    .empty { color: #999; font-style: italic; }
    .disclaimer { margin-top: 24px; font-size: 10px; color: #888; }
  </style>
</head>
<body>
  <h1>Reclaim Health Summary</h1>
  <p class="meta">Generated ${escapeHtml(generatedAt)}. For clinician review. Not a medical record.</p>

  <h2>Mood (last 90 entries)</h2>
  <table>
    <tr><th>Date</th><th>Rating</th><th>Energy</th><th>Note</th></tr>
    ${moodRows || '<tr><td colspan="4" class="empty">No mood entries</td></tr>'}
  </table>

  <h2>Sleep (last 30 sessions)</h2>
  <table>
    <tr><th>Start</th><th>End</th><th>Duration (min)</th><th>Source</th></tr>
    ${sleepRows || '<tr><td colspan="4" class="empty">No sleep data</td></tr>'}
  </table>

  <h2>Medication log (last 90)</h2>
  <table>
    <tr><th>Date</th><th>Medication</th><th>Status</th></tr>
    ${medLogRows || '<tr><td colspan="3" class="empty">No medication log</td></tr>'}
  </table>

  <p class="disclaimer">Reclaim is not a medical device. This summary is for informational purposes only. Always consult a healthcare professional for medical advice.</p>
</body>
</html>
`;

  const { uri } = await Print.printToFileAsync({
    html,
    base64: false,
  });

  const sharingAvailable = await Sharing.isAvailableAsync();
  if (sharingAvailable) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: 'Reclaim PDF summary',
    });
  }

  return uri;
}

function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  const stringValue = String(value).replace(/"/g, '""');
  if (stringValue.includes(',') || stringValue.includes('\n')) {
    return `"${stringValue}"`;
  }
  return stringValue;
}

export async function exportUserDataCsv(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  const user = data.user;
  if (!user) throw new Error('No active session');

  const [meds, medLogs, moodEntries, sleepSessions] = await Promise.all([
    fetchTable('meds', user.id),
    fetchTable('meds_log', user.id),
    fetchTable('mood_entries', user.id),
    fetchTable('sleep_sessions', user.id),
  ]);

  const medNameMap = new Map<string, string>();
  meds.forEach((med: any) => {
    if (med?.id) {
      medNameMap.set(String(med.id), med.name ?? med.title ?? med.id);
    }
  });

  const csvLines: string[] = [];
  csvLines.push(`Generated at,${escapeCsvValue(new Date().toISOString())}`);
  csvLines.push(`User ID,${escapeCsvValue(user.id)}`);
  csvLines.push('');

  csvLines.push('Mood entries');
  csvLines.push('timestamp,rating,energy,tags,note');
  moodEntries.forEach((entry: any) => {
    const tags = Array.isArray(entry.tags) ? entry.tags.join('|') : '';
    csvLines.push(
      [
        entry.created_at,
        entry.rating ?? '',
        entry.energy ?? '',
        tags,
        entry.note ?? '',
      ]
        .map(escapeCsvValue)
        .join(','),
    );
  });
  csvLines.push('');

  csvLines.push('Sleep sessions');
  csvLines.push('start_time,end_time,duration_min,source,quality');
  sleepSessions.forEach((session: any) => {
    csvLines.push(
      [
        session.start_time,
        session.end_time,
        session.durationMin ?? session.duration_min ?? '',
        session.source ?? '',
        session.quality ?? '',
      ]
        .map(escapeCsvValue)
        .join(','),
    );
  });
  csvLines.push('');

  csvLines.push('Medication log');
  csvLines.push('logged_at,medication,status,note');
  medLogs.forEach((log: any) => {
    const medName = medNameMap.get(String(log.med_id)) ?? log.med_id ?? 'unknown';
    csvLines.push(
      [
        log.taken_at ?? log.created_at ?? '',
        medName,
        log.status ?? '',
        log.note ?? '',
      ]
        .map(escapeCsvValue)
        .join(','),
    );
  });

  const csvPayload = csvLines.join('\n');
  const fsModule = FileSystem as unknown as { cacheDirectory?: string | null; documentDirectory?: string | null };
  const cacheDir = fsModule.cacheDirectory ?? fsModule.documentDirectory ?? '';
  const fileUri = `${cacheDir}reclaim-export-${Date.now()}.csv`;
  await FileSystem.writeAsStringAsync(fileUri, csvPayload);

  const sharingAvailable = await Sharing.isAvailableAsync();
  if (sharingAvailable) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/csv',
      dialogTitle: 'Reclaim CSV export',
    });
  }

  return fileUri;
}

async function deleteUserKeyedTablesAsClient(userId: string): Promise<void> {
  for (const table of PERSONAL_DATA_USER_ID_DELETE_TABLES) {
    const { error: deleteError } = await supabase.from(table).delete().eq('user_id', userId);
    if (!deleteError) continue;
    logger.warn('[dataPrivacy] cloud delete failed', { table, message: deleteError.message });
    throw deleteError;
  }

}

export type AccountDeletionResult = { cleanupWarnings: string[] };
let deletionInFlight: Promise<AccountDeletionResult> | undefined;
let deletingUserId: string | undefined;

/** Account deletion is server-authoritative. Never substitute a partial client wipe. */
export function deleteAllPersonalData(confirmedUserId: string): Promise<AccountDeletionResult> {
  if (deletionInFlight) {
    if (deletingUserId === confirmedUserId) return deletionInFlight;
    return Promise.reject(new Error('Another account has a data request in progress.'));
  }
  let release: () => void;
  try { release = beginPrivacyOperation(confirmedUserId); }
  catch (error) { return Promise.reject(error); }
  deletingUserId = confirmedUserId;
  deletionInFlight = deleteAccountOnce(confirmedUserId).finally(() => {
    deletionInFlight = undefined;
    deletingUserId = undefined;
    release();
  });
  return deletionInFlight;
}

async function validatedPrivacyIdentity(confirmedUserId: string) {
  await flushAuthStorageMutations();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const session = sessionData.session;
  if (!session || session.user.id !== confirmedUserId) {
    throw new Error('The signed-in account changed. Please confirm the request again.');
  }
  // Explicit JWT: never validate A and then invoke with the SDK's current B token.
  const { data, error } = await supabase.auth.getUser(session.access_token);
  if (error) throw error;
  const user = data.user;
  if (!user || user.id !== confirmedUserId) throw new Error('Unable to confirm the selected account.');
  return { user, accessToken: session.access_token };
}

async function deleteAccountOnce(confirmedUserId: string): Promise<AccountDeletionResult> {
  const { user, accessToken } = await validatedPrivacyIdentity(confirmedUserId);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const { data: result, error: fnError } = await supabase.functions.invoke('delete-account', {
    body: {}, headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal,
  }).finally(() => clearTimeout(timeout));
  if (fnError) throw fnError;
  if (result?.ok !== true || result.userId !== confirmedUserId) {
    throw new Error('The server did not confirm account deletion. Please try again.');
  }

  const cleanupWarnings: string[] = [];
  const attempt = async (label: string, action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (cleanupError) {
      cleanupWarnings.push(label);
      logger.warn('[dataPrivacy] cleanup after confirmed account deletion failed', { label, cleanupError });
    }
  };

  // SIGNED_OUT unmounts user-scoped screens BEFORE resetting onboarding flags.
  // Failure in any cleanup task must not skip the remaining tasks or cache purge.
  try {
    cleanupWarnings.push(...await clearDeletedAccountSession(user.id));
  } catch (cleanupError) {
    // Defensive boundary for an external/native credential replacement: never
    // clear shared caches or sign out the newer identity after deleting A.
    if (cleanupError instanceof PrivacyIdentityChangedError) {
      logger.warn('[dataPrivacy] newer account preserved after deletion', { cleanupError });
      return { cleanupWarnings: ['Account changed; shared device data preserved'] };
    }
    cleanupWarnings.push('Sign-in session');
    logger.warn('[dataPrivacy] deleted-account sign-out failed', { cleanupError });
  }
  await attempt('Pending queries', () => queryClient.cancelQueries());
  queryClient.clear();
  await attempt('Notification intents', clearAllIntents);
  await attempt('Notifications', reconcileNotifications);
  await attempt('Onboarding cache', () => setHasOnboarded(user.id, false));
  await attempt('Provider preferences', resetProviderOnboardingComplete);
  await attempt('On-device records', async () => {
    const localClear = await clearAllLocalDataForUser(user.id);
    if (!localClear.ok) throw new Error(localClear.error);
  });
  await attempt('Local caches', clearPersonalAsyncStorageKeys);
  queryClient.clear();
  return { cleanupWarnings: [...new Set(cleanupWarnings)] };
}

/** Limited, explicit data-only operation: preserves auth/profile and NEVER calls
 * delete-account. Not exposed as an "all data" wipe: service-only tables remain.
 */
export async function deleteClientDeletableDataKeepingAccount(confirmedUserId: string): Promise<{ retainedTables: string[] }> {
  const release = beginPrivacyOperation(confirmedUserId);
  try {
    const { user } = await validatedPrivacyIdentity(confirmedUserId);
    await deleteUserKeyedTablesAsClient(user.id);
    await clearAllIntents();
    await reconcileNotifications();
    await queryClient.cancelQueries();
    queryClient.clear();
    const localClear = await clearAllLocalDataForUser(user.id);
    if (!localClear.ok) throw new Error(localClear.error);
    await clearPersonalAsyncStorageKeys();
    return { retainedTables: [
      'profiles',
      ...PERSONAL_DATA_SERVICE_ROLE_USER_ID_TABLES.filter(
        table => !(PERSONAL_DATA_USER_ID_DELETE_TABLES as readonly string[]).includes(table),
      ),
    ] };
  } finally { release(); }
}

