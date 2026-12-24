// src/lib/supabase.ts
import { createClient, type Session } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { refreshSafeFetch } from './authRefreshFetch';
import { assertAuthIdentityMayPersist, getPrivacyOperationOwner, PrivacyIdentityChangedError } from './privacyOperation';

// ✅ Always pull from process.env for Expo (EAS builds use these automatically)
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

const SECURESTORE_LIMIT = 1900; // Expo SecureStore warns above ~2KB
const FALLBACK_PREFIX = '@reclaim/supabase/fallback/';
// Same key as Supabase's default; explicit so account deletion can purge both stores.
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL || 'https://placeholder.supabase.co').hostname.split('.')[0]}-auth-token`;
const deletedAccountIds = new Set<string>();
let pendingStorageMutation: Promise<void> = Promise.resolve();

// Drain writes that began before a privacy lease before validating its identity.
// New writes are checked at execution, so a queued foreign sign-in cannot slip in.
function serializeStorageMutation(action: () => Promise<void>): Promise<void> {
  const result = pendingStorageMutation.then(action);
  pendingStorageMutation = result.catch(() => {
    if (__DEV__) console.warn('[auth] storage mutation rejected');
  });
  return result;
}
export async function flushAuthStorageMutations(): Promise<void> {
  await pendingStorageMutation;
}

export function isDeletedAccount(userId: string): boolean {
  return deletedAccountIds.has(userId);
}

function belongsToDeletedAccount(value: string): boolean {
  try {
    return isDeletedAccount(JSON.parse(value)?.user?.id);
  } catch (error) {
    // Bootstrap storage cannot import logger (logger itself imports this client).
    if (__DEV__) console.warn('[auth] unreadable persisted session');
    return false;
  }
}

/** Never the value: it holds the tokens. The logger imports this client, so it cannot be used here. */
function reportStorageProblem(step: string, error: unknown): void {
  if (__DEV__) console.warn(`[auth] ${step} failed`, error instanceof Error ? error.message : 'unknown');
}

async function getFallbackItem(key: string) {
  try {
    return await AsyncStorage.getItem(`${FALLBACK_PREFIX}${key}`);
  } catch (error) {
    reportStorageProblem('fallback read', error);
    return null;
  }
}

async function setFallbackItem(key: string, value: string) {
  try {
    await AsyncStorage.setItem(`${FALLBACK_PREFIX}${key}`, value);
  } catch (error) {
    reportStorageProblem('fallback write', error);
  }
}

async function removeFallbackItem(key: string) {
  try {
    await AsyncStorage.removeItem(`${FALLBACK_PREFIX}${key}`);
  } catch (error) {
    reportStorageProblem('fallback remove', error);
  }
}

// ✅ Enhanced storage with guard for large payloads
const storage = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      const secureValue = await SecureStore.getItemAsync(key);
      if (secureValue !== null) {
        return key === AUTH_STORAGE_KEY && belongsToDeletedAccount(secureValue) ? null : secureValue;
      }
    } catch (error) {
      reportStorageProblem('secure read', error);
    }
    const fallback = await getFallbackItem(key);
    return key === AUTH_STORAGE_KEY && fallback && belongsToDeletedAccount(fallback) ? null : fallback;
  },
  setItem: (key: string, value: string): Promise<void> => serializeStorageMutation(async () => {
    if (key === AUTH_STORAGE_KEY) assertAuthIdentityMayPersist(JSON.parse(value)?.user?.id);
    // A late refresh must not re-persist an identity the server has deleted.
    if (key === AUTH_STORAGE_KEY && belongsToDeletedAccount(value)) return;
    if (value && value.length > SECURESTORE_LIMIT) {
      await setFallbackItem(key, value);
      try {
        await SecureStore.deleteItemAsync(key);
      } catch (error) {
        reportStorageProblem('secure remove', error);
      }
      return;
    }
    try {
      await SecureStore.setItemAsync(key, value);
      await removeFallbackItem(key);
    } catch (error) {
      reportStorageProblem('secure write', error);
      await setFallbackItem(key, value);
    }
  }),
  removeItem: (key: string): Promise<void> => serializeStorageMutation(async () => {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch (error) {
      reportStorageProblem('secure remove', error);
    }
    await removeFallbackItem(key);
  }),
};

// ✅ Create the Supabase client with enhanced session persistence
// Use empty strings if env vars are missing - App.tsx will show error screen
export const supabase = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'placeholder-key',
  {
  global: { fetch: refreshSafeFetch },
  auth: {
    storageKey: AUTH_STORAGE_KEY,
    // mobile-friendly PKCE flow prevents redirect issues
    flowType: 'pkce',
    detectSessionInUrl: false,
    persistSession: true,
    autoRefreshToken: true,
      // Enhanced storage for better session persistence
      storage,
  },
  }
);

/**
 * The saved sign-in, read from this device only. It never refreshes the token and never touches
 * the network, so it answers when offline and after the access token has expired.
 * A deleted account reads as signed out (the storage layer checks).
 */
export async function readPersistedSession(): Promise<Session | null> {
  const raw = await storage.getItem(AUTH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as Partial<Session> | null;
    return session?.user?.id && session.refresh_token ? (session as Session) : null;
  } catch (error) {
    if (__DEV__) console.warn('[auth] unreadable persisted session', error);
    return null;
  }
}

/** Only call AFTER the server confirms auth-user deletion. Never for ordinary logout.
 * Invalidate the deleted identity before touching fallible disk I/O. The public SDK
 * then sees no session and emits SIGNED_OUT without depending on a logout network call.
 * Keep the tombstone for this process so late refresh/initial-load results cannot revive it.
 */
export async function clearDeletedAccountSession(userId: string): Promise<string[]> {
  if (getPrivacyOperationOwner() !== userId) throw new Error('Account cleanup requires its privacy lease.');
  await flushAuthStorageMutations();
  // Server success is identity-scoped even if an external writer installed B.
  deletedAccountIds.add(userId);
  const persisted = await storage.getItem(AUTH_STORAGE_KEY);
  if (persisted && JSON.parse(persisted)?.user?.id !== userId) {
    throw new PrivacyIdentityChangedError();
  }
  const failures: string[] = [];
  await serializeStorageMutation(async () => {
    for (const key of [AUTH_STORAGE_KEY, `${AUTH_STORAGE_KEY}-code-verifier`, `${AUTH_STORAGE_KEY}-user`]) {
      for (const remove of [
        () => SecureStore.deleteItemAsync(key),
        () => AsyncStorage.removeItem(`${FALLBACK_PREFIX}${key}`),
      ]) {
        try {
          await remove();
        } catch (error) {
          failures.push('Saved sign-in details');
          console.warn('[auth] deleted-account credential cleanup failed');
        }
      }
    }
  });
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
  return [...new Set(failures)];
}
