import { useQuery } from '@tanstack/react-query';
import { listLoggedLifts } from '@/lib/api';

export const LOGGED_LIFTS_KEY = ['training:sessions', 'loggedLifts'] as const;

/** All logged sets. Shares the `training:sessions` prefix, so finishing a workout refreshes it. */
export function useLoggedLifts(enabled = true) {
  return useQuery({ queryKey: LOGGED_LIFTS_KEY, queryFn: listLoggedLifts, enabled, staleTime: 300_000, retry: false, throwOnError: false });
}
