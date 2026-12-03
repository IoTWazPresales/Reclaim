# N-0075 phone checks (preview APK from the N-0076 commit, operator device)

No device interaction was allowed in this task: every item below is UNABLE_TO_VERIFY until run on the phone. Install the N-0076 preview APK (it carries the N-0075 native battery-optimisation method), then record pass/fail per step.

1. **Finish with sets left.** Start any strength session, log one or two sets. Footer: primary button reads **Finish workout**; a smaller text action reads **Minimize — keep session open**; **Cancel & delete session** sits below a divider, apart from Finish. Tap Finish workout: the dialog states how many planned sets are not logged; confirm. The session closes, History shows it ended, duration matches the time you trained.
2. **Reopen next day.** Start a session, log at least one set, tap Minimize. Do not finish it. Open Reclaim the next day (after local midnight and ≥ 5 h after the last set). Expect a snackbar *"Closed <weekday>'s <label> session — N sets saved"*, no auto-resume into the old session, and in History the session's end time = the last logged set (not the reopen time). Health Connect exercise session for it ends at the last set.
3. **Double-tap Start.** Open a Session Preview and tap Start session twice quickly. Exactly one session is created (History shows one row; no second "Session in progress").
4. **Guided start with each permission off** (one at a time, then restore):
   - Notifications off for Reclaim → Guided checklist shows ✕ Notifications with Fix; Start session disabled; **Start in Normal** visible. Fix → system dialog / settings; returning re-checks.
   - "Training" notification category off → ✕ Training alerts. "Training session" category off → ✕ Watch session tile.
   - Physical activity denied → ✕ Physical activity with Fix: Allow; after "Don't ask again", Fix opens app settings.
   - Alarms & reminders off → ! Alarms & reminders (warning only; Start still enabled); **Not now** hides it as "reminder paused until <date>" (7 days).
   - Battery optimisation on → ! Battery optimisation; Fix opens the system battery-optimisation list.
   - Choosing Start in Normal starts a normal session (no guided prompts).
5. **Watch prompt after prep, phone locked.** Guided session with prep 30 s; lock the phone during the countdown. When the countdown ends in-app, the first-set prompt appears immediately on the phone and watch, exactly once (no second identical prompt a few seconds later).
6. **Guided resume banner.** During a guided session, background the app, turn notifications off, return: a red banner "Guided prompts may not reach your phone or watch" lists the problem with Fix.
