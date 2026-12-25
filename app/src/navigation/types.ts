import type { NavigatorScreenParams } from '@react-navigation/native';
import type { MedsStackParamList } from '@/routing/MedsStack';

/** Deep-link params for tab screens (e.g. Settings expandable sections). */
export type SettingsTabParams = {
  openSection?: 'support' | 'profile' | 'notifications' | 'sleep' | 'recovery' | 'meds' | 'privacy' | 'about';
  openModal?: string;
};

export type TabsParamList = {
  Home: undefined;
  Analytics: undefined;
  Settings: SettingsTabParams | undefined;
};

export type DrawerParamList = {
  HomeTabs: NavigatorScreenParams<TabsParamList>;

  // ✅ Drawer-first core screens
  Sleep: undefined;
  Mood: undefined;

  Meds: NavigatorScreenParams<MedsStackParamList> | undefined;
  Training:
    | {
        /** Opens plan setup, right after a new user chose training. */
        openSetup?: boolean;
        notification?: {
          /** Incoming from deep link; 'next_set' is normalized to 'set_done' in TrainingScreen */
          action: 'set_done' | 'edit_set' | 'next_set';
          sessionId?: string;
          exerciseId?: string;
          setIndex?: number;
          /** Watch/notification SET_DONE — TrainingSessionView enters rest for completed set before next work */
          guidedExternalSetDone?: import('@/lib/training/guidedExternalSetDoneTransition').GuidedExternalSetDonePayload;
          /** REST Next set deep-link — guides SetFocus vs edit when performed state is stale */
          fromRestNextSet?: boolean;
        };
      }
    | undefined;
  Mindfulness:
    | {
        autoStart?: boolean | 'true' | 'false' | string;
        intervention?: string;
      }
    | undefined;
  Meditation:
    | {
        type?: string;
        source?: string;
        autoStart?: boolean | 'true' | 'false' | string;
        note?: string;
      }
    | undefined;
  Integrations: undefined;
  Notifications: undefined;
  About: undefined;
  DataPrivacy: undefined;
  EvidenceNotes: undefined;
  ReclaimMoments: undefined;
  Diagnostics: undefined;
  /** DEV-only: guided training notification trace viewer */
  GuidedTraceViewer: undefined;
  /** __DEV__-only: three UI direction mock lab */
  DesignLab: undefined;
};

export type RootStackParamList = {
  Auth: undefined;
  Onboarding: undefined;
  App: NavigatorScreenParams<DrawerParamList>;
  /** __DEV__-only: reachable from Auth without a session, for direction screenshots */
  DesignLab: undefined;
  OnboardRetry: undefined;
};
