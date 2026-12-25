/**
 * Open training sessions kept on this phone, so a workout can be opened, continued and shown as in
 * progress after a restart without a connection.
 *
 * This is a copy, not a second authority: logged sets still go through applySetCompletion and its
 * offline queue, and queued work is laid over whichever copy is read (N-0087).
 */
import type { QueryClient } from '@tanstack/react-query';
import type { TrainingSessionItemRow, TrainingSessionRow } from '@/lib/api';
import { getSessionUser } from '@/lib/authUser';
import { loadReadCache, saveReadCache } from '@/lib/localData/readCacheRepository';
import { logger } from '@/lib/logger';

export type LocalSession = {
  session: TrainingSessionRow;
  items: TrainingSessionItemRow[];
  /** Started on this phone and not confirmed by the server yet. */
  startWaiting?: boolean;
};
type Stored = Record<string, LocalSession>;

const CACHE_KEY = 'training_local_sessions';
const KEEP_MS = 14 * 86_400_000;

let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work);
  turn = next.catch((e) => {
    logger.debug('[LOCAL_SESSION] step failed', e);
  });
  return next;
}

async function read(): Promise<{ userId: string | null; stored: Stored }> {
  const userId = (await getSessionUser())?.id ?? null;
  const stored = userId ? await loadReadCache<Stored>(userId, CACHE_KEY) : null;
  return { userId, stored: stored && typeof stored === 'object' ? stored : {} };
}

function change(edit: (stored: Stored) => Stored): Promise<void> {
  return inTurn(async () => {
    const { userId, stored } = await read();
    if (!userId) return;
    const next = edit(stored);
    if (next !== stored) await saveReadCache(userId, CACHE_KEY, next);
  });
}

const isOld = (entry: LocalSession, nowMs: number) => !entry.startWaiting && nowMs - Date.parse(entry.session.started_at ?? entry.session.created_at) > KEEP_MS;

/** Keep the newest copy. An ended session the server knows about needs no copy. */
export function keepLocalSession(data: LocalSession, nowMs = Date.now()): Promise<void> {
  return change((stored) => {
    const id = data.session.id;
    const startWaiting = data.startWaiting ?? stored[id]?.startWaiting;
    const next = Object.fromEntries(Object.entries(stored).filter(([, entry]) => !isOld(entry, nowMs)));
    if (data.session.ended_at && !startWaiting) delete next[id];
    else next[id] = { session: data.session, items: data.items, ...(startWaiting ? { startWaiting: true } : {}) };
    return next;
  });
}

export async function loadLocalSession(id: string): Promise<LocalSession | null> {
  return inTurn(async () => (await read()).stored[id] ?? null);
}

export async function listLocalSessions(): Promise<LocalSession[]> {
  return inTurn(async () => Object.values((await read()).stored));
}

/** The server has the session row and its exercises. */
export function markLocalSessionStarted(id: string): Promise<void> {
  return change((stored) => {
    if (!stored[id]?.startWaiting) return stored;
    const { startWaiting: _waiting, ...entry } = stored[id];
    return { ...stored, [id]: entry };
  });
}

/** Finished on this phone; the copy stays until the server has the close. */
export function markLocalSessionEnded(id: string, endedAt: string | null): Promise<void> {
  return change((stored) => (stored[id] ? { ...stored, [id]: { ...stored[id], session: { ...stored[id].session, ended_at: endedAt } } } : stored));
}

export function forgetLocalSession(id: string): Promise<void> {
  return change((stored) => {
    if (!stored[id]) return stored;
    const { [id]: _gone, ...rest } = stored;
    return rest;
  });
}

/**
 * Session list as the user left it. A fresh server list only misses sessions whose start is still
 * waiting. A saved list, used because the server could not be reached, can also be out of date.
 */
export function withLocalSessions(rows: TrainingSessionRow[], local: LocalSession[], fromServer: boolean): TrainingSessionRow[] {
  const known = new Set(rows.map((row) => row.id));
  const missing = local.filter((entry) => !known.has(entry.session.id) && (entry.startWaiting || !fromServer)).map((entry) => entry.session);
  const updated = fromServer ? rows : rows.map((row) => {
    const copy = local.find((entry) => entry.session.id === row.id);
    return copy && !row.ended_at && copy.session.ended_at ? { ...row, ended_at: copy.session.ended_at } : row;
  });
  if (!missing.length) return updated;
  return [...missing, ...updated].sort((a, b) => String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')));
}

const watched = new WeakSet<QueryClient>();

/** Every change of an open session on screen, from the phone or the watch, is stored as it happens. */
export function keepOpenSessionsOnPhone(qc: QueryClient): void {
  if (watched.has(qc)) return;
  watched.add(qc);
  const pending = new Map<string, LocalSession>();
  let writing = false;
  const write = async () => {
    if (writing) return;
    writing = true;
    try {
      while (pending.size) {
        const [id, data] = pending.entries().next().value as [string, LocalSession];
        pending.delete(id);
        await keepLocalSession(data);
      }
    } catch (e) {
      logger.warn('[LOCAL_SESSION] copy not saved', e);
    } finally {
      writing = false;
    }
  };
  qc.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const [scope, id] = event.query.queryKey as [unknown, unknown];
    const data = event.query.state.data as LocalSession | null | undefined;
    if (scope !== 'training:session' || typeof id !== 'string' || !data?.session?.id || !Array.isArray(data.items)) return;
    pending.set(id, { session: data.session, items: data.items });
    void write();
  });
}
