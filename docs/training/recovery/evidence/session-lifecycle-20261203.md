# N-0075 — Session lifecycle and guided start preflight (Package A), 2026-12-03

Branch `fix/training-confident-ux`. Model: Claude Opus 5.5 (strongest model available to this session; this node touches guided notifications and the guided FGS, which CLAUDE.md reserves for the strongest model).

## Context only — data repair already done (not part of this change)

On 2026-12-03, before this node, operator account `7ae5c7ce` was repaired directly (not by this code): 7 sessions (12, 16 [the `o7yl0ae` duplicate], 18, 24, 25, 30 Nov, 1 Dec) had `ended_at` set to their last logged set, `summary.durationMinutes` recomputed, wrong calorie fields removed, `energyRereadPending=true`, and the previous values kept under `summary.repair`. Zero sessions are open. This node made **no** database writes, migrations or Supabase settings changes.

## Evidence that motivated the change (from the operator account, read before this node)

- 6 of 11 strength sessions (9 Nov – 2 Dec) stayed open until the next session started; every one had unlogged planned sets.
- With work remaining the footer primary button was **Minimize**; **Finish** was secondary and confirm-gated.
- 16 Nov: two sessions created 4.5 s apart from one Start.
- 25 Nov Pull and the 16 Nov duplicate recorded `decision_trace.notificationMode = 'normal'`: `ensureGuidedNotificationPermission` returned `'normal'` silently when the `TRAINING_SET` / `TRAINING_REST` categories were missing.

## A0 — Source-of-truth audit: who decides a session is open or closed

| # | Decider | Where | Reads / writes | Opens or closes? | Race / gap found |
|---|---|---|---|---|---|
| 1 | DB `training_sessions.ended_at` | `api.updateTrainingSession` | write `ended_at`, `summary` | **Authority**: null = open | — |
| 2 | `closeTrainingSession` (phase 1) | `lib/training/closeTrainingSession.ts` | marks pending-close, writes `ended_at` online or enqueues `finalizeSession`, clears intents, stops FGS, then background HC enrichment | Closes (the one close path; `finalizeTrainingSession*` re-export it) | **Fixed (A2):** `ended_at` was always "now". "End & save" from the *Session in progress* alert the next day therefore stamped the whole gap as workout time (duration, HC window, calories). Now takes optional `endedAt`. |
| 3 | Pending-close map | AsyncStorage `@reclaim/training/pending_close_v1` (`markSessionPendingClose` / `hasPendingClose`) | local marker before network | Hides a closing session from auto-resume | Cleared only on online success or queue replay. Correct; auto-close adds its ids to the same set. |
| 4 | Offline queue `finalizeSession` | `offlineQueue` → `offlineSync.processOperation` | replays `endedAt` + `summary` later | Closes when online | Replays the original `endedAt` (now the override, if any). No race found. |
| 5 | `TrainingScreen.inProgressSession` | `sessionsQ` (recent 30, newest first) minus pending-close | derived | Treats first unended row as open | `find` returns the **newest** open row only; an older open row (16 Nov duplicate) stayed hidden and open. **Fixed (A2):** auto-close scans every open row in the list. Rows older than the list window remain the stale dialog's job. |
| 6 | Auto-resume effect | `TrainingScreen` | `setActiveSessionId(inProgressSession.id)` | Re-opens UI | Gated on `pendingCloseReady`; **A2** runs inside that scan so auto-close always precedes resume. |
| 7 | `dismissedResumeSessionIdRef` | `TrainingScreen` (memory) | Minimize / onCancel | Suppresses resume this mount only | Cold start forgets it → a minimized session auto-resumes next launch. Kept (by design); the new day boundary close removes yesterday's case. |
| 8 | `activeSessionId` / `activeSessionQ` | `TrainingScreen` | 3 s refetch | Shows session view | `missing` view state dismisses. No change. |
| 9 | Start handler | `handleConfirmSession` → `startSessionMutation` | creates row with `started_at` | Opens | **Fixed (A3):** awaits (precheck, settings) ran before `mutate`, Start stayed enabled, `isPending` unchecked → double tap = two sessions (16 Nov). |
| 10 | Stale-session dialog | `TrainingSessionView` (`isSessionStaleForResume`, 5 h, re-checked on foreground) | UI only | Offers Resume / Minimize / Save & close (close = now) | Only fires when the user opens the session; never closes on its own. Unchanged; A2 now closes before the dialog can be needed for previous days. |
| 11 | Stale intent `training_stale:{id}` | `scheduleTrainingStaleSessionCheck` | notification only | Never closes | Re-armed on close failure (safety net). No change. |
| 12 | Guided FGS | `guidedSessionFgs` | started by `scheduleGuidedTrainingSessionStart`, stopped by `clearTrainingIntentsForSession` / close | Keeps JS alive | `clearStaleTrainingIntentsIfNoActiveSession` keeps the FGS while **any** session is unended → an abandoned guided session kept the service running for days. A2 close stops it. FGS also *requested* ACTIVITY_RECOGNITION itself (could pop mid-countdown) — **fixed (A5)**: check only. |
| 13 | Notification / Wear finalize | `guidedTrainingNotificationActions` (Done with no pending work, last-set Done, NEXT_SET with no pending work) | `finalizeTrainingSessionAndCleanup` | Closes at the moment work completes (now is correct) | No race found; they mark pending-close before network. |
| 14 | `isSessionWorkComplete` footer switch | `TrainingSessionView` | UI | Chooses Save & close vs incomplete footer | **Fixed (A1):** incomplete footer's primary was Minimize. |

## A1 — Finish vs Minimize

With planned sets still unlogged the footer is: **Finish workout** (primary, contained) → confirm *"N planned sets are not logged. Finishing saves the sets you logged and closes the workout; the rest stay unlogged."* → existing `handleComplete` → `closeTrainingSession`. **Minimize — keep session open** is a secondary text action. **Cancel & delete session** sits below a divider, right-aligned, `spacing.lg` away from Finish, behind its unchanged confirm. Work-complete and ended footers are unchanged. Count = `listPendingWorkTargets` (skipped exercises excluded), the same derivation guided prompts use.

## A2 — Abandoned-session auto-close

`lib/training/abandonedSessionAutoClose.ts`. When the Training tab's pending-close scan runs, every open row that is not pending-close and not on screen is a candidate if `started_at` is before the start of the current local day (`api.startOfDay`). Its items are loaded; last activity = latest performed-set `completedAt`, else `started_at`. It is closed through `closeTrainingSession({ endedAt: lastActivity, items, startedAt, existingSummary })` only if last activity is **before today's local start AND at least the stale threshold old** (`getStaleSessionThresholdMs`, 5 h; no new number). Zero-set sessions close at `started_at`. A failed close is logged and not retried this mount; the stale dialog still covers it. Snackbar: *"Closed Tuesday's Push session — 11 sets saved"*. Nothing is deleted. The scan completes before `pendingCloseReady`, so auto-resume never opens a session that is about to be closed.

`closeTrainingSession` accepts `endedAt` (default now). An override in the future or before `started_at` is ignored with a warning. The override feeds `ended_at`, `summary.durationMinutes` and the Health Connect exercise-session / energy window.

## A3 — Double-start guard

`lib/training/startSingleFlight.ts`. `handleConfirmSession` takes a synchronous ref latch on its first line, before any await; `startInFlight` state disables Start (and Start in Normal) from the first tap. Released by `startSessionMutation.onSettled`, or in `finally` when the handler returns without handing off (blocked preflight, in-progress alert, invalid programme). "Try again" after an error re-takes the latch.

## A4 — Guided preflight

`lib/training/guidedPreflight.ts` (+ pure `guidedPreflightModel.ts`). Returns `{ checks: [{ id, status, message, fix? }], checkedAt }`.

| Check | Status when failing | Fix |
|---|---|---|
| notification_permission | block | Allow (request) or Open settings when Android will not ask again |
| training_channel (`training`) importance NONE | block | Open settings (missing channel is recreated first) |
| wear_channel (`training-session`) importance NONE | block | Open settings |
| training_categories missing | **never block**: re-registered from the one shared definition (`trainingNotificationCategories.ts`, keeps `SKIP_SET`); warn only if still missing | — |
| activity_recognition (API ≥ 29) | block | Allow (request) or Open settings after a permanent denial |
| exact_alarms denied | warn | Open settings; **Not now** = expiring snooze |
| battery_optimisation not ignored | warn | Opens `ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS` (no `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` permission added) |

- Session Preview (Guided selected) runs it and re-runs on AppState active (returning from settings) and after each Fix. Any block disables Start and shows **Start in Normal** (explicit). At Start it runs again; a block returns without starting.
- Every silent downgrade is gone: `ensureGuidedNotificationPermission` (including its `return 'normal'` on missing categories) is deleted.
- `decision_trace.guidedPreflight = { checkedAt, outcome: 'guided' | 'normal_chosen_by_user', checks: [{ id, status, snoozedUntil?, reregistered? }] }`.
- Guided session resume (session view mount) and AppState active re-run it; a block shows a banner with Fix and Dismiss; a block that was not there before is written to `decision_trace.guidedPreflight.latestRecheck` (best effort).
- Exact-alarm snooze: `EXACT_ALARM_SNOOZE_DAYS = 7` (policy block in `guidedPreflight.ts`; product choice, not science). The snooze also lapses as soon as the exact-alarm status differs from the status when it was set. The old permanent key is cleared on read.
- Native: `ExactAlarmModule` gains `isIgnoringBatteryOptimizations()` and `openBatteryOptimizationSettings()` in `plugins/withExactAlarmModule.js`. The local, untracked `android/` copy was rewritten with the plugin's own `writeExactAlarmSources` (EAS uploads `android/`; `.easignore` does not exclude it).
- Runs: the FGS no longer requests ACTIVITY_RECOGNITION, so `beginRunSession` (user-initiated, foreground) now asks through the same `requestActivityRecognition` helper before starting the service.

### Preflight statuses on a clean install (derived from source and manifest, not observed on a device)

Fresh Android 13/14 install, nothing granted yet, Guided selected: notification_permission **block** (Allow); training_channel / wear_channel ok (channels are created at launch without permission; if a device reports none before permission, block with Allow); training_categories ok (registered at launch); activity_recognition **block** (Allow); exact_alarms **warn** on Android 14+ (`SCHEDULE_EXACT_ALARM` is denied by default for new installs; allowed by default on 12–13); battery_optimisation **warn** (apps are optimised by default). So a clean install needs two taps (notifications, physical activity) before Guided can start; the two warnings do not block. Device confirmation is queued in HUMAN_CHECKS.

## A5 — First prompt after prep

`promoteGuidedStartPromptToNow(sessionId)` in `trainingNotificationScheduler.ts`. When `GuidedPrepScreen` completes in-app (or the start mutation settles after the countdown already completed), the pending timed first-set intent (`training_at:{id}`, type `TRAINING_SET`, not yet due, not fired) is cleared and the same payload is written to the session's now slot (`training_now:{id}`), with one `reconcileNotifications()`. The rest-end JS timer armed for it is cancelled. An already-due or fired timed prompt is left alone; an existing now prompt wins (timed slot dropped). Result: one prompt, immediately, no duplicate. Deviation from the brief's wording "same intent key": the codebase keeps timed and now prompts in two per-session slots with separate OS ids (so a rest-end alarm cannot cancel a live rest tile); the swap moves the prompt between the session's two slots in one reconcile, which is the no-duplicate guarantee the brief asks for.

## Tests

`closeTrainingSession.test.ts` (endedAt override, duration, HC window, invalid overrides), `abandonedSessionAutoClose.test.ts` (previous day / today / within threshold / zero-set / pending-close / on-screen / failure / copy), `startSingleFlight.test.ts` (double tap → one create; source-shape: latch before first await, Start disabled, release on settle), `guidedPreflight.test.ts` (each check ok/warn/block, channel recreate, categories re-registered with `SKIP_SET`, no block from categories, snooze expiry and status change, non-Android, trace, new-block detection), `SessionPreviewModal.test.tsx` (checklist, Fix, Start disabled, Start in Normal, snoozed line), `promoteGuidedStartPrompt.test.ts` (timed → now, one reconcile, no duplicate, due/fired untouched, existing now wins), `sessionFinishCopy.test.ts` (count, copy, footer order).

## Gates

- Focused vitest on every touched area first (closeTrainingSession, abandonedSessionAutoClose, guidedPreflight, exactAlarmGate, promoteGuidedStartPrompt, startSingleFlight, sessionFinishCopy, SessionPreviewModal, notifications, hooks, scheduleGuidedTrainingSessionStart, run/FGS-related suites): all pass.
- `npm run typecheck`: 0 errors.
- Full suite, canonical sequential shards (`npx vitest run --shard k/4 --reporter=verbose`): shard 1 379/55 files, shard 2 442/55, shard 3 572/55, shard 4 356 + 1 skipped/55 → **1,749 passed, 1 skipped (env-gated probe), 0 failed, 220 files**. No shard hung; no re-runs.
- `npm run audit:training-dual-paths` (Git bash): **31 passed, 0 failed**. `rg` is not on PATH on this host; Cursor's bundled ripgrep (`C:/Program Files/cursor/resources/app/node_modules/@vscode/ripgrep/bin`) was prepended to PATH.
- Logs: `.eif/audit/N-0075/gates/`.
