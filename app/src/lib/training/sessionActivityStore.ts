/**
 * Local record of the last activity in each open training session (N-0077).
 *
 * Written when a session starts, when a set is logged or skipped, and when an idle close is
 * undone. It lets the guided foreground-service tick and an offline close know when the last set
 * was logged without a network read. It is a hint, never training truth: performed sets stay the
 * authority and an idle close re-reads them whenever the server can be reached.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '@/lib/logger';

export const SESSION_ACTIVITY_KEY = '@reclaim/training/session_activity_v1';

export type SessionActivity = {
  startedAt: string;
  /** Latest logged set (reps > 0). */
  lastSetAt: string | null;
  /** Latest set or skip; moves the idle clock but never the close time. */
  lastActionAt: string | null;
  setCount: number;
  label?: string | null;
  run?: boolean;
  /** The user undid an idle close; the idle clock restarts here. */
  reopenedAt?: string | null;
};

type ActivityMap = Record<string, SessionActivity>;

let chain: Promise<unknown> = Promise.resolve();

async function readMap(): Promise<ActivityMap> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_ACTIVITY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ActivityMap) : {};
  } catch (e) {
    logger.warn('[SESSION_ACTIVITY] read failed', e);
    return {};
  }
}

/** Read-modify-write, serialized so two sets logged together cannot drop each other. */
function mutate(update: (map: ActivityMap) => ActivityMap): Promise<void> {
  const next = chain.then(async () => {
    const map = update(await readMap());
    await AsyncStorage.setItem(SESSION_ACTIVITY_KEY, JSON.stringify(map));
  });
  chain = next.catch((e) => {
    logger.warn('[SESSION_ACTIVITY] write failed', e);
  });
  return next;
}

function latestIso(a: string | null | undefined, b: string | null | undefined): string | null {
  const am = a ? Date.parse(a) : Number.NaN;
  const bm = b ? Date.parse(b) : Number.NaN;
  if (!Number.isFinite(am)) return Number.isFinite(bm) ? b! : null;
  if (!Number.isFinite(bm)) return a!;
  return bm > am ? b! : a!;
}

export async function readSessionActivity(sessionId: string): Promise<SessionActivity | null> {
  return (await readMap())[sessionId] ?? null;
}

export async function readAllSessionActivity(): Promise<ActivityMap> {
  return readMap();
}

/** Session started here, or loaded from the server with these facts. Never moves the clock back. */
export async function syncSessionActivity(
  sessionId: string,
  facts: {
    startedAt: string;
    lastSetAt?: string | null;
    lastActionAt?: string | null;
    setCount?: number;
    label?: string | null;
    run?: boolean;
  },
): Promise<void> {
  await mutate((map) => {
    const prev = map[sessionId];
    return {
      ...map,
      [sessionId]: {
        startedAt: facts.startedAt,
        lastSetAt: latestIso(prev?.lastSetAt, facts.lastSetAt),
        lastActionAt: latestIso(prev?.lastActionAt, facts.lastActionAt ?? facts.lastSetAt),
        setCount: Math.max(prev?.setCount ?? 0, facts.setCount ?? 0),
        label: facts.label ?? prev?.label ?? null,
        run: facts.run ?? prev?.run ?? false,
        reopenedAt: prev?.reopenedAt ?? null,
      },
    };
  });
}

export async function noteSetActivity(
  sessionId: string,
  set: { completedAt: string; reps: number },
): Promise<void> {
  await mutate((map) => {
    const prev = map[sessionId];
    const logged = set.reps > 0;
    return {
      ...map,
      [sessionId]: {
        ...prev,
        startedAt: prev?.startedAt ?? set.completedAt,
        lastSetAt: logged ? latestIso(prev?.lastSetAt, set.completedAt) : (prev?.lastSetAt ?? null),
        lastActionAt: latestIso(prev?.lastActionAt, set.completedAt),
        setCount: (prev?.setCount ?? 0) + (logged ? 1 : 0),
      },
    };
  });
}

export async function noteSessionReopened(
  sessionId: string,
  facts: { startedAt: string; lastSetAt: string | null; setCount: number; label: string | null },
  reopenedAt: string,
): Promise<void> {
  await mutate((map) => ({
    ...map,
    [sessionId]: { ...facts, lastActionAt: facts.lastSetAt, run: false, reopenedAt },
  }));
}

export async function clearSessionActivity(sessionId: string): Promise<void> {
  await mutate((map) => {
    if (!(sessionId in map)) return map;
    const { [sessionId]: _gone, ...rest } = map;
    return rest;
  });
}
