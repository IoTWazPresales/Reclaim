/// <reference types="node" />
import type { ExpoConfig } from '@expo/config';

// ✅ Expo automatically loads .env files when running 'expo start'
// Environment variables are available via process.env
const ENV = process?.env ?? ({} as NodeJS.ProcessEnv);
const scheme = ENV.EXPO_PUBLIC_APP_SCHEME ?? 'reclaim';
const EAS_PROJECT_ID = 'd053ca52-e860-4241-822b-8f821974f884';

const config: ExpoConfig = {
  name: 'Reclaim',
  slug: 'reclaim-app',
  version: '1.0.6',

  // Bump with every native change, so an older install never receives JavaScript that needs it.
  // android/ is uploaded as it is: android/app/build.gradle and expo_runtime_version in
  // strings.xml must carry the same values (nativeProjectVersion.test.ts).
  runtimeVersion: '1.0.6',

  // ✅ New Architecture enabled (required for Reanimated 4.x)
  newArchEnabled: true,

  scheme,
  orientation: 'default',
  icon: './assets/icon.png',
 
  splash: {
    image: './assets/icon-fg-transparent-1024.png',
    resizeMode: 'contain',
    backgroundColor: '#0b1220',
  },

  android: {
    // Note: shown as "ignored" because you have /android — that's normal
    package: 'com.fissioncorporation.reclaim',
    // Keep in sync with android/app/build.gradle for local Gradle builds; EAS production may use remote/autoIncrement.
    // Local floor after Play consumed vc14 on upload — next production AAB must be > 14.
    versionCode: 15,
    permissions: [
      'POST_NOTIFICATIONS',
      'WAKE_LOCK',
      'VIBRATE',
      'INTERNET',
      /** Allows delayed training rest/next-set alarms to fire close to wall-clock while device is idle (Android 12+). */
      'SCHEDULE_EXACT_ALARM',
      /** Real guided-session FGS (health type) — not Expo sticky. */
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_HEALTH',
      'ACTIVITY_RECOGNITION',
    ],
    adaptiveIcon: {
      foregroundImage: './assets/icon-fg-transparent-1024.png',
      backgroundColor: '#0b1220',
    },
    intentFilters: [
      { action: 'VIEW', category: ['BROWSABLE', 'DEFAULT'], data: [{ scheme }] },
    ],
  },

  plugins: [
    'expo-sqlite',
    'expo-secure-store',
    'expo-notifications',
    'expo-web-browser',
    [
      'expo-calendar',
      {
        calendarPermission: 'Allow Reclaim to access your calendar to show your schedule.',
        remindersPermission: 'Allow Reclaim to access your reminders.',
      },
    ],
    ['expo-build-properties', { android: { minSdkVersion: 29 }, ios: {}, newArchEnabled: true }],
    [
      "@sentry/react-native/expo",
      {
        "url": "https://sentry.io/",
        "project": "react-native",
        "organization": "fission-corporation"
      }
    ],
    // Patch generated MainActivity for Health Connect permission delegate initialization
    './plugins/withHealthConnectPermissionDelegate',
    // Ensure Health Connect uses-permission entries exist for the record types we request.
    './plugins/withHealthConnectPermissions',
    // Add required rationale intent-filter for Health Connect permission flow on Android 14+.
    './plugins/withHealthConnectRationaleIntent',
    // Patch react-native-health-connect to use the correct permission contract on Android 14+.
    './plugins/withReactNativeHealthConnectAndroid14ContractFix',
    // Patch expo-notifications for live rest countdown (chronometer) on Android.
    './plugins/withExpoNotificationsChronometer',
    // Real Android FGS for guided training (health type) — replaces Expo sticky session-active.
    './plugins/withGuidedSessionForegroundService',
    // Exact-alarm runtime check + settings intent for guided soft UX (U4).
    './plugins/withExactAlarmModule',
    // If you decide to *disable* OTA updates entirely, uncomment the next line
    // ['expo-updates', { enabled: false }],
  ],

  extra: {
    eas: { projectId: EAS_PROJECT_ID },
    supabaseUrl: ENV.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: ENV.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
    appScheme: scheme,
    /** Set by EAS on the build machine. Shown in About and logged with app_launched. */
    gitSha: ENV.EAS_BUILD_GIT_COMMIT_HASH ?? null,
  },

  // Keep this only if you plan to use EAS Updates
  updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}` },

  owner: 'eliasonw',

  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.fissioncorporation.reclaim',
    buildNumber: '1',
    infoPlist: {
      NSCalendarsUsageDescription: '...',
      NSRemindersUsageDescription: '...',
      NSHealthShareUsageDescription: 'Reclaim uses HealthKit to read your sleep, heart rate, and activity data to provide personalized insights and support your mental health journey.',
      NSHealthUpdateUsageDescription: 'Reclaim may write sleep and activity data to HealthKit to help you track patterns over time.',
    },
  },
};

export default config;
