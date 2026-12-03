/**
 * Guided preflight result model and display labels (N-0075 A4). Pure: no native
 * imports, so UI components and their tests can use it. Checks run in guidedPreflight.ts.
 */
export type GuidedPreflightStatus = 'ok' | 'warn' | 'block';
export type GuidedPreflightCheckId =
  | 'notification_permission'
  | 'training_channel'
  | 'wear_channel'
  | 'training_categories'
  | 'activity_recognition'
  | 'exact_alarms'
  | 'battery_optimisation';
export type GuidedPreflightFix =
  | 'request_notification_permission'
  | 'open_app_settings'
  | 'request_activity_recognition'
  | 'open_exact_alarm_settings'
  | 'open_battery_optimisation_settings';

export type GuidedPreflightCheck = {
  id: GuidedPreflightCheckId;
  status: GuidedPreflightStatus;
  message: string;
  fix?: GuidedPreflightFix;
  /** exact_alarms only: the warning is snoozed until this instant (ISO). */
  snoozedUntil?: string;
  /** training_categories only: categories were missing and were re-registered. */
  reregistered?: boolean;
};

export type GuidedPreflightResult = {
  checks: GuidedPreflightCheck[];
  checkedAt: string;
};

export const GUIDED_PREFLIGHT_LABELS: Record<GuidedPreflightCheckId, string> = {
  notification_permission: 'Notifications',
  training_channel: 'Training alerts',
  wear_channel: 'Watch session tile',
  training_categories: 'Set and rest buttons',
  activity_recognition: 'Physical activity',
  exact_alarms: 'Alarms & reminders',
  battery_optimisation: 'Battery optimisation',
};

export const GUIDED_PREFLIGHT_FIX_LABELS: Record<GuidedPreflightFix, string> = {
  request_notification_permission: 'Allow',
  open_app_settings: 'Open settings',
  request_activity_recognition: 'Allow',
  open_exact_alarm_settings: 'Open settings',
  open_battery_optimisation_settings: 'Open settings',
};

export function blockingChecks(result: GuidedPreflightResult | null | undefined): GuidedPreflightCheck[] {
  return (result?.checks ?? []).filter((c) => c.status === 'block');
}

export function hasBlockingCheck(result: GuidedPreflightResult | null | undefined): boolean {
  return blockingChecks(result).length > 0;
}

/** Ids blocked now that were not blocked before (resume / foreground re-run banner). */
export function newBlockingIds(
  previous: GuidedPreflightResult | null | undefined,
  next: GuidedPreflightResult,
): GuidedPreflightCheckId[] {
  const before = new Set(blockingChecks(previous).map((c) => c.id));
  return blockingChecks(next)
    .map((c) => c.id)
    .filter((id) => !before.has(id));
}
