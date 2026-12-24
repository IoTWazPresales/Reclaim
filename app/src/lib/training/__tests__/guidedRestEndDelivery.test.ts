/**
 * Rest-end delivery: present from local state first, check the server afterwards. Only the
 * still-current timed intent may gain deliverNow, and a newer now-slot is not dismissed.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  session: vi.fn(),
  reconcile: vi.fn(),
  dismiss: vi.fn(),
  clearPrompts: vi.fn(),
  pending: vi.fn(),
  logRestAlert: vi.fn(),
  closed: new Set<string>(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: mocks.get, setItem: mocks.set, removeItem: mocks.remove },
}));
vi.mock('@/lib/api', () => ({ getTrainingSession: mocks.session }));
vi.mock('@/lib/notifications/NotificationScheduler', () => ({
  reconcileNotifications: mocks.reconcile,
}));
vi.mock('@/lib/notifications/trainingNotificationScheduler', () => ({
  dismissTrainingNowPresented: mocks.dismiss,
  clearTrainingPromptIntentsForSession: mocks.clearPrompts,
}));
vi.mock('@/lib/training/closeTrainingSession', () => ({ hasPendingClose: mocks.pending }));
vi.mock('@/lib/training/sessionCloseSignal', () => ({ closedSinceLaunch: (id: string) => mocks.closed.has(id) }));
vi.mock('@/lib/training/restAlertLog', () => ({
  REST_COMPLETE_TITLE: 'Rest complete',
  logRestAlert: mocks.logRestAlert,
}));

import { clearIntent, getIntent, setIntent } from '@/lib/notifications/NotificationIntentStore';
import { deliverGuidedRestEnd } from '@/lib/training/guidedRestEndTimer';

const FIRE = Date.parse('2026-09-29T12:00:00.000Z');
const TIMED = 'training_at:s1';
const NOW = 'training_now:s1';

function timed(title: string) {
  return {
    type: 'TRAINING_SET',
    sessionId: 's1',
    title,
    body: 'Next set',
    issuedAt: '2026-09-29T11:59:00.000Z',
    scheduledAt: new Date(FIRE).toISOString(),
  };
}

beforeEach(() => {
  mocks.disk.clear();
  vi.resetAllMocks();
  mocks.get.mockImplementation(async (key: string) => mocks.disk.get(key) ?? null);
  mocks.set.mockImplementation(async (key: string, value: string) => { mocks.disk.set(key, value); });
  mocks.remove.mockImplementation(async (key: string) => { mocks.disk.delete(key); });
  mocks.reconcile.mockResolvedValue(undefined);
  mocks.dismiss.mockResolvedValue(undefined);
  mocks.clearPrompts.mockResolvedValue(undefined);
  mocks.pending.mockResolvedValue(false);
  mocks.closed.clear();
});

// The delivery log and the server check run after the alert.
afterEach(() => new Promise((resolve) => setTimeout(resolve, 5)));

it('presents before any server read and never waits for one', async () => {
  await setIntent(TIMED, timed('Rest complete'));
  mocks.session.mockImplementation(() => new Promise(() => undefined));
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(true);
  expect((await getIntent(TIMED))?.data.deliverNow).toBe(true);
  expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(mocks.session).toHaveBeenCalled());
  expect(mocks.reconcile.mock.invocationCallOrder[0]).toBeLessThan(mocks.session.mock.invocationCallOrder[0]);
});

it('does not present for a session closed on this phone', async () => {
  await setIntent(TIMED, timed('Rest complete'));
  mocks.closed.add('s1');
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(false);
  mocks.closed.clear();
  mocks.pending.mockResolvedValue(true);
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(false);
  expect((await getIntent(TIMED))?.data.deliverNow).toBeUndefined();
  expect(mocks.reconcile).not.toHaveBeenCalled();
  expect(mocks.session).not.toHaveBeenCalled();
});

it('dismisses the alert when the server says the session ended', async () => {
  await setIntent(TIMED, timed('Rest complete'));
  mocks.session.mockResolvedValue({ session: { ended_at: '2026-09-29T11:59:30.000Z' } });
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(true);
  await vi.waitFor(() => expect(mocks.clearPrompts).toHaveBeenCalledWith('s1'));
});

it('keeps the alert when the server cannot be reached', async () => {
  await setIntent(TIMED, timed('Rest complete'));
  mocks.session.mockRejectedValue(new Error('offline'));
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(true);
  await vi.waitFor(() => expect(mocks.session).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(mocks.clearPrompts).not.toHaveBeenCalled();
});

it('does not write back an intent replaced or cleared during the local check', async () => {
  await setIntent(TIMED, timed('Rest complete'));
  mocks.pending.mockImplementationOnce(async () => {
    await setIntent(TIMED, { ...timed('Newer set'), issuedAt: '2026-09-29T12:00:01.000Z' });
    return false;
  });
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(false);
  expect((await getIntent(TIMED))?.data.title).toBe('Newer set');
  mocks.pending.mockImplementationOnce(async () => {
    await clearIntent(TIMED);
    return false;
  });
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(false);
  expect(await getIntent(TIMED)).toBeNull();
  expect(mocks.reconcile).not.toHaveBeenCalled();
});

it('dismisses only the now prompt it replaces', async () => {
  const rest = {
    type: 'TRAINING_REST', sessionId: 's1', title: 'Rest', body: 'Recover',
    issuedAt: '2026-09-29T11:58:00.000Z',
  };
  mocks.session.mockResolvedValue({ session: { ended_at: null } });
  await setIntent(TIMED, timed('Rest complete'));
  await setIntent(NOW, rest);
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(true);
  expect(mocks.dismiss).toHaveBeenCalledWith('s1');

  mocks.dismiss.mockClear();
  await setIntent(TIMED, timed('Rest complete'));
  await setIntent(NOW, rest);
  mocks.reconcile.mockImplementationOnce(async () => {
    await setIntent(NOW, { ...rest, title: 'Next rest', issuedAt: '2026-09-29T12:00:02.000Z' });
  });
  await expect(deliverGuidedRestEnd('s1', FIRE)).resolves.toBe(true);
  expect((await getIntent(NOW))?.data.title).toBe('Next rest');
  expect(mocks.dismiss).not.toHaveBeenCalled();
});

it('logs one row for a delivered rest end and none for the prep countdown', async () => {
  mocks.session.mockResolvedValue({ session: { ended_at: null } });
  await setIntent(TIMED, timed('Rest complete'));
  await deliverGuidedRestEnd('s1', FIRE);
  await vi.waitFor(() => expect(mocks.logRestAlert).toHaveBeenCalledTimes(1));
  expect(mocks.logRestAlert).toHaveBeenCalledWith(expect.objectContaining({
    sessionId: 's1', scheduledAt: new Date(FIRE).toISOString(), source: 'fgs_timer',
  }));
  await setIntent(TIMED, timed('Session started'));
  await deliverGuidedRestEnd('s1', FIRE);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(mocks.logRestAlert).toHaveBeenCalledTimes(1);
});
