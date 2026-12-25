import { getSessionUser } from '@/lib/authUser';
import { markOnboardingComplete } from '@/lib/onboardingService';
import { logger } from '@/lib/logger';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearOnboardingFocus, setOnboardingLanding, type OnboardingFocus } from '@/lib/onboardingFocus';
import { clearOnboardingMoodSavedHint, clearOnboardingStep } from '@/lib/onboardingProgress';

async function currentUserId(): Promise<string | null> {
  try {
    return (await getSessionUser())?.id ?? null;
  } catch (e) {
    logger.warn('[completeOnboarding] no user yet', e);
    return null;
  }
}

/**
 * Marks onboarding complete via onboardingService, and flags the current session as "just onboarded"
 * for the hint on Home. With a focus, the app opens once on that part instead of Home.
 */
export async function completeOnboarding(focus?: OnboardingFocus): Promise<void> {
  const userId = (await currentUserId()) ?? (await currentUserId());
  if (userId) {
    try {
      await markOnboardingComplete(userId);
    } catch (e) {
      logger.warn('[completeOnboarding] markOnboardingComplete failed:', e);
    }
    await clearOnboardingStep(userId);
    await clearOnboardingMoodSavedHint(userId);
    await clearOnboardingFocus(userId);
  } else {
    logger.warn('[completeOnboarding] Could not mark complete: userId unavailable');
  }

  try {
    await AsyncStorage.setItem('@reclaim/just_onboarded_hint', '1');
  } catch (e) {
    if (__DEV__) logger.debug('[completeOnboarding] home hint not saved', e);
  }

  if (focus) setOnboardingLanding(focus);
  // Signal Dashboard to show post-onboarding hint once
  (globalThis as any).__justOnboarded = true;

  // Trigger RootNavigator to re-check onboarding status
  // RootNavigator will read from SecureStore (which we just set) and update state
  if ((globalThis as any).__refreshOnboarding) {
    (globalThis as any).__refreshOnboarding();
  }
}
