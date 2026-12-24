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
