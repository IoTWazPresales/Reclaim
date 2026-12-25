/**
 * What a new user wants help with first, and the setup steps that answer needs.
 * One answer means one or two screens instead of seven; "a bit of everything" keeps the full tour.
 */
import { getItemScoped, removeItemScoped, setItemScoped } from '@/persistence/ScopedStorage';
import { logger } from '@/lib/logger';
import type { OnboardingRouteName } from '@/lib/onboardingProgress';

export const ONBOARDING_FOCUSES = ['training', 'sleep', 'mood', 'meds', 'all'] as const;
export type OnboardingFocus = (typeof ONBOARDING_FOCUSES)[number];

const FOCUS_KEY = 'onboarding:focus:v1';

export const FOCUS_STEPS: Record<OnboardingFocus, readonly OnboardingRouteName[]> = {
  training: ['Welcome', 'Finish'],
  sleep: ['Welcome', 'Sleep', 'Finish'],
  mood: ['Welcome', 'MoodCheckin', 'Finish'],
  meds: ['Welcome', 'Meds', 'Finish'],
  all: ['Welcome', 'Capabilities', 'MoodCheckin', 'Reset', 'Meds', 'Sleep', 'Finish'],
};

export function nextOnboardingStep(focus: OnboardingFocus, route: OnboardingRouteName): OnboardingRouteName {
  const steps = FOCUS_STEPS[focus];
  const at = steps.indexOf(route);
  return at < 0 ? 'Finish' : steps[Math.min(at + 1, steps.length - 1)];
}

export function previousOnboardingStep(focus: OnboardingFocus, route: OnboardingRouteName): OnboardingRouteName {
  const at = FOCUS_STEPS[focus].indexOf(route);
  return at <= 0 ? 'Welcome' : FOCUS_STEPS[focus][at - 1];
}

export async function saveOnboardingFocus(userId: string | null | undefined, focus: OnboardingFocus): Promise<void> {
  if (!userId) return;
  try {
    await setItemScoped(userId, FOCUS_KEY, focus);
  } catch (e) {
    // Only resuming after the app was closed depends on this; the full tour is the fallback.
    logger.warn('[onboardingFocus] answer not saved', e);
  }
}

/** Setups that began before this question existed keep the full tour. */
export async function loadOnboardingFocus(userId: string | null | undefined): Promise<OnboardingFocus> {
  if (!userId) return 'all';
  try {
    const saved = await getItemScoped(userId, FOCUS_KEY);
    return ONBOARDING_FOCUSES.find((focus) => focus === saved) ?? 'all';
  } catch (e) {
    if (__DEV__) logger.debug('[onboardingFocus] load', e);
    return 'all';
  }
}

export async function clearOnboardingFocus(userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  try {
    await removeItemScoped(userId, FOCUS_KEY);
  } catch (e) {
    if (__DEV__) logger.debug('[onboardingFocus] clear', e);
  }
}

/** Where the app opens once, right after setup. Memory only: after a restart it opens on Home as usual. */
let landing: OnboardingFocus | null = null;
export function setOnboardingLanding(focus: OnboardingFocus): void {
  landing = focus;
}
export function takeOnboardingLanding(): OnboardingFocus | null {
  const taken = landing;
  landing = null;
  return taken;
}
