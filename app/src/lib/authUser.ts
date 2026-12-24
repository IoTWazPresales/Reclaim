/**
 * Who is signed in, without asking the server (N-0080).
 *
 * `supabase.auth.getUser()` is a network request. Every caller only needs the id for a query that
 * row level security checks anyway. Account deletion and data export still ask the server.
 */
import type { User } from '@supabase/supabase-js';
import { readPersistedSession, supabase } from '@/lib/supabase';

/** Matches the margin supabase-js uses before it refreshes. */
const EXPIRY_MARGIN_MS = 90_000;

export async function getSessionUser(): Promise<User | null> {
  const stored = await readPersistedSession();
  // With an expired token getSession waits for a refresh, up to half a minute without a connection.
  if (stored && (stored.expires_at ?? 0) * 1000 - EXPIRY_MARGIN_MS <= Date.now()) return stored.user;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user ?? null;
}
