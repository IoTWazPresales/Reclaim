/**
 * Training offline queue operation shapes + JSON validation.
 * Kept free of Expo/SQLite imports so Vitest can cover validation without loading `expo-sqlite`.
 */

type RetryMeta = {
  retryCount?: number;
  lastAttemptAt?: string;
};

export type OfflineOperation = RetryMeta & (
  /** A session started on this phone, with its exercises. Everything else about it waits for this one. */
  | {
      type: 'startSession';
      id: string;
      payload: { session: any; items: any[] };
      timestamp: string;
    }
  | {
      type: 'createSession';
      id: string;
      payload: {
        mode: 'timed' | 'manual';
        goals: Record<string, number>;
        startedAt: string;
      };
      timestamp: string;
    }
  | {
      type: 'upsertItem';
      sessionId: string;
      itemId: string;
      exerciseId?: string;
      payload: {
        skipped?: boolean;
        performed?: any;
        /** The log row an edited set belongs to. */
        setLogId?: string;
      };
      timestamp: string;
    }
  | {
      type: 'insertSetLog';
      sessionId?: string;
      sessionItemId: string;
      exerciseId?: string;
      id: string;
      payload: {
        setIndex: number;
        weight: number;
        reps: number;
        rpe?: number;
        /** When the set was done. Older queued rows only have `timestamp`. */
        completedAt?: string;
      };
      timestamp: string;
    }
  | {
      type: 'finalizeSession';
      sessionId: string;
      payload: {
        endedAt: string;
        summary: any;
      };
      timestamp: string;
    }
);

export function isValidOfflineQueuePayload(arr: unknown): arr is OfflineOperation[] {
  if (!Array.isArray(arr)) return false;
  for (const op of arr) {
    if (!op || typeof op !== 'object') return false;
    const o = op as Record<string, unknown>;
    if (typeof o.timestamp !== 'string') return false;
    if (o.retryCount !== undefined && typeof o.retryCount !== 'number') return false;
    if (o.lastAttemptAt !== undefined && typeof o.lastAttemptAt !== 'string') return false;
    const t = o.type;
    if (t === 'startSession') {
      const p = o.payload as Record<string, unknown> | null | undefined;
      if (typeof o.id !== 'string' || !p || typeof p !== 'object' || !p.session || typeof p.session !== 'object' || !Array.isArray(p.items)) return false;
      continue;
    }
    if (t === 'createSession') {
      if (typeof o.id !== 'string') return false;
      const p = o.payload;
      if (!p || typeof p !== 'object') return false;
      const pl = p as Record<string, unknown>;
      if (pl.mode !== 'timed' && pl.mode !== 'manual') return false;
      if (!pl.goals || typeof pl.goals !== 'object') return false;
      if (typeof pl.startedAt !== 'string') return false;
      continue;
    }
    if (t === 'upsertItem') {
      if (typeof o.sessionId !== 'string' || typeof o.itemId !== 'string') return false;
      const p = o.payload;
      if (!p || typeof p !== 'object') return false;
      continue;
    }
    if (t === 'insertSetLog') {
      if (o.exerciseId !== undefined && typeof o.exerciseId !== 'string') return false;
      if (typeof o.sessionItemId !== 'string' || typeof o.id !== 'string') return false;
      const p = o.payload;
      if (!p || typeof p !== 'object') return false;
      const pl = p as Record<string, unknown>;
      if (typeof pl.setIndex !== 'number') return false;
      if (typeof pl.weight !== 'number') return false;
      if (typeof pl.reps !== 'number') return false;
      continue;
    }
    if (t === 'finalizeSession') {
      if (typeof o.sessionId !== 'string') return false;
      const p = o.payload;
      if (!p || typeof p !== 'object') return false;
      const pl = p as Record<string, unknown>;
      if (typeof pl.endedAt !== 'string') return false;
      continue;
    }
    return false;
  }
  return true;
}
