/**
 * A failed token refresh signs the user out only when the server says the refresh token is no
 * longer valid (N-0081).
 *
 * supabase-js deletes the saved session on every refresh answer it does not consider a network
 * problem. That includes a rate limit, a server error and the login page of a public Wi-Fi.
 * Those are turned into a network failure here, so the session stays and is refreshed later.
 */
const REFRESH_TIMEOUT_MS = 15_000;

const INVALID_TOKEN_CODES = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
  'user_not_found',
  'user_banned',
  'invalid_grant',
]);

async function saysTokenIsInvalid(response: Response): Promise<boolean> {
  if (![400, 401, 403, 404].includes(response.status)) return false;
  try {
    const body = (await response.clone().json()) as Record<string, unknown> | null;
    return (
      [body?.error_code, body?.code, body?.error].some((code) => INVALID_TOKEN_CODES.has(String(code))) ||
      /invalid refresh token|refresh token not found/i.test(String(body?.msg ?? body?.message ?? body?.error_description ?? ''))
    );
  } catch (error) {
    // Not an answer from the auth server.
    if (__DEV__) console.warn('[auth] refresh answer is not JSON', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

export const refreshSafeFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes('/auth/v1/token?grant_type=refresh_token')) return fetch(input, init);

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), REFRESH_TIMEOUT_MS);
  try {
    const response = await fetch(input, { ...init, signal: timeout.signal });
    if (response.ok || (await saysTokenIsInvalid(response))) return response;
    throw new Error(`Token refresh unavailable (${response.status})`);
  } finally {
    clearTimeout(timer);
  }
};
