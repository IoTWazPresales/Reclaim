/** The app opens from the saved sign-in, whatever the network does (N-0081). Real supabase-js client. */
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ secure: new Map<string, string>() }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => state.secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { state.secure.set(key, value); },
  deleteItemAsync: async (key: string) => { state.secure.delete(key); },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => (key === '@reclaim/health_disclaimer_seen' ? '1' : null),
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => undefined }) }, Platform: { OS: 'android' } }));
vi.mock('@/lib/api', () => ({ ensureProfile: async () => undefined }));
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('expo-linking', () => ({ parse: () => ({}) }));

const KEY = 'sb-test-auth-token';
const seconds = (offset: number) => Math.floor(Date.now() / 1000) + offset;
const saved = (offset: number, refreshToken = 'saved-refresh') => ({
  access_token: `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: 'user-1', exp: seconds(offset) })).toString('base64url')}.sig`,
  refresh_token: refreshToken, token_type: 'bearer', expires_in: 3600, expires_at: seconds(offset),
  user: { id: 'user-1', aud: 'authenticated', email: 'test@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
});
const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

let renderer: ReactTestRenderer | undefined;
let client: { auth: { stopAutoRefresh(): Promise<void>; getSession(): Promise<any> } } | undefined;
const seen: { signedIn: boolean; loading: boolean; route: string; holdsSplash: boolean; message: string }[] = [];

async function open(network: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', network);
  const { AuthProvider, useAuth } = await import('../AuthProvider');
  const { useStartupGateState } = await import('@/startup/useStartupGate');
  const { getHasOnboarded } = await import('@/state/onboarding');
  client = (await import('@/lib/supabase')).supabase;
  function Probe() {
    const { session, loading } = useAuth();
    const [status, setStatus] = React.useState<'unknown' | 'yes'>('unknown');
    React.useEffect(() => {
      if (session) void getHasOnboarded(session.user.id).then((yes) => { if (yes) setStatus('yes'); });
    }, [session?.user?.id]);
    const gate = useStartupGateState({ authLoading: loading, session, onboardStatus: status, fontsReady: true });
    React.useEffect(() => { if (gate.phase === 'notifications') gate.completeNotifications(); }, [gate.phase]);
    seen.push({ signedIn: !!session, loading, route: gate.routeTarget, holdsSplash: gate.shouldHoldSplash, message: gate.splashMessage });
    return null;
  }
  await act(async () => { renderer = create(<AuthProvider><Probe /></AuthProvider>); });
}
const later = (ms: number) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });

beforeEach(() => {
  vi.resetModules();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  seen.length = 0;
  state.secure.clear();
  state.secure.set('reclaim_has_onboarded_v1_user-1', '1');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', 'key');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  await client?.auth.stopAutoRefresh();
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('opening the app', () => {
  it('airplane mode with an expired access token: straight into the app, still signed in', async () => {
    state.secure.set(KEY, JSON.stringify(saved(-7200)));
    await open(vi.fn(async () => { throw new TypeError('Network request failed'); }));
    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ signedIn: true, route: 'app', holdsSplash: false }), { timeout: 1000 });
    await later(1500);
    expect(seen.at(-1)).toMatchObject({ signedIn: true, route: 'app', holdsSplash: false });
    expect(state.secure.has(KEY)).toBe(true);
    expect(seen.some((s) => /sign-in/i.test(s.message))).toBe(false);
  });

  it('a network that never answers does not hold the app', async () => {
    state.secure.set(KEY, JSON.stringify(saved(-7200)));
    await open(vi.fn(() => new Promise<Response>(() => undefined)));
    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ route: 'app', holdsSplash: false }), { timeout: 1000 });
  });

  it.each([
    ['a Wi-Fi login page', 403, '<html>Sign in to Wi-Fi</html>'],
    ['a rate limit', 429, { error_code: 'over_request_rate_limit', msg: 'slow down' }],
    ['a server error', 500, { error_code: 'unexpected_failure', msg: 'database down' }],
  ])('%s during the refresh keeps the sign-in', async (_name, status, body) => {
    state.secure.set(KEY, JSON.stringify(saved(-7200)));
    const network = answer(status, body);
    await open(network);
    await vi.waitFor(() => expect(network).toHaveBeenCalled());
    await later(300);
    expect(seen.at(-1)).toMatchObject({ signedIn: true, route: 'app' });
    expect(state.secure.has(KEY)).toBe(true);
  });

  it('signs out when the server says the refresh token is invalid', async () => {
    state.secure.set(KEY, JSON.stringify(saved(-7200)));
    await open(answer(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }));
    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ signedIn: false, route: 'auth' }), { timeout: 3000 });
    expect(state.secure.has(KEY)).toBe(false);
  });

  it('refreshes an expired token in the background', async () => {
    state.secure.set(KEY, JSON.stringify(saved(-7200)));
    await open(answer(200, saved(3600, 'next-refresh')));
    await vi.waitFor(() => expect(JSON.parse(state.secure.get(KEY)!).refresh_token).toBe('next-refresh'), { timeout: 3000 });
    expect(seen.at(-1)).toMatchObject({ signedIn: true, route: 'app' });
  });

  it('without a saved sign-in it shows the sign-in screen', async () => {
    await open(vi.fn(async () => { throw new TypeError('Network request failed'); }));
    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ signedIn: false, loading: false, route: 'auth' }));
  });
});
