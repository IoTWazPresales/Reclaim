/** The user's answers to missed-session suggestions, kept on this phone for the active programme. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '@/lib/logger';

const KEY = 'training:missedSessions:v1';

export type SpreadChoice = {
  missedDayId: string;
  label: string;
  weekIndex: number;
  dayIndex: number;
  lifts: Array<{ exerciseId: string; sets: number; dayId: string }>;
};
export type MissedSessionChoices = { programId: string; left: string[]; spread: SpreadChoice[] };

export const emptyChoices = (programId: string): MissedSessionChoices => ({ programId, left: [], spread: [] });

export async function readMissedSessionChoices(programId: string): Promise<MissedSessionChoices> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as MissedSessionChoices) : null;
    if (saved?.programId === programId && Array.isArray(saved.left) && Array.isArray(saved.spread)) return saved;
  } catch (e) {
    logger.debug('[MISSED_SESSION] choices unreadable; asking again', e);
  }
  return emptyChoices(programId);
}

export async function saveMissedSessionChoices(choices: MissedSessionChoices): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(choices));
}

export const resolvedDayIds = (choices: MissedSessionChoices): string[] => [...choices.left, ...choices.spread.map((entry) => entry.missedDayId)];
