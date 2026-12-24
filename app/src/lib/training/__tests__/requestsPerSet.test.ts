/** Network requests for one completed set, counted at fetch with the real Supabase client (N-0080). */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({ calls: [] as string[] }));

const jwt = (payload: object) =>
  ['{"alg":"HS256","typ":"JWT"}', JSON.stringify(payload), 'sig'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const exp = Math.floor(Date.now() / 1000) + 3600;
const user = { id: 'user-1', aud: 'authenticated', email: 'test@example.com', app_metadata: {}, user_metadata: {}, created_at: '' };
const item = { id: 'item-1', session_id: 's1', exercise_id: 'bench', planned: { sets: [] }, performed: { sets: [] }, skipped: false, training_sessions: { user_id: 'user-1', ended_at: null } };

async function countedFetch(input: any, init?: any): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  const method = init?.method ?? 'GET';
  net.calls.push(`${method} ${url.pathname.replace(/^\/(rest|auth)\/v1\//, '')}`);
  const single = String(new Headers(init?.headers).get('accept')).includes('vnd.pgrst.object');
  const row = url.pathname.endsWith('/user') ? user : url.pathname.includes('training_session') ? item : { id: 'x', session_item_id: 'item-1' };
  const body = url.pathname.endsWith('/user') || url.pathname.includes('/rpc/') || single ? row : [row];
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

vi.mock('@/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient('https://example.supabase.co', 'anon', {
    global: { fetch: countedFetch as typeof fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { supabase, readPersistedSession: async () => null };
});
vi.mock('@react-native-async-storage/async-storage', () => {
  const disk = new Map<string, string>();
  return {
    default: {
      getItem: async (key: string) => disk.get(key) ?? null,
      setItem: async (key: string, value: string) => { disk.set(key, value); },
      removeItem: async (key: string) => { disk.delete(key); },
    },
  };
});
vi.mock('@/lib/localData/database', () => ({
  initializeLocalDatabase: async () => ({ ok: false }),
  requireLocalDatabase: () => { throw new Error('no local database in this test'); },
}));

import { getTrainingSession, getTrainingSetLogs, updateSessionCursorState } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { applySetCompletion } from '@/lib/training/applySetCompletion';

const settle = () => new Promise((done) => setTimeout(done, 100));
const requests = async (run: () => Promise<unknown>) => {
  net.calls = [];
  await run();
  await settle();
  return [...net.calls];
};

beforeAll(async () => {
  vi.stubGlobal('fetch', countedFetch);
  await supabase.auth.setSession({ access_token: jwt({ sub: 'user-1', exp }), refresh_token: 'r' });
});
beforeEach(() => { net.calls = []; });

describe('requests per completed set', () => {
  it('counts', async () => {
    const save = await requests(() =>
      applySetCompletion({ sessionId: 's1', sessionItemId: 'item-1', exerciseId: 'bench', setIndex: 1, weight: 60, reps: 8 }));
    const cursor = await requests(() => updateSessionCursorState('s1', { phase: 'rest' }));
    const sessionRead = await requests(() => getTrainingSession('s1'));
    const logsRead = await requests(() => getTrainingSetLogs('item-1'));
    if (process.env.PRINT_REQUESTS) console.log(JSON.stringify({ save, cursor, sessionRead, logsRead }, null, 1));
    expect(save).toEqual(['POST rpc/complete_training_set', 'POST training_events']);
    expect(cursor).toEqual(['PATCH training_sessions']);
    expect(sessionRead).toHaveLength(2);
    expect(logsRead).toEqual(['GET training_set_logs']);
  });
});
