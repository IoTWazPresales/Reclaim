# Training fixes package, 2026-12-24 (N-0077 to N-0083)

Baseline: `8c90320` (origin = local). Branch `fix/training-confident-ux`. The phone ran a build older than `8c90320`; nothing here had shipped before.

## N-0077 Workouts close properly

- `lib/training/idleSessionClose.ts` replaces `abandonedSessionAutoClose.ts` (next-day rule). A lifting session closes 90 min after its last logged set, or after its start when nothing was logged. `ended_at` is the last logged set, else the start, never now. Checked in the guided foreground-service loop (once a minute at most), on app start and foreground, and when Training opens. The on-screen session is included. Passes are serialized.
- Runs (`decision_trace.run`) log no sets, so they keep the earlier next-day rule and are never discarded.
- "Finish workout?" is a `setIntent` intent (`training_finish:{sessionId}`) 20 min after the last set; each set moves it. Finish closes at the last set; Still training asks again in 20 min. A tap on a prompt replaced by a later set does nothing.
- Still training does not extend the 90 min close. Reopen covers that case.
- Zero logged sets: `summary.discarded = true`. Excluded from History, summaries, the frozen week, performance history and Health Connect.
- Offline: the close is queued with the same `ended_at`, and the replay builds the real summary from the server rows.
- Reopen is offered on the Today tab until the local day ends. A close still in the queue is dropped locally; a close the server has needs the connection.
- Footer: from the last set of the second-to-last exercise, Finish is the filled button and states the unlogged sets.

Gates: full 1783 passed / 1 skipped (4 shards), types 0, dual-path 31/31, catalogue 357/0, wrapper 3. The history select with `discarded:summary->>discarded` was accepted by the live API (HTTP 200, anonymous, no rows). Not verified on a device.

## N-0078 Progression cannot be reset or blocked

- History loads with 3 retries (400, 1200, 3000 ms). A good full read is stored in the local read cache and used when all attempts fail. No fetch and no cache: no plan is made from the baseline. Training shows "Couldn't load your training history" with Retry, and "Use my last prescriptions" repeats each exercise's previous prescription.
- An exercise with any logged positive load in its own unit is never prescribed 0 kg or "confirm the load". A load recorded per side is not reused as a total, and a history whose latest and recent entries disagree is not read.
- In an open session whose last set is older than 5 h, an exercise with every planned set logged counts as finished at its last set. The session on screen never counts.
- Order on opening Training: idle close, then history, then plan. The plan carries a history token (which includes the number of closes since launch). Start refuses a plan whose token is older than the current one.
- Regression fixture from the 7-22 Dec rows, both with every session closed and with 21 and 22 Dec open: bench 107.5x5, row 70x6, OHP 75x6, lat pulldown 75x10, barbell curl 25x13, shrugs 16x15.

Gates: full 1800 passed / 1 skipped (4 shards), types 0, dual-path 31/31, catalogue 357/0, wrapper 3; frozen v1-v5 replays unchanged. Not verified on a device.

## N-0079 Watch and phone alerts

- Rest end: `deliverGuidedRestEnd` presents from the stored intent. The only guard is on the phone (`closedSinceLaunch`, `hasPendingClose`). The server is asked afterwards, and an ended session loses its prompts then. An unreachable server changes nothing.
- Notification and watch Done / Skip: claim, decide the set, `setIntent` for the next prompt and reconcile, save, mark processed. The session comes from the query cache when it changed in the last 15 min, else from the server, with queued sets laid over it (`guidedSessionRead.ts`). `wasActionProcessed` and `beginActionClaim` are unchanged.
- The decided set is written to `guidedActionJournal.ts` first. A retry after a failed save or a killed app writes that same set under the same id and does not restart the rest. Without this, the retry would have been rejected as stale and the set lost, because the prompt has already moved on.
- First launch of every build clears the exact-alarm "Not now" and checks notifications, exact alarms and battery optimisation. Training shows "Check your rest alerts" when one is missing, until fixed or "Not now". `buildInfo.ts` identifies the build.
- `guided_rest_alert` in app_logs, once per rest end, in release builds too, with the seven requested fields. Alerts Android showed while the app was not running are logged when the alert is tapped or the app opens while it is still in the tray. One that is swiped away before that is not logged.
- Alert form: training channel, importance HIGH, vibration, not ongoing; expo-notifications sets neither local-only nor only-alert-once. The previous rest alert is now dismissed before the next is scheduled, so each one is a new notification. Whether the watch buzzes is a phone check (section 9).

Gates: full 1814 passed / 1 skipped (4 shards), types 0. Not verified on a device.

## N-0080 Guided speed

- RPC `complete_training_set` (migration `20261224153802`) applied to the live project before any client code used it. Checked live in a block that was rolled back: new set stored and other sets kept; replay with the same id identical, one row; skip stores the set without a log row; changed exercise `TS409`; other user `TS404`; anonymous call refused.
- `applySetCompletion` / `applySetSkip` / offline replay make that one request. The decision logic (`guidedSetCompletionCanonical`) is unchanged.
- The set is written to the offline queue before the request and removed when the server has it. A final failure leaves it there under the same id. Queue changes run one at a time; before, a set queued during a sync was overwritten. The limit of 8 retries is gone, so a logged set is never given up.
- Done on the phone: session and log caches, idle clock, rest timer and next intent first; the save runs in a per-session serial queue. "Saved offline" note when work is waiting. The session adjustment still needs a saved set; when it changes the next target during the rest, the text of the scheduled prompt is updated, not its time.
- Edits: a set still queued is changed in place; an edit after Done goes after the set; a failed edit is queued.
- `getUser()` is left only in `dataPrivacy.ts` (account deletion, export). NetInfo replaces the 10 s probe. The 3 s `refetchInterval` is gone: the session is read again on foreground, and the notification handler patches the cache. The insert into the missing `notification_events` table is gone.
- Before this, a skipped set failed the log table's `reps > 0` check and stayed in the offline queue for good. The RPC stores it.

Requests per completed set, counted at `fetch` with the real Supabase client (`requestsPerSet.test.ts`; "before" is the same test on `8c90320`):

| Step | Before | After |
|---|---|---|
| Save the set | 11 | 2 (RPC, event) |
| Rest cursor | 2 | 1 |
| Session read to schedule the next prompt | 3 | 0 |
| Set log refetch | 3 | 0 |
| `notification_events` insert per reconcile (from the source) | 2 | 0 |
| **Total** | **21** | **3** |

Also before: 3 requests every 3 s while a session was open, and one probe every 10 s. After: none. An applied session adjustment adds 2 requests, before and after.

`watchDoneUpdatesPhone.test.ts` proves Done on the watch reaches the phone's session query without polling, before the save finishes, and that a server read already under way cannot take it away.

A set whose exercise was replaced before it reached the server (`TS409`) stays in the queue and is retried at the longest interval. It is not shown under the new exercise.

Gates: 1828 passed / 1 skipped (4 shards; 3 of them in a rerun of `guidedTrainingNotificationActions.stale.test.ts` after its mock got the new function), types 0, dual-path 31/31, catalogue passed, wrapper 3. Replay fixtures v1-v5 untouched. Not verified on a device.

## N-0081 App opens straight in

- `AuthProvider` mounts from `readPersistedSession()`: this phone only, no refresh. The token is refreshed afterwards. supabase-js reports an empty first session when that refresh gets no answer; the saved sign-in then stands.
- supabase-js also deletes the saved session on answers that say nothing about the token: rate limit, server error, a Wi-Fi login page. `authRefreshFetch.ts` turns those, and no answer within 15 s, into a network failure. Only a server answer that the refresh token or its session is invalid signs out. Explicit sign-out and the deleted-account guard are unchanged.
- With onboarding marked complete locally, the route needs no remote call. "Checking sign-in..." is gone.
- `offlineStartup.test.tsx` uses the real client: expired token with every request failing, and with a network that never answers, both reach the app route still signed in; 403 page, 429 and 500 keep the sign-in; `refresh_token_not_found` signs out.

## N-0082 Identifiable builds

- Version and runtimeVersion 1.0.6 in `app.config.ts`, `android/app/build.gradle` and `strings.xml`. versionCode stays 15: it is the value EAS holds remotely for this profile.
- `android/` is uploaded to EAS but is not in git. `nativeProjectVersion.test.ts` checks this machine's copy: version, version code, runtime version, and `ExactAlarmModule.kt` / `ExactAlarmPackage.kt` equal to what the plugin generates.
- `extra.gitSha` from `EAS_BUILD_GIT_COMMIT_HASH`; About shows `v1.0.6 (abc1234)`; `app_launched` logs `version` and `gitSha`.
- EAS lists a finished preview build of `8c90320` from 4 Dec (`9ae3b8b3`). The phone ran older code, so that build was not installed.

## N-0083 Data repair (live, 2026-12-24 16:04 UTC)

Same method as 3 Dec. Old values are in `summary.repair`; sets, volume and records unchanged; calorie fields removed; `energyRereadPending` true.

| Session | ended_at before | ended_at after | Minutes | kcal removed |
|---|---|---|---|---|
| `..._3fgmvhe` | 2026-12-07 16:21:41 | 2026-12-03 17:43:02 | 5723 -> 44 | 318.8 |
| `..._nivjtjs` | 2026-12-10 16:29:05 | 2026-12-08 17:09:14 | 2876 -> 36 | 344.8 |
| `..._s37w0on` | 2026-12-14 16:46:25 | 2026-12-10 17:36:06 | 5777 -> 66 | 1006.1 |
| `..._l1nf9td` | 2026-12-15 17:21:46 | 2026-12-14 17:44:03 | 1466 -> 48 | 138.8 |
| `..._ntkvu2o` | 2026-12-17 16:37:22 | 2026-12-15 18:06:36 | 2835 -> 45 | 302.2 |

`training_1797870660856_9n2stuk` and `training_1797958623544_1pnzgrs` are open and untouched, as asked. `training_1796920155208_aiwcmff` (10 Dec, closed, no sets) was not on the list and was left.

## Final gates before the build

Full suite 1843 passed / 1 skipped (4 shards), types 0, dual-path 31/31, catalogue QA, wrapper 3. No device or emulator run.
