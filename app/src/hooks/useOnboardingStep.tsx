/** One place that decides which setup screen comes next, from the user's answer on Welcome. */
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { OnboardingStackParamList } from '@/routing/OnboardingNavigator';
import { useAuth } from '@/providers/AuthProvider';
import { useSyncOnboardingRoute } from '@/hooks/useSyncOnboardingRoute';
import { nextOnboardingStep, previousOnboardingStep, saveOnboardingFocus, type OnboardingFocus } from '@/lib/onboardingFocus';
import type { OnboardingRouteName } from '@/lib/onboardingProgress';

type FocusValue = { focus: OnboardingFocus; setFocus: (focus: OnboardingFocus) => void };
const FocusContext = createContext<FocusValue>({ focus: 'all', setFocus: () => undefined });

export function OnboardingFocusProvider({ initial, children }: { initial: OnboardingFocus; children: React.ReactNode }) {
  const [focus, setFocus] = useState(initial);
  const value = useMemo(() => ({ focus, setFocus }), [focus]);
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useOnboardingStep(route: OnboardingRouteName) {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const { session } = useAuth();
  const userId = session?.user?.id;
  const { focus, setFocus } = useContext(FocusContext);
  useSyncOnboardingRoute(route);

  const goNext = useCallback(() => navigation.replace(nextOnboardingStep(focus, route)), [navigation, focus, route]);
  // Steps replace each other, so the stack has nothing to go back to.
  const goBack = useCallback(() => navigation.replace(previousOnboardingStep(focus, route)), [navigation, focus, route]);
  const chooseFocus = useCallback((chosen: OnboardingFocus) => {
    setFocus(chosen);
    void saveOnboardingFocus(userId, chosen);
    navigation.replace(nextOnboardingStep(chosen, route));
  }, [navigation, route, setFocus, userId]);
  return { focus, goNext, goBack, chooseFocus };
}
