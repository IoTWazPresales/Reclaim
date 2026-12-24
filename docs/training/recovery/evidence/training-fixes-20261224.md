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
