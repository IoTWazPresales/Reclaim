import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, string>());
vi.mock('@/persistence/ScopedStorage', () => ({
  getItemScoped: async (user: string, key: string) => store.get(`${user}:${key}`) ?? null,
  setItemScoped: async (user: string, key: string, value: string) => void store.set(`${user}:${key}`, value),
  removeItemScoped: async (user: string, key: string) => void store.delete(`${user}:${key}`),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }));

import { ONBOARDING_ROUTE_ORDER, type OnboardingRouteName } from '../onboardingProgress';
import { FOCUS_STEPS, ONBOARDING_FOCUSES, clearOnboardingFocus, loadOnboardingFocus, nextOnboardingStep, previousOnboardingStep, saveOnboardingFocus, setOnboardingLanding, takeOnboardingLanding } from '../onboardingFocus';

describe('onboarding focus', () => {
  beforeEach(() => store.clear());

  it('reaches Finish from Welcome for every answer, one screen in between at most unless everything was asked for', () => {
    for (const focus of ONBOARDING_FOCUSES) {
      const seen: OnboardingRouteName[] = ['Welcome'];
      while (seen[seen.length - 1] !== 'Finish' && seen.length < 20) seen.push(nextOnboardingStep(focus, seen[seen.length - 1]));
      expect(seen, focus).toEqual(FOCUS_STEPS[focus]);
      if (focus !== 'all') expect(seen.length).toBeLessThanOrEqual(3);
    }
    expect(FOCUS_STEPS.all).toEqual(ONBOARDING_ROUTE_ORDER);
  });

  it('goes back one step and stops at Welcome', () => {
    expect(previousOnboardingStep('sleep', 'Finish')).toBe('Sleep');
    expect(previousOnboardingStep('training', 'Finish')).toBe('Welcome');
    expect(previousOnboardingStep('all', 'Welcome')).toBe('Welcome');
  });

  it('remembers the answer after the app is closed, and keeps the full tour for setups started before', async () => {
    expect(await loadOnboardingFocus('u')).toBe('all');
    await saveOnboardingFocus('u', 'training');
    expect(await loadOnboardingFocus('u')).toBe('training');
    expect(await loadOnboardingFocus('other')).toBe('all');
    await clearOnboardingFocus('u');
    expect(await loadOnboardingFocus('u')).toBe('all');
  });

  it('opens the chosen part once', () => {
    setOnboardingLanding('training');
    expect(takeOnboardingLanding()).toBe('training');
    expect(takeOnboardingLanding()).toBeNull();
  });
});
