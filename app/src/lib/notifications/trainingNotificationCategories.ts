/**
 * One definition of the guided-training notification categories.
 *
 * Registered on app start (useNotifications) and re-registered by the guided preflight
 * when Android has lost them. Both callers use this list, so re-registration can never
 * drop SKIP_SET from TRAINING_SET (the reason the old precheck refused to register).
 */
import * as Notifications from 'expo-notifications';

export type TrainingCategoryAction = {
  identifier: string;
  buttonTitle: string;
  options: { opensAppToForeground: boolean };
};

export const TRAINING_SET_CATEGORY_ID = 'TRAINING_SET';
export const TRAINING_REST_CATEGORY_ID = 'TRAINING_REST';
export const TRAINING_FINISH_CATEGORY_ID = 'TRAINING_FINISH';

export const TRAINING_NOTIFICATION_CATEGORIES: ReadonlyArray<{
  identifier: string;
  actions: ReadonlyArray<TrainingCategoryAction>;
}> = [
  {
    // Training set actions: Done logs set, Skip advances without logging, Edit opens app
    identifier: TRAINING_SET_CATEGORY_ID,
    actions: [
      {
        identifier: 'SET_DONE',
        buttonTitle: 'Done',
        // Background like meds Taken: Wear/lock Done should not force unlock.
        // Handler runs via TaskManager + AppState drain; durable rest applies when UI mounts.
        options: { opensAppToForeground: false },
      },
      {
        identifier: 'SKIP_SET',
        buttonTitle: 'Skip',
        options: { opensAppToForeground: false },
      },
      {
        identifier: 'EDIT_SET',
        buttonTitle: 'Edit',
        options: { opensAppToForeground: true },
      },
    ],
  },
  {
    // Rest notifications: "Next set" skips the rest timer and starts the set immediately.
    identifier: TRAINING_REST_CATEGORY_ID,
    actions: [
      {
        identifier: 'NEXT_SET',
        buttonTitle: 'Next set',
        options: { opensAppToForeground: false },
      },
    ],
  },
  {
    // "Finish workout?" after the last logged set. Both act without unlocking the phone.
    identifier: TRAINING_FINISH_CATEGORY_ID,
    actions: [
      {
        identifier: 'FINISH_WORKOUT',
        buttonTitle: 'Finish',
        options: { opensAppToForeground: false },
      },
      {
        identifier: 'STILL_TRAINING',
        buttonTitle: 'Still training',
        options: { opensAppToForeground: false },
      },
    ],
  },
];

export const TRAINING_CATEGORY_IDS: ReadonlyArray<string> = TRAINING_NOTIFICATION_CATEGORIES.map(
  (c) => c.identifier,
);

export async function registerTrainingNotificationCategories(): Promise<void> {
  for (const category of TRAINING_NOTIFICATION_CATEGORIES) {
    await Notifications.setNotificationCategoryAsync(
      category.identifier,
      category.actions.map((a) => ({ ...a, options: { ...a.options } })),
    );
  }
}
