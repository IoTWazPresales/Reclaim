## 2026-12-25 - Training screens, short session, progress, share, first start (N-0084 to N-0088), version 1.0.7

New builds use `weekly-20261225-v6`; v2-v5 are frozen. The whole session lives on the phone: `localSessionStore.ts` holds it, `sessionStart.ts` starts it, the queue delivers it, so starting and training work offline. Everything about past lifts comes from logged sets through `useLoggedLifts` and `trainingRecords.ts` (bests, trends); `summary.prs` is no longer read. Training has three tabs: Today (next session, week list with done state), Progress (`muscleMap.ts` + `bodyShapes.ts`, trends, bests), History (one list; a finished day opens its workout). `TrainingAnalyticsScreen` and its graphs are gone. `shorterSession.ts` is an offer in the preview, never automatic. `shareWorkout.ts` draws the card with Skia on the phone and shares it with expo-sharing, text as fallback. Validator codes and warnings show in development builds only; a user sees starting weights to set and an invalid plan. Onboarding asks what to start with (`onboardingFocus.ts`); each answer has its own steps, and the app opens once on that part. Files are written with `expo-file-system/legacy`: the plain import throws since SDK 54, which broke data export. Daily activity uses `dailyActivity.ts` with whole numbers.

## 2026-12-24 - Opens offline, version 1.0.6, sessions repaired (N-0081 to N-0083)

`AuthProvider` starts from the session stored on the phone and refreshes it in the background; `authRefreshFetch.ts` keeps the sign-in unless the server calls the refresh token invalid. Version and runtime are 1.0.6; `android/` is outside git and must be kept equal by hand (`nativeProjectVersion.test.ts`). About shows version and commit (`extra.gitSha`). Five December sessions that stayed open were repaired in the live database, old values in `summary.repair`.

## 2026-12-24 - One request per set, saved in the background (N-0080)

`applySetCompletion` writes the set to the offline queue, sends the RPC `complete_training_set` in a per-session order (`sessionWriteQueue.ts`), then removes it from the queue. The screen and the next prompt do not wait. `offlineQueue.ts` is the only writer of the queue and changes it one step at a time. `getSessionUser()` (`lib/authUser.ts`) replaces `auth.getUser()` everywhere except `dataPrivacy.ts`. The active session query has no interval; `sessionQueryPatch.ts` keeps it current.

## 2026-12-24 - Rest alerts present first, watch Done schedules first (N-0079)

`deliverGuidedRestEnd` no longer reads the server before presenting. The notification Done/Skip handler decides the set, records it in `guidedActionJournal.ts`, schedules the next prompt, then saves; a retry reuses the journal entry. `guidedSessionRead.ts` supplies the session from the query cache or the server, plus queued sets. `restAlertLog.ts` writes `guided_rest_alert`; `alertSetupRecheck.ts` rechecks permissions per build.

## 2026-12-24 - Progression survives failed reads and open sessions (N-0078)

`loadTrainingPerformanceSeed` retries, keeps the last good read in the local cache and says when it has neither; `trainingPlanGate.ts` then stops planning and Training offers Retry or the previous prescriptions. `lastLoggedLoad` (progression.ts) stops a 0 kg / confirm-load prescription after any logged load. `performanceHistory.ts` counts a fully logged exercise in an open session after 5 h, except the session on screen. `sessionCloseSignal.ts` puts closes into the plan's history token, so a plan cannot be started from a read made before the idle close.

## 2026-12-24 - Workouts close by themselves (N-0077)

A lifting session closes 90 minutes after its last logged set (its start when nothing was logged), through `closeTrainingSession` with `ended_at` = that set. `lib/training/idleSessionClose.ts` replaces the next-day auto-close and runs from the guided foreground-service loop, on app foreground and when Training opens. "Finish workout?" is an intent 20 minutes after the last set. A session with no logged set gets `summary.discarded` and is left out of History, the frozen week, performance history and Health Connect. Reopen is offered for the rest of the day. Runs keep the next-day rule.

## 2026-12-03 - Progression from real logged work (N-0076)

New builds progress from what was actually lifted. A complete session at mixed loads is capacity evidence: the hardest set at the heaviest load that met its target sets the next load at RPE 8 (an unrated set above the prescription counts as all-out), never above that load, upward only; a set 1.5x above the previous best is ignored and flagged. All sets at one different load make that load the basis (external loads progress from it when every target was met). A logged load clears load confirmation. Training settings hold the user's dumbbell step and smallest barbell jump (defaults = previous increments). No change for exact-prescription sessions, frozen sessions or v1-v5 replays. Policy: docs/training/ROUTINE_AUDIT.md (N-0076); evidence: docs/training/recovery/evidence/progression-logged-work-20261203.md.

## 2026-12-03 - Session lifecycle and guided start preflight (N-0075)

Sessions left open across a day boundary are closed when Training next loads, through the one close path (`closeTrainingSession`, new optional `endedAt`), with ended_at = the last logged set (started_at if none); nothing is deleted. With work remaining the session footer's primary action is Finish workout; Minimize is secondary. Start is single-flight (one session per tap burst). Guided starts run `guidedPreflight.ts` first: notification permission, training and Wear channels and physical activity block (Fix or explicit Start in Normal; never a silent downgrade), exact alarms and battery optimisation warn; results in `decision_trace.guidedPreflight`. Training notification categories have one shared definition (`trainingNotificationCategories.ts`). The guided FGS no longer requests permissions. Evidence: docs/training/recovery/evidence/session-lifecycle-20261203.md.

## 2026-11-05 - Progression: benchmark/follower exposures, RIR-aware Epley, added bodyweight, rep restart (N-0074)

Progression decisions only (no weekly policy, programme, schema or policy-version change; v1 replay byte-identical). For a lift with a strength and a hypertrophy exposure in the same saved week, the strength exposure (benchmark) progresses by double progression on its own history; the hypertrophy exposure (follower) takes its load from the best RIR-aware e1RM of the last 3 benchmark sessions at its target reps, held one step lower after 2 consecutive misses. Exposure role is recorded in `prescriptionContext.exposure`; the follower shows "Weight follows your <day> <exercise> sets." History-based e1RM counts reps in reserve (10 - RPE, or 2/0 when unlogged). Pull-ups, chin-ups, dips and weighted variants are `added_bodyweight` ("Bodyweight" / "BW + N kg"). Load increases restart at the Epley-equivalent reps (added bodyweight: max - 2). History depth 6. Constants and provenance: progression.ts policy block, ROUTINE_AUDIT "Progression policy N-0074". Evidence: docs/training/recovery/evidence/progression-exposures-20261105.md.

## 2026-11-05 - Weekly policy v5 (N-0073)

New builds use `weekly-20261105-v5`: v5 tables in one section of weeklyProgrammePolicy.ts (hinge lists, DEADLIFT_VARIANT_IDS only in the deadlift slot, core requirements, two-day full body and Upper/Lower, in-day order tiers, 120 s hypertrophy rest, pull-ups strength only with an entered weighted variant). No session minute or total-set cap for v5 (D-P2-01 amendment, Warren-approved 2026-11-05); per exercise <=5 and per owner <=10 remain; the realistic duration estimate is display only. `repsPerSide` catalogue field shows "N per side"; mid-session replacements inherit the planned reps, range and rest. v2/v3/v4 are frozen and replay byte-identical. Policy and citations: docs/training/ROUTINE_AUDIT.md (Weekly policy v5, 2026-11-05); evidence: docs/training/recovery/evidence/weekly-policy-v5-20261105.md.

## 2026-11-04 - Split preference (N-0072)

Setup offers Auto / Full body / Upper-Lower where an approved policy exists (strength only). Two-day Upper/Lower is the new strategy `balanced-v1:2-upper-lower`; other choices select existing balanced policies. Stored in the existing preferences JSON; Auto output unchanged. Policy: docs/training/ROUTINE_AUDIT.md (Split preference, 2026-11-04).

## 2026-11-04 - Weekly policy v4: mixed-goal exposures and accessory dose (N-0072)

New builds use `weekly-20261104-v4`: accessory follow-ups take accessory dose, goal shares round to 0.05, and with build-strength and build-muscle each at least 0.3 the first own-load heavy exposure trains strength (5 reps, 3-6) while repeats and heavy variants train hypertrophy (8 reps, 6-12). Exercise ranking keeps slot order over baselines and stops cross-requirement reuse of the deadlift/squat. Saved v3 programmes and frozen sessions replay unchanged. Policy and citations: docs/training/ROUTINE_AUDIT.md (2026-11-04); evidence: docs/training/recovery/evidence/mixed-goal-exposures-20261104.md.

## 2026-11-03 - Prescribed progression correction, source validated

Operator approved the combined reps/load contract and implementation with no dual workflows. The existing double-progression decision now compares frozen prescribed targets, advances reps first, then equipment load with a rep reset; successful prescribed work cannot cause stagnation or be mechanically reduced by its own history estimate. Newer baselines win; partial/mixed/adjusted work is a barrier; started/guided snapshots stay frozen. One planner, one product builder and the canonical completion path remain. Final full1549/209, focused188, types, dual31, catalogue357/0 and wrapper3 pass. Evidence: docs/training/recovery/evidence/prescribed-progression-20261103.md. Runtime steps queued separately; no account/database access, installation, deployment, OTA or migration. N-0070 remains open. Finish scoped commit/push and evidence registration only; the broader programme mandate stays overridden.

## 2026-11-01 - Granularity accepted; guided one-set journey and cleanup verified

All4rounded-equality rows have unroundedRPE8 < rawceiling, accepted under operator rule. Prior OHP90x8/deadlift100x5 retained; no correction supplied, new standing-barbell variant confirmation remains open. One guided Monday session: sixitems/16frozen sets match preview; notification and nativehealthFGS visible. NotificationDone once logsBench100x7; canonical performed.sets+one setlog persisted and survived minimize/resume with unchanged frozenplan. Cancel & delete succeeded: direct-ID queries0session/0items/0logs, original5sessions/14items/18logs preserved; no FGS/notifications remain. No source/migration/EIF acceptance. Evidence: .eif/audit/N-0070/android-20261101/release-verification/session-result.md.

## 2026-11-01 - Confirmed setup saved; rounded-ceiling check stops session journey

Operator changed OHP90x7 to90x8. Advanced/Bench105x8/Squat100x5/Deadlift100x5/OHP90x8 saved, reopened UI and read-only stored snapshot agree; Strength/Mon-Fri/goals40/40/10/10. All28 preview rows across5days match canonical stored-input replay (76sets); weekly unresolved/30warnings/0errors. Four rows equal rounded ceiling while remaining below raw ceiling; stop under strict below-ceiling requirement. No session/set created; FGS/persistence/delete NOT RUN. No source/migration/acceptance. Evidence: .eif/audit/N-0070/android-20261101/release-verification/continued-result.md.

## 2026-11-01 - Android verification stopped on baseline rep entry

Operator confirmed Advanced/Bench105x8/Squat100x5/Deadlift100x5/OHP90x7. Actual setup only offers3/5/8 rep chips, confirmed by read-only TrainingSetupScreen.tsx renderer. No faithful7-rep entry possible; stopped per instruction before Save. Advanced is unsaved draft only; weights remain blank, no session/set created. No source/migration/acceptance. Evidence: .eif/audit/N-0070/android-20261101/release-verification/baseline-reps-stop.md.

## 2026-11-01 - Working-weight release installed; exact setup inputs pending

Recorded bd69229 release installed with adb install -r; pulled installed APK SHA256 equals 7407978a5afd3d35b52134ebf934626bdf6e34427202386d32531084c674cf0a. Signed-in Training launches. No setup saved/session/set created. Operator request contains experience/Bench/Squat/Deadlift placeholders and unconfirmed OHP80x5; asked exact values before dependent work. Evidence: .eif/audit/N-0070/android-20261101/release-verification/result.md. Five-day/session/FGS/persistence/delete verification pending; no source/migration/EIF acceptance.

## 2026-11-01 - Working-weight release APK built; stop

Source `bd69229f92276663861c426f46b75953db6653b7` pushed. Same local x86_64 Gradle recipe succeeded in 7m47s; 1.0.5/vc15, signature/ZIP checks pass, embedded bundle has new working-load text. APK `releases/reclaim-1.0.5-vc15-working-weight-bd69229-x86_64.apk`, SHA256 `7407978a5afd3d35b52134ebf934626bdf6e34427202386d32531084c674cf0a`. Wrapper smoke3/3 passes. Evidence: `docs/training/recovery/evidence/working-weight-20261101.md`. No installation/native regeneration/live operation/migration/EIF acceptance. Task stopped after build/receipt; no further programme work authorized.

## 2026-11-01 - Working load uses RPE 8 below the Epley ceiling

New-build repetition loads invert Epley at target reps + 2 and floor to the existing unit step; retain lower progression/deload proposals. Shrugs20x7 -> ceiling17x13 / working16x13. D-P2-01 precedence retained, including real substitution timestamp transport; v1/started/guided rows unchanged. Separate source review has no blockers; complete1531/208-file fallback coverage, focused119, allocation21, types/dual31/catalogue357 pass. Operator reports deleted RA-016 test session training_1790871926289_4tsky2d; verified5 sessions/18 set logs remain. No live operations or EIF acceptance. Evidence: `docs/training/recovery/evidence/working-weight-20261101.md`. Next action is fresh same-recipe x86_64 release APK, record source/hash, do not install; stop after build.

## 2026-11-01 - RA-016 source fix; device approval pending

New-build population loads are constrained to their source unit. No copied total-bar defaults for dumbbells/other units, no new constants or ratios. Undefined loads emit confirmation without a displayed number; marker survives preview/save/start and guidance. Frozen/started/history rows retain prescriptions. Full catalogue: 137 audited, 35 numeric changes plus two confirmation-label changes. Owner-filtered read-only history: 23 items/3 sessions, seven per-dumbbell numeric matches; source attribution inconclusive because no source metadata was stored. Separate review and gates: `docs/training/recovery/evidence/ra016-default-load-units-20261101.md`. Android/live writes/migrations/EIF acceptance excluded; visible changes await later device review. Stop after scoped push.

## 2026-11-01 - Real five-day schedule saved; runtime stopped on RA-016

Operator accepted installed embedded provenance by elimination. Saved Monday-Friday, preserving Strength, goals40/40/10/10, Intermediate, equipment and blank visible baseline fields. 20 day rows returned; weekly unresolved/33 warnings/0 errors. Preview capture reproduced RA-016: shared 60 kg default displayed as total-bar bench and per-dumbbell bench. Pure source control confirms convention mismatch. Stop requested on findings requiring code, so no fix, Start, set or Cancel & delete occurred. No test data to clean up. Remaining parity/ceiling/leg-press/frozen/FGS/persistence steps incomplete. OTA enabled with no channel recorded as release finding, not fixed. Evidence `.eif/audit/N-0070/android-20261101/operator-accepted-result.md`.

## 2026-11-01 - Standalone emulator install

Operator explicitly requested a fresh standalone install after uninstalling the dev app. Current-source local assembleRelease succeeded; x86_64 Reclaim 1.0.5/vc15 installed and rendered login with Metro stopped and reverse removed. Embedded bundle and non-debuggable package verified. Startup logcat readable; no crash/Metro markers in snapshot. No product code or account changes. Authenticated verification remains pending login. Evidence: `.eif/audit/N-0070/android-20261101/standalone-result.md`. Emulator/app retained.

## 2026-10-30 ? Android operator-account verification blocked at launch

Source `0cecd15`; qualified shrug history yields 17 kg per dumbbell on the valid 1 kg step (no own baseline). Metro reachable; one retained-data cold boot plus stale ADB server recovery reached Android boot complete with Reclaim installed. Execution policy blocked canonical localhost dev-client launch; no retry/account write/source change/migration/acceptance/R12. Bundle identity and app steps remain UNABLE_TO_VERIFY. Only Android startup screenshot captured. Await-approval wrapper succeeded for N-0070 under R20261030ANDROID, stage note sequence 564. See `.eif/audit/N-0070/android-20261030/result.md`; approval pending. No test sessions or sets created.

## 2026-10-30 - D-P2-01 and v2 cap precedence source implementation

Baseline `1e18694`, branch `fix/training-confident-ux`. New-build policy is
`weekly-20261030-v3`; historical `weekly-20261014-v2` and frozen started/guided
prescriptions retain v1 behavior. Most recent qualified evidence governs the
Epley ceiling; baseline edit timestamps persist through existing JSON, and
user-entered values are never overwritten. New caps: 5/exercise, 10/owner,
24/session, 60-minute estimate, tighter user caps; withheld work stays visible
in weekly diagnostics. Decisions 3-4 behavior is preserved with regression tests;
existing non-divisible frequency rounding remains a documented limitation.

Offline captured replay changes shrugs 3 x 13 from 20 to 17 kg in all four weeks;
68 sets and 20 warnings/week (19 confirmation) stay unchanged. Separate source
review found no blockers. Final full gate: 1492 tests, 205/205 files, zero failures via sequential shards;
types, dual31 and catalogue357/0 pass. Gate details/inventory:
`docs/training/recovery/evidence/resolved-policy-implementation-20261030.md`.
Android approval is pending; no Android, live writes, migrations, EIF acceptance
or R12. Stop after the scoped commit/push; retain all unrelated workspace work.

## 2026-10-30 - Operator training policy decisions resolved

Decisions 1–4 are recorded verbatim as resolved in
`docs/eif/phase2-controls/DECISIONS_PENDING.md`: most recent qualified evidence
versus baseline; v2 cap precedence for new builds; no fractional prescription
credit; frequency distributes weekly totals, with increases from progression
evidence only. D-P2-04 remains open for future cited changes. ROUTINE_AUDIT and
R06 now distinguish the approved update from historical implementation.
Documentation only; engine/tests/frozen sessions unchanged. Implementation and
v2 verification remain pending. Baseline source 623d0c0; prior reported suite
1477 passed / 1 known isolation-cap failure. No EIF acceptance or live operations.

## 2026-10-30 - Run-routes migration source B

The operator-supplied authoritative read-only Supabase review matches every
supplied type and policy clause in the preserved migration B diff. Sanitized
comparison: `docs/training/recovery/evidence/run-routes-migration-source-B-20261030.md`.
Remote migration history contains only two meds_catalog_match_key entries;
run_routes was applied outside tracking. No `supabase db push` until a separately
approved `migration repair` task. No repair, SQL execution or live writes here.
This supersedes the earlier B verification blocker; history drift remains open.
Stop after scoped B commit/push; preserve unrelated work.

## 2026-10-30 - Preserved engine eligibility resolution

The preserved engine edit routes scoring eligibility through committed R03.
Six controlled fixtures against HEAD reproduce all selection changes using only
in-memory equipment-alias normalization; ranking, dosage, catalogue and tests
are unchanged. Focused231 pass/expected isolation-cap assertion remains; types,
dual31 and catalogue357/0 pass. Full suite INCOMPLETE due to repeated runner
stalls/IPC crashes; no passing full-suite claim. Exact attempts and source diff:
`docs/training/recovery/evidence/preserved-engine-eligibility-20261030.md`.
Route migration B is left uncommitted: read-only applied SQL verification is
unavailable, and its actual diff also includes four RLS policy changes. Never
apply/re-apply it as verification. The committed runSession migration assertion
also depends on B, so an A-only branch retains that unmet source contract.
No live writes, Android, EIF acceptance or R12.
Stop after publishing A; existing unrelated work remains preserved.

## 2026-10-19 - TrainingScreen weekly review status

Current-programme weekly selector results now appear with supplied status and
once-per-week severity counts, unresolved weight-confirmation guidance, explicit
missing/legacy states and separate frozen/completed historical prescriptions.
Partial missing diagnostics qualify the available result. Existing volume,
daily feasibility, Start and Session Preview stay unchanged. Separate source/UI
reviewers approve; focused29, types, dual31, catalogue357/0, wrapper3 pass.
Full1458 pass/4 established mixed-tree failures; gate remains failing. Evidence: `docs/training/recovery/evidence/weekly-review-status-20261019.md`.
Android visual acceptance remains UNABLE_TO_VERIFY; no Android, blocked-operation
retry, live data, scientific change, EIF acceptance or R12. Stop after scoped
commit/push; preserve unrelated work.

## 2026-10-19 - Incomplete-history correction revalidated

Existing pushed correction 2480d09 and tests unchanged. Exact captured replay is
byte-identical to committed evidence: four invalid weeks become unresolved, zero
hard errors and 20 warnings/week; all five negative controls reject. Fresh separate
review approves, focused156/probes12 pass; types/dual31/catalogue357/0/wrapper3 pass.
Full1449 pass/4 documented mixed-tree failures; gate remains failing. Evidence:
`docs/training/recovery/evidence/incomplete-history-revalidation-20261019.md`.
No product, live-data, saved/guided session, policy, EIF acceptance or R12 changes.
Stop after scoped revalidation; preserve unrelated work.

## 2026-10-19 - Session preview programme warnings (source only)

Preview now reads the existing weekly diagnostic result with distinct status and
unavailable states, original day/exercise/optional-slot matching, required weight
confirmation and incomplete-history progression barriers. Weekly issues remain
separate; genuine occurrences survive without weekly-array multiplication.
Daily feasibility, Start guard, legacy and frozen prescriptions are unchanged.
Focused41 (including component13), types, dual31, catalogue357/0 retry and wrapper3
pass; separate source/UI review approved. Full1449 pass/4 established mixed-tree
failures; repository gate remains failing. Result and sanitised review:
`docs/training/recovery/evidence/session-preview-warnings-20261018.md`.
Android visual acceptance remains UNABLE_TO_VERIFY until separately authorised;
no Android/ADB/Metro/reopen, live data, session start, scientific policy, EIF
acceptance or R12. Preserve unrelated edits. Stop after this source correction.

## 2026-10-18 ? Weekly diagnostics source transport

Full weekly validator status, issues and coverage now travel separately from daily feasibility. One-result-per-week summary selection avoids counting repeated daily references; current weekly diagnostics are excluded from frozen projections. Offline corrected case retains 20 feasible proposals and all 20 warnings per week. No UI, Android, live data, session rewrite, policy change, EIF acceptance or R12. Evidence and precise presentation follow-up: `docs/training/recovery/evidence/weekly-diagnostics-transport-20261018.md`. Stop after transport verification.

## 2026-10-18 ? Corrected-programme Android verification blocked

Source `2480d09` on `fix/training-confident-ux`. Existing AVD retained; ADB
transport recovered and absent Metro restored, but app ended in ANR/dev-client
HTTP timeout with empty inspector list. Corrected loaded JS, current API reads,
fresh memory generation and weekly/exercise rendering remain UNABLE_TO_VERIFY.
Pure source guard accepts 20 prior corrected offline proposals and warning-only
control; rejects errors/infeasible controls. Source loses unresolved weekly
issues before preview; no application fix made. Separate failure-render review
and sanitised evidence: `docs/training/recovery/evidence/android-corrected-result-20261018.md`.
No Start/Save/data API write, scientific-policy change, EIF mutation/acceptance
or R12 invoked. Cannot assert live before/after equality without inspector.
Preserve engine edit and all unrelated work. Stop after verification report.

## 2026-10-18 - Incomplete-history validation correction

Scoped weekly validator correction and synthetic regressions; exact captured bundle replay changes all four weeks invalid -> unresolved, removes only the legitimate leg-press hard error, retains 19 load-confirmation warnings plus one barrier warning per week. Plan/prescriptions/history unchanged. Separate reviewer approves after 55 assertions and isolated-source repeat. Malformed/false-qualified controls still fail; incomplete history cannot anchor load or earn progression/deload. Evidence: `docs/training/recovery/evidence/incomplete-history-correction-20261018.md`. Focused156/review55/types/dual31/catalogue357/wrapper3 pass. Working full1429 pass/4 inherited failures (mixed identities); isolated final full stalls at64 outcome files/663 pass/4 established failures, gate incomplete. Commands/fingerprints are in the companion checks receipt. No live/session/history writes, node acceptance or R12; existing node table and unrelated engine edit preserved. Stop after this correction.

## 2026-10-18 - Exact programme diagnostic root cause

Retained Android access restored with bounded UI dismissal; no restart, rebuild or reinstall. The exact captured in-memory plan and four weeks replay against actual executed source; canonical history maps reproduce from underlying rows. Weekly validator mistakes an explicitly incomplete leg-press history barrier with no performed sets for invalid load evidence, propagating its error to every day. Adapter identities/qualification are correct. Offline causal control removes hard errors but leaves unresolved warnings. Keep raw inputs/results/history/source local outside the repo. Sanitized evidence: docs/training/recovery/evidence/programme-exact-20261018.md. Existing engine working-tree edit preserved; no app/live data or EIF acceptance changes. Stop at diagnosis; focused validator follow-up requires a new task. No R12.

## 2026-10-18 - R02 correction/provenance registered as EV-0068

Corrected source b7644d1 and supplemental separate review/evidence df0d4a4 are pushed/remote-verified. Public wrapper issued EV-0068 only after source approval and fresh legitimate ownership checks; replay confirms no node-field change from attachment. Human/visual checks queued UNABLE_TO_VERIFY, lease released; N-0070 remains in_progress/revision10/acceptance pending. Full suite1385 pass/four established baseline assertions still fails. Eleven exact source fingerprints and original failed review preserved. Final receipt: .eif/audit/N-0070/R02/correction-20261018/registration.md. No live data, policy resolution, node completion or R12. Stop here.

## 2026-10-18 - R02 corrected committed-source review approved

Source b7644d14e593712e333ab330cb4105a83ba17d6a pushed and remote-verified. Fresh-context separate reviewer approves scoped source; focused42 and independent probes4 pass, all eleven committed source fingerprints match. Full suite completes1385 pass/four exact known baseline assertions, still failing. Public wrapper legitimately acquired fresh R20261018R02CORRECTION ownership after approval; evidence registration follows pushed supplemental receipt. Android visual approval remains UNABLE_TO_VERIFY. Original failed review preserved; D-P2-02 and duration policy unchanged. N-0070 remains open; stop after R02, no R12.

## 2026-10-18 - R02 running preview correction source checkpoint

Running preview now reads prescribed minutes from the generated session, including a valid run with no lifting exercises. Invalid/infeasible proposals remain unavailable. Distance copy does not imply a pace, derive minutes or claim an unsaved programme is saved. RD-006 20/20/30/30 and D-P2-02 are unchanged. Original failed review is preserved; fresh committed-source review and supplemental evidence registration follow separately. Android visual approval remains pending (no ADB device/Metro). N-0070 remains open; stop after R02, no R12.

# R02 provenance stopped - 2026-10-18

Exact cda17e7 source fingerprints and a fresh separate reviewer receipt exist locally at `.eif/audit/N-0070/R02/provenance-20261018/`. Reviewer withheld acceptance for running-preview duration copy contradicting committed engine targets. No app repair, publication, ownership mutation, evidence ID or N-0070 completion. Stop after R02.

## 2026-10-18 - R04 supplemental evidence registered

Published evidence 32d3541708ddd3eebae254878796d41c1cd55650; canonical wrapper issued EV-0067 for source b40fa80f32a2b035f830d3e563055b93c083137a. Successful public replay confirms N-0069 revision6, in_progress, acceptance pending and no node-field changes from evidence registration. Publication receipt: .eif/audit/N-0069/R04/provenance-20261018/publication.json. No node acceptance or completion; original evidence and unrelated work preserved. Stop after R04.

## 2026-10-18 - R04 review provenance checkpoint

Exact b40fa80 source reconstructed in a new detached checkout: all 13 manifest pairs match. The historical balancedHypertrophy fingerprint is exactly reproduced by CRLF plus one trailing blank line. A fresh-context separate reviewer bound all 13 final Git blobs and found no substantive scoped defect; scientific decisions remain pending. Focused 83, types and dual31 pass; full1138 pass / same4 baseline failures. Public fresh-run recovery of expired N-0069 lease succeeded at revision6; supplemental evidence registration follows pushed publication. Original evidence and unrelated work retained. No node acceptance or completion, R02, application change, live data or R12. Receipt: .eif/audit/N-0069/R04/provenance-20261018/result.md. Stop after R04.

## 2026-10-16 - EIF ownership and historical evidence reconciled

Fresh R20261016EVIDRECOVERYA used public release/acquire for expired N-0068/N-0070 and acquired unleased N-0069; revisions 8/4/5. Eight existing artifacts registered EV-0059 through EV-0066, programme revision 554. R02 exact source-review fingerprint and R04 reviewer/manifest conflict prevent their attachment. All acceptance, quality, verification and other nonownership node fields remain unchanged; N-0071 remains proposed/unleased. Governance 57 passed; integrity passes; same 11 historical gate debts retained. Report and exact provenance: docs/eif/phase2-controls/LEASE-evidence-recovery.md. No algorithms/live data changed; no acceptance/completion or R12. Stop after scoped publication; future owners must recheck leases.

## 2026-10-16 - Verified EIF repair installed; public history restored

Installed exact shared-framework commit a0a0270531baddc083dab0ddcbf1bbe45340b713 through supported upgrade --preserve-disabled-hooks, without migration. Installation verification passes; public status and N-0068–N-0071 reads succeed with identical repeat replay at revision 541. Governance suite improves from 55 passed / 2 failed (271.27s) to 57 passed (257.10s). Programme integrity passes; overall verify retains 11 historical completion-gate debts. Ledger, accepted policies, identity, disabled hooks, approvals and node revisions/ownership remain unchanged. Hooks provide no runtime enforcement; capabilities remain unverified. Scoped evidence/report: docs/eif/phase2-controls/LEASE-verified-install.md. No live lease/evidence/acceptance/completion, training or data mutation; no R12. Stop after verification.

## 2026-10-16 - EIF repair installation stopped at governance preflight

Pinned repair a9f39d5 is source-compatible, but its supported upgrade unconditionally activates hooks, conflicting with AGENTS.md section 5 (leave hooks off). No installer or recovery transaction started. Public verify/status and N-0068–N-0071 reads still fail on historical R03 release. Exact hashes, probes and governance results: docs/eif/phase2-controls/LEASE-install-preflight.json; report: LEASE-install-verification.md. No runtime, ledger, source, lease, evidence or acceptance mutation; no R12. Stop after installation verification.

## 2026-10-16 - Phase 2 lease governance diagnosis; approval needed

Public EIF reads fail naming historical R03 release sequence 541. Last materialized owners: expired R20261013P2 leases on N-0068/N-0070, none on N-0069/N-0071. Public release/acquire cannot pass status; no authorized local transition performed. No local process matches either historical run ID, but session liveness cannot be conclusively established. Shared-framework replay consistency repair proposal requires operator approval; see docs/eif/phase2-controls/LEASE-investigation.md and probe hashes. No source, ledger, evidence history, acceptance or completion changes; no R12. Stop after governance task.

## 2026-10-16 — R11 evidence published; stop after R11

Sanitized evidence checkpoint a926e710ecc79bc0d25a409bf2a1327305db60a3 pushed and remote-verified on fix/training-confident-ux. All17committed evidence/durability files match reviewed working bytes after LF normalization; publication hashes are in docs/training/recovery/evidence/R11-publication.json. Eleven unrelated tracked modifications retained unchanged. Full new-save/start/freeze/effective-guidance acceptance, R10 policy findings and EIF lease ownership remain unresolved. N-0071 is not accepted; no R12 or other task started.

## 2026-10-16 — R11 Android/live-read evidence checkpoint; stop after R11

Canonical current Android build/Metro recovered and retained. Actual operator legacy profile/programme differs from committed R10 synthetic fixture. All 27 five-day preview rows match current app/API projection; existing historical summary 20 sets/8 exercises/5394 kg matches stored performed work. Profile/programme revisions and six bounded session snapshots remain unchanged. No current-programme frozen days/open session; no disposable save/start/Done/finish/guidance authorization inferred. New in-memory versioned build is infeasible on leg_press load evidence and was not saved. R11 report, sanitized observations, four reviewed renders, independent review and reproducible human steps are in docs/training/recovery/evidence/R11-*. No product/science/data change. Full suite1374 pass/same4 baseline failures; EIF owner blocker and R10-P01/D-P2-01–06 remain. N-0071 open; manual check unregistered; no shipping/acceptance. Stop after R11; no R12 or other task.

## 2026-10-16 — R10 published; stop after R10

Source/evidence commit 589d527e615cae85869835681499b0e4d28fed3f is pushed and remote-verified. Independent 48/48 acceptance/probe cases pass; typecheck, dual-path 31/31 and catalogue 357/0 pass. Full suite 1,374 pass / same four baseline failures, no new assertion failures. All 996 committed app files and four new test/fixture inputs match isolated tested source after line-ending normalization. Receipt: docs/training/recovery/evidence/R10-publication.json. R10-P01 lower-body follow-up roles, pending scientific decisions, lease conflict and runtime/full criteria prevent acceptance; N-0071 remains open. No product change or R11 work.

## 2026-10-16 — R10 verification checkpoint; N-0071 remains open

R10 tests/evidence only against committed R03–R09 product source. Actual separate reviewer re-executed 48/48 cases; whole-week literal requirements, known-bad historical examples, constrained equipment, goals, history, substitutions and frozen/future work are covered. Lower-body same-pattern compound follow-ups conflict with older isolation-only prose; R10-P01 records clarification requirements without a product change. Science decisions remain pending. Required gate/publication receipts: docs/training/recovery/evidence/R10-gates.json and R10-publication.json. Existing EIF lease conflict untouched; no node acceptance. Unrelated changes preserved. Stop after R10; no R11 started.

## 2026-10-16 — R09 published; no acceptance; stop after R09

Source/evidence checkpoint df38eba9dbd9636039d2c4b6bdb59085f11a42f4 is pushed and remote-verified on fix/training-confident-ux. All ten committed source files match independent frozen verification after CRLF to LF normalization. Final full suite: 1,326 passed / same four baseline failures. Receipt: .eif/audit/N-0070/R09/push-receipt.json. EIF ownership and R11 Android acceptance remain outstanding; N-0070 stays open. No R10 or other task started. Unrelated changes preserved.

## 2026-10-16 — R09 source consistency checkpoint; N-0070 remains open

R09 only: versioned weekly programme input/allocation JSON, shared preview/setup/TrainingScreen projection with R05 validation, explicit saved day identity, frozen started/guided prescriptions, completed/frozen/provisional muscle-set summaries and existing effective guidance authority. No new rules, migration or live data. Independent 49 focused + 10 probes and additional 29 focused + 7 samples pass; ten source hashes match. Both typechecks, dual-path 31/31, catalogue 357/0 pass. Full suite 1,326 pass / same four baseline failures; wrapper 1 pass / 2 established LEASE_NOT_OWNER failures. Source/evidence branch checkpoint only: `.eif/audit/N-0070/R09/result.md`; publication receipt follows. No ownership bypass/EIF acceptance. Android/device is UNABLE_TO_VERIFY, R11 owns acceptance. Latest saved attempt/day muscle-set summary excludes repeated-attempt aggregation and run duration. Unrelated changes preserved. Stop after R09; do not start R10 or another task.

## 2026-10-15: R08 source pushed; no acceptance; stop after R08

R08 source/evidence checkpoint 3de2a5b8d5fcec9d9ce8cbf02ce18b303d9f067c is pushed and remote-verified on fix/training-confident-ux. All 18 committed source blobs match the frozen independent verification. Full suite: 1,320 passed / four matching baseline failures. Receipt: .eif/audit/N-0070/R08/push-receipt.json. EIF ownership, distributed atomicity and Android confirmation remain outstanding; no N-0070 acceptance or shipping approval. No R09 started.

## 2026-10-15: R08 source verified; N-0070 remains open; stop after R08

R08 resumes the uncommitted substitution flow only. Current saved profile hard eligibility gates every candidate and confirmation; replacement targets use existing engine policies and the replacement own qualified history/baseline, with explicit uncalibrated units. Recorded/pending work blocks identity changes; original planned snapshots survive reload, old overlays clear, and canonical Done is serialized with replacement locally. Stale/legacy identity merges fail closed; blocked replay stays queued. No live data, numerical policy, schema migration or R09 work was changed.

Frozen isolated independent focused 95/95, reviewer-authored catalogue probes 5/5 and 18 source hash checks pass. Both typechecks, dual-path 31/31 and catalogue 357/0 pass. Required isolated full suite completes: 1,320 pass / four established baseline assertions fail, with no new failure. EIF wrapper remains 1 pass / two established owner failures. Distributed cross-device atomicity requires an approved database transaction; Android confirmation belongs to R11 and is UNABLE_TO_VERIFY here. LEASE_NOT_OWNER: R20261014R03 still blocks evidence attachment and acceptance; no investigation or bypass repeated. N-0070 stays open. Source/push receipts follow in .eif/audit/N-0070/R08/. Unrelated working changes are preserved. Stop after R08.

## 2026-10-15: R07 source pushed; stop after R07

Source checkpoint c46baa798f93c7b950ba936cc8b98ed4ad11ec75 is pushed and remote-verified on
fix/training-confident-ux. All nine source blobs match the isolated final gates:
109 focused passes; full suite 1,291 passed / four existing baseline failures.
EIF evidence attachment remains blocked by LEASE_NOT_OWNER: R20261014R03;
N-0070 is open, with no acceptance, completion or shipping approval. Device and
watch journeys remain UNABLE_TO_VERIFY. Receipt: .eif/audit/N-0070/R07/push-receipt.json.
Unrelated changes are preserved. Stop after R07; no R08 or another task started.

## 2026-10-15: R07 adjustment source checkpoint

R07 only. The audited 100 -> 95 kg recommendation now saves a -5 kg overlay and
reads 95 kg / 8 reps consistently across phone and guidance after reload. Typed
unit-aware outcomes, persistence-before-publication and canonical pending-work
projection preserve frozen planned sets and performed history. No numerical rule,
automatic skip, new fatigue input or pending scientific decision changed.

Final isolated focused 109/109, typecheck, dual-path 31/31, catalogue 357/0 and ten
separate Node probe groups pass. Final full suite completes: 1,291 passed / four
established baseline failures; no new assertion failure. Wrapper is 1 pass / two
ownership-blocked failures. EIF attachment remains blocked by R20261014R03;
N-0070 stays open. No ADB device, renders or watch journey. Evidence and limits:
.eif/audit/N-0070/R07/result.md. Push receipt follows the source checkpoint.
Stop after R07; no R08 or another task was started. Unrelated changes preserved.

## 2026-10-15: R06 source pushed; EIF attachment still blocked

Source checkpoint 77726c6d3ae31f85212503c8c21dee3cc626bac8 is pushed and remote-
verified on fix/training-confident-ux. Actual public evidence attachment exits 2:
LEASE_NOT_OWNER: R20261014R03. No evidence ID, node acceptance or completion.
Canonical full harness remains blocked by stalls; scoped source evidence and all
baseline distinctions are in .eif/audit/N-0070/R06/result.md and push-receipt.json.
N-0070 stays open. Stop after R06; no other task started.

## 2026-10-15: R06 qualified canonical performance history source checkpoint

R06 only. Canonical performed.sets plus frozen plan/session context now qualify
history; incomplete work remains a barrier, unavailable reads stay explicit,
exercise identity/load units are checked, and increasing reps below the top is
not stagnation. Applied reasons reflect the retained ceiling and rounded actual
prescription. D-P2-01 remains pending; no new numeric policy or completion writer.

Focused 186/186 and independent exact-index probes 16/16 pass; types, dual-path
31/31 and catalogue QA pass. Full canonical runners stalled; supplementary source
coverage accounts for all 191 files / 1,265 cases with 1,261 passes and four known
isolated-baseline failures. Full gate and EIF acceptance stay blocked. Public
wrapper still returns LEASE_NOT_OWNER: R20261014R03. No device/render/live DB or
shipping claim. Exact source, review, failure classification and push receipts:
.eif/audit/N-0070/R06/. Unrelated UI, engine selector, projection, schema and ledger
work is preserved. Stop after R06; N-0070 stays open. No R07 was started.

## 2026-10-15: R05 checkpoint rechecked; no further task started

Existing pushed R05 source dcf4bf8 is unchanged. Fresh focused 140/140 and
independent reviewer probe replay 17/17 pass; types, dual-path 31/31 and catalogue
retry pass. Mixed full suite reproduces 1234 passes and 4 existing failures.
Isolated and mixed failure sets differ at migration versus legacy carry; exact
classification and commands are in .eif/audit/N-0069/R05/recheck.md. EIF status
still fails LEASE_NOT_OWNER: R20261014R03; no ownership transition or acceptance.
Stop after R05; unrelated work preserved.

## 2026-10-15: R05 pushed receipt; EIF attachment blocked

R05 source dcf4bf87b6d587f99451d88d3e58fbea68f6913a is pushed and remote-verified.
Actual public evidence attachment exits 2 at status: LEASE_NOT_OWNER:
R20261014R03; no evidence ID, lease transition, acceptance or completion.
Exact command and remaining blocker: .eif/audit/N-0069/R05/evidence-attachment.json
and result.md. R03/R04 attachments remain blocked too. Stop after R05.

## 2026-10-15: R05 independent programme validation source checkpoint

The validator now checks final sessions against trusted, separately captured
weekly declarations and exposure prescriptions; it does not call generation as
its expected-answer oracle. Missing coverage, ineligible work, incomplete
allocations, invalid loads/prescriptions, caps and hybrid/run omissions are
explicit errors. Legacy target uncertainty, unqualified history, external zero
loads and the retained rack exception remain unresolved rather than valid.
Focused R05 91/91 and R03/R04 49/49 pass; two fresh-context reviews checked the
same final hashes (17 direct probes; 9 different-model probes). Typechecks and
dual-path checks pass. Isolated full suite has 1229 passes and the four known
baseline failures. Mixed full suite: 1234 passes / 4 existing failures; catalogue
QA: 357 rows, zero issues. Final source receipt is in
`.eif/audit/N-0069/R05/result.md`. Existing unrelated work remains outside scope.
No UI/history fetch, persistence or started-session behavior was changed.
Public EIF status still fails LEASE_NOT_OWNER: R20261014R03; no ownership
transition, runtime repair, acceptance or N-0069 completion is claimed.
Stop after R05; do not start R06 or another task.

## 2026-10-14: R04 weekly objectives and allocation source checkpoint

Weekly policy weekly-20261014-v2 declares named approved objectives before
calendar/day selection, preserves requirement dose when days/candidates are
missing, and reports explicit infeasibility. New days use stable strategy IDs;
historical saved days retain flagged legacy behavior. R03 eligibility, balanced
rack provenance, unchanged doses, hybrid policy limits and frozen session guards
remain. R04 compiler has no R05 validator dependency. Exact scoped verification
and review are recorded in `.eif/audit/N-0069/R04/result.md`; existing generic
selector/R06/R09/UI/data/migration/ledger work stays outside the checkpoint.
EIF ownership and R03/R04 evidence remain blocked by LEASE_NOT_OWNER during
public replay; no internals were edited, no node closed, and no R05 started.

## 2026-10-14: R03 shared eligibility source checkpoint

Exercise eligibility now exposes typed constraint diagnostics and the accepted
opt-in rack exception with D-P2-06 provenance. The candidate API retains every
rejection and can serve weekly selection and exercise replacement; neither later
flow was implemented. Equipment aliases use the actual 137-row catalogue, dislikes
remain exclusions, legacy ANY requirements remain unchanged, and skill gating
requires explicit slot intent. Focused tests and independent review pass. The
isolated R03 full suite retains exactly four documented baseline failures.
N-0069 stays open. Public EIF replay now fails LEASE_NOT_OWNER after the R03
lease-release event; no runtime repair or ledger completion was attempted.
See `.eif/audit/N-0069/R03/result.md` for verification and the exact blocker.

## 2026-10-14: R02 setup decision contract checkpoint

Preview and Save now use one normalized setup draft for goals, weekdays, equipment, restrictions, frequency, experience, skill preference, training mode, running goal, and entered lift weight/reps. The entered reps determine the same estimated 1RM in preview and confirmation; new saves retain the entered weight/reps in existing JSON and reopen them exactly. The preview appears again on the final setup step. Skip baselines submits an explicitly cleared draft. Focused tests, typecheck, dual-path, catalogue QA, and EIF wrapper checks pass; the full suite still has six failures outside the R02 slice. Android rendering and saved-profile parity remain unverified because no device or Metro was available. N-0070 remains open. See `.eif/audit/N-0070/R02/fixture-and-review.md`.

## 2026-10-14: R01 local evidence controls remain open

R01 wrapper controls and independent negative tests passed. An isolated checkout containing only R01 changes passed app typecheck and failed four committed-baseline training tests. The full Phase 2 worktree fails typecheck and eight training tests; these changes are outside R01. The scoped source checkpoint preserves this evidence without claiming full-suite passage. N-0068 remains in progress with scope acceptance and a pushed criterion-level review packet outstanding. No R02 began. See docs/eif/phase2-controls/R01-result.md and R01-isolation.md.

## 2026-10-13 — Training intelligence recovery authorized

Phase2 implements the accepted audit at .eif/audit/training-intelligence-20261012 without restarting discovery. Weekly requirements drive daily allocation; canonical completion and started-session snapshots remain unchanged. Run R20261013P2, new work items N-0068 through N-0071. See docs/eif/phase2-controls/EXECUTION.md for ownership and gates; DECISIONS_PENDING.md separates unapproved science and shared-framework changes. Implementation is in progress, not validated or released. No current ADB device is attached.

# CONTEXT.md

## 2026-10-09 — Named days use the balanced week

A program day whose label is one of the strength splits now builds the agreed week instead of filling optional slots. Each exercise owns one region. At the saved goal mix the heavy blend is 3 and the follow-up is 2, so chest, back, quads, and hamstrings land on 10 across a 5-day week. Side delts, arms, rear delts, and calves are 3 on each day they appear. The entered overhead press and squat stay in even though rack was not ticked. Their working weights are the Epley ceilings, 75 kg and 95 kg. A fly, Romanian deadlift, hack squat, or leg press with no baseline of its own shows reps and asks for a weight. It does not copy the barbell number. The phone preview does not contain this until a new build, and the stored plan does not change until setup is saved again.

## 2026-10-08 — The saved Wednesday push was a padded list

The account still has the program saved at 16:30 UTC. Wednesday is Push. Rebuilt from that program's goals (about 46% muscle, 46% strength, 8% fat), equipment, and entered lifts, the day was bench, a shoulder press, lateral raises, two dips, face pulls loaded like a row, two curls, a dragon flag, and a farmer's walk. Lateral raises were also on Monday. A program day now uses the exercises it names. A later day picks a different exercise when one is available. Face pulls use an isolation load. Delete drops the cached plan so the screen can return to setup. That stored plan stays until setup is saved again on a build that contains this.

## 2026-10-08 — A push day does not repeat the same raise, and delete can leave the spinner

Wednesday on the saved 5-day plan is Push. The only shoulder-isolation exercise was lateral raises, and the extra slot was allowed to pick it again. That slot now has to be a different exercise, with face pulls and rear-delt flyes available for it. Leaving setup no longer stays on the loading screen: the plan wait ends on its own, and delete does not reopen an in-progress session. The program saved on 8 Oct is still the active plan until it is deleted or setup is saved again.

## 2026-10-08 — Exercise drawings are bundled when a real file exists

58 exercises now ship with an Everkinetic still inside the app, including the deadlift, calf raise, leg curl, leg extension, and overhead squat. A mapped name that has no file is no longer requested, so those no longer fail and fall through. Exercises with no Everkinetic drawing use a moving position guide, and every catalog exercise has its own how-to lines. The phone build does not include this until a new preview.

## 2026-10-08 — Two full sessions, not one session copied twice

For a 50/50 goal the efficient week is two exposures of about 8 sets for the muscle, with 4 on that day’s heavy lift and the rest on a second exercise. The lead lift changes between the days. The week stays near 16. That sits with Currier 2023 (heavy, multi-set, twice weekly ranked highest for hypertrophy; three times weekly ranked highest for strength), Ralston 2017 (5–9 weekly sets per exercise is a sufficient strength dose for trained lifters), ACSM 2009 (3–6 sets per exercise), and the Damas 2016 finding that the growth-related synthesis response is the repeated smaller one after damage has fallen, not the first oversized spike. Copying an 8-set-per-exercise day onto both days is not that prescription.

## 2026-10-08 — Twice a week splits the same weekly sets

A trained lifter with muscle as at least 40% of the goals still has a weekly target of 16 sets for that muscle. One session in the week is given all 16. Two sessions get about 8 each. The heavy lift stays at the goal blend on either schedule. Volume-matched trials did not associate that split with less muscle or less strength (Schoenfeld, Grgic, and Krieger 2019, PMID 30558493; Grgic et al. 2018, PMID 29470825). The weekly target is not doubled for a twice-weekly plan.

## 2026-10-08 — Leftover leg sets stay on the same muscle

A 50/50 advanced leg day keeps 4 working sets on the squat and 4 on the hinge. The other 4 quad sets go to a leg extension. The other 4 hamstring sets go to a leg curl. The curl is hinge work, not a second squat. A carry stays at the accessory blend, 3 sets, and is not treated as a forearm session. No exercise is given more than 5 working sets. A saved plan keeps the 8-set days until setup is saved again.

## 2026-10-08 — A 50/50 day does not put 8 working sets on one lift

The weekly muscle target stays 16 for a trained lifter when muscle is at least 40% of the goals, including a 50/50 muscle and strength mix. That number is the week's sets for the muscle, not 8 sets of the squat. The heavy lift uses the blended set count: 3 from the muscle rule and 4 from the strength rule, which rounds to 4. No exercise is given more than 5 sets. Five was the highest per-exercise dose in Schoenfeld et al. 2019, and strength did not differ between 1, 3, and 5. A saved plan keeps the 8-set days until setup is saved again.

## 2026-10-07 — The rest of the open list, except the watch and the redesign

Disliked exercises are dropped before scoring. Curls, triceps, raises, and the leg isolations are in the progression seed, so two stuck sessions on those can deload. A new session stores 40/60/80 percent warm-up rows on the first multi-joint exercise only. Marking one does not write a working set. Weeks 1–4 stay the same. There is no AMRAP set. Analytics shows this account’s sessions, sets, volume, sleep hours, and mood check-ins for 7 and 28 days. An empty meditation setting saves a 4-7-8 after-wake rule. Gesture tab labels get 24px more clearance when the bottom inset is under 96px. A rest alarm due within 30 minutes is a time-interval trigger on Android. The deadlift drawing was converted from the Everkinetic file. It is not public until the storage upload runs. The 29 September calorie total was left stored.

## 2026-10-07 — How-to drawings load when the file exists

The set screen and the how-to panel load the public Everkinetic still for a mapped lift. Squat, front squat, bench, incline bench, dumbbell bench, overhead press, dumbbell shoulder press, barbell row, cable row, lat pulldown, chin-up, lunge, and push-up returned an image. Deadlift, Romanian deadlift, trap-bar deadlift, hip thrust, one-arm row, pull-up, Bulgarian split squat, plank, kettlebell swing, farmer’s walk, goblet squat, and face pulls have no file, so those stay on the stick position guide. Attribution stays on About.

## 2026-10-07 — The week comes from the goal, the days, and the frequency setting

Auto on a muscle or strength goal builds the twice-a-week week. Five days is upper (press then a pull), squat, push with no pull, pull with no press, then deadlift. Intermediate and advanced lifters with muscle as at least 40% of the goals get 16 hard sets for a muscle in the week. Beginners stay at 10. The first lift of a day keeps the entered baseline. A later slot uses a variation. Rest, guided handoff, and double progression are unchanged. A 12-rep target is not labeled AMRAP. A saved plan keeps its old days until setup is saved again.

## 2026-10-07 — Arm sets follow weekly volume, and body-type labels are not used

When building muscle is at least 40% of the goals, biceps, triceps, and the other small muscles listed in `smallMuscleVolume.ts` are planned to 10 direct sets in the week. That is the 10+ category in Schoenfeld, Ogborn, and Krieger 2017, the group with the largest mean size gain. When two exercises for that muscle are on the same day, one holds at most 6 of those sets. If the day only has one, the rest of that day's share stays on it. Ectomorph, mesomorph, and endomorph are not collected and do not change the plan. The ? screen leads with the written steps. The figure is a still position guide. Pull day no longer offers lateral raises. A saved plan keeps its old sets until setup is saved again.

## 2026-10-07 — Loads follow the lifts you entered, and a run has a clock

New plans use the squat, deadlift, bench, press, and row baselines for the rest of that pattern. A front squat is capped from the Gullett 2009 group means (69.2 kg front, 88.3 kg back), not from the advanced 140 kg knee row. A session keeps one multi-joint lift per pattern, so a front squat and an overhead squat are not written back to back. Calf raises, leg extensions, and leg curls use the small-muscle kilogram row. An unlogged carry is 15 kg per hand for 20 m. A run is 20 minutes in weeks 1–2 and 30 minutes in weeks 3–4, with Start, Pause, Walk, Run, and a heart-rate readout when Health Connect has one. Started sessions keep the sets already stored. The active plan does not change until setup is saved again.

## 2026-10-06 — Calorie unit and history visibility

Health Connect active energy was read from `energy.inCalories`, which is the kilocalorie value times 1,000, and stored in `training_sessions.summary.activeCaloriesKcal`. New reads use `inKilocalories`, or `inCalories / 1000` when that is the only field. The 29 September card still shows the stored 23195.7 until a phone rereads Health Connect. That row was not rewritten. History no longer hides a finished session because the wall clock is longer than 8 hours. A finished run stays even with no lifting sets. Those rows say "Closed after a long pause". An ended lifting session that logged nothing is still hidden. A successful exercise-session write shows "Saved to Health Connect" on the history card.

## 2026-10-06 — The empty run opens, and Save & close finished it

A run has no lifting exercises. The session view was holding a spinner whenever the current exercise was missing, so the run screen never appeared. It now treats that empty list as the session and shows the talk-test line. On the emulator, Save & close finished the denied run. The write landed online at 2026-10-06T07:15:55.764Z. Training then showed the running plan, Week 1, 5–11 Oct, with Next Session on today’s run and no in-progress banner. The guided foreground service was not running after that close. The talk-test notification had stayed in the tray because that immediate notification was never dismissed. Close now dismisses the same id the scheduler posts, `training-run-` plus the session id. History does not list this run: the saved duration is the wall clock since it started, about 701 minutes, and the history filter drops an ended session longer than 8 hours and an ended session with no sets. The running plan is still the active program. Calendar trigger scheduling was left as it is.

## 2026-10-05 — Strength session finished, then a denied run stayed on the spinner

Clear reminder notifications cleared saved reminders and left the guided service up. Dragon Flag set 2 was logged and the session was finished before the rest timer fired. The timer was cancelled and the service stopped. The summary was 20 sets and 8 of 9 exercises. Tuesday's weekly sets line was Chest 6, Back 56, Shoulders 37, Arms 39, Legs 32, Core 32. In-app 4-7-8 completed without starting the foreground service. Saving Running abandoned the previous strength program and created a new week of runs. Today's run was started with location denied. The same service returned as health-only, and the route was not recorded. The training screen then stayed on a spinner, so the run was not finished and strength was not restored.

## 2026-10-05 — Native client rebuilt, strength guidance checked on the phone

The debug client was rebuilt and installed over the retained session without clearing data. Version stayed 1.0.5 / versionCode 15. The generated foreground service is `health|location`. A resumed strength session used one service, id 92911, type `0x100`. Fine location is declared and was not granted. No running session was started. Barbell Curl set 1 was logged at 25kg × 12 through the existing set path. The in-app rest then showed set 2. The screen-off rest-end timer failed to load its bundle, and calendar notification triggers are not supported on this Android image. The session was minimized and was not ended. Recents did not dismiss the task. No watch check.

## 2026-10-05 — Roadmap leaves are finished

Rev 520. Every executable leaf is complete. N-0001 stays ready because it is a parent and its child N-0004 is rejected. N-0030 stays deferred. N-0031 stays split, and its three feature children are complete. No production chrome was started.

## 2026-10-05 — Deletion set closed on the retained sleep waiver

Rev 519. The operator accepted the emulator sleep gap because sleep already works on the retained account. That account still has 230 sleep sessions and 1 sleep preference row. Those rows were not deleted. N-0046, N-0047, N-0051, and N-0058 are complete. N-0030 stays deferred, N-0031 stays split, and N-0001 stays ready.

## 2026-10-05 — Throwaway wipe counted, sleep still unseeded

Rev 497. The deleted throwaway has no auth user, and all 29 user-keyed tables have zero orphan rows. Mood, one medication, and a strength session were created in the app before that delete. The result was the account-deleted alert and Login. Sleep was not written: this emulator had no Health Connect sleep session, and the client cannot insert `sleep_sessions`. N-0047 is blocked on BL-0011. N-0051 stays blocked on BL-0005. N-0046 and N-0058 stay in progress. The retained account is signed in, and the 1 October session is still in progress.

## 2026-10-05 — Ledger leaves closed except account deletion

Seq 320’s release run was aligned to the acquire run `R20260930B`, and status loaded. Rev 483. Every leaf is complete except the account-deletion set: N-0046, N-0047, N-0051, and N-0058. N-0030 stays deferred, N-0031 stays split, and N-0001 stays ready. Journeys that omit `required_for` were recorded `na`. N-0042 did not gain an installed location foreground type. No set was logged and the retained account was not deleted.

## 2026-10-05 — Week label stays on the dates while a later week loads

Dialog Minimize left the 1 October session in progress and showed the training week. The strip was Week 2, Oct 5 – Oct 11. Next showed Oct 12 – Oct 18 with a spinner and no week number, then Week 3 once the days arrived. It did not label that range Week 1. Prev put the strip back on Week 2. Resume, Start, and Preview were not used. No set was logged.

## 2026-10-05 — Guided service is foreground again on Home

The 1 October session is still Barbell Curl, set 1 of 2, exercise 8/9, 6 done, paused since 6:25:26 PM. Footer Minimize left that session open and returned to Home. One health foreground service, id 92911, type `0x100`, is foreground on Home again after the loader recovery had cleared it. The sleep card still says the recorded shortfall estimate is over six hours. No set was logged.

## 2026-10-05 — Notifications and Diagnostics, Home left open

Notifications shows the permission as Allowed, quiet hours not set, a 10-minute snooze, and 14 scheduled notifications. Re-check, system settings, and the medication refresh were not used. Diagnostics (dev) shows runtime 1.0.3, onboarding completed, badge count 0, and the same scheduled count of 14. Refresh and the guided trace viewer were not opened. Design Lab stayed closed. Home is open. The 1 October session was not opened. A services dump for the package returned nothing after the loader recovery, so the guided service was not reconfirmed on this boot.

## 2026-10-05 — Operator approved the review queue

The operator approved N-0007, N-0016, N-0018, N-0028, N-0032, and N-0058, accepted the installed 1.0.5 / versionCode 15 client, and waived the OEM 15-minute battery check on the emulator rest-in-idle evidence. No OEM measurement was taken. The public event help still has no quality-gate schema, so that gate stays blocked. Ledger status still returns `LEASE_NOT_OWNER`.

## 2026-10-05 — Insights on Home opens Analytics

The Insights node on the Home brain is the Analytics tab. That screen still says Coming soon. Home was opened again afterwards. The 1 October session was not opened.

## 2026-10-05 — Drawer surfaces, still signed in

An edge swipe opens the drawer. Mindfulness and Meditation were opened and left without starting a practice. Moments shows the past seven days, with sleep on 29 Sep, 30 Sep, and 1 Oct, and no mood or medication activity on any of those days. About reads v1.0.5. Integrations lists the Health Connect types and says resting heart rate, HRV, and total calories are not requested. Nothing was connected. Support lands on the Settings feedback section. Report was not sent. Data & Privacy shows the disclaimer. Delete account was not used. The installed package is still 1.0.5 / versionCode 15.

## 2026-10-05 — History and weeks 3 and 4

History keeps the 1 October session in progress and shows one finished session from 29 September. Week 3 and week 4 use the same five session types and a Saturday rest day. The strip was put back on week 2. Home still says the session is already started. Mark taken was not used.

## 2026-10-05 — Training setup was opened and exited

The week is Week 2, Oct 5 – Oct 11, with the 1 October session still in progress. Setup shows Strength selected, and Running and Hybrid. The experience chips are Beginner, Intermediate, and Advanced, with Advanced selected. Exit closed the screen. The program was not saved and the session was not ended. Training analytics was opened and closed; no exercise was selected.

## 2026-10-05 — Home shows the open session is already started

Minimizing the paused dialog returned to Home without ending the 1 October session. The tile says "Session in progress" / "This session is already started." The health foreground service stayed up on that Home screen. Accept, Adjust, and Not today were not used.

## 2026-10-05 — The old session stayed guided after a no-wipe reboot

Adb was offline while the emulator process was still up. The AVD was started again with Swiftshader, no snapshot load, and no data wipe. Signed-in Home loaded through `192.168.101.253:8083`. Training still shows the 1 October Barbell Curl set, paused, and one health foreground service (id 92911) stayed up after a trip to Home and back. No set was logged.

## 2026-10-05 — Opening the app keeps an old unended session's guidance

The foreground clearer used a 12-hour cutoff and the newest 10 sessions. An unended session older than that was treated as finished, and the guided service was stopped. The decision is now `started_at` present and `ended_at` empty, with no age cutoff. A failed lookup does not clear guidance.

## 2026-10-04 — Large text on the current sleep and mood cards

Font scale 1.3 keeps the category lines Sleep and Mood. The Home and Sleep cards both use the shortfall estimate. Mood uses the context line, and Show me was not used. Settings opened far enough to show the clear-reminder label, which was not pressed. Log out was not pressed. Font scale is set back to 1.0.

## 2026-10-04 — Recents, Doze, and a measured cold start

The working bundle path is Metro on 8084 behind the dechunking proxy on 8083. The host Wi-Fi address is `192.168.101.253`. Signed-in Home loaded through that address. The 1 October session is still Barbell Curl set 1. Resume, Home, and recents left it in progress, and one health foreground service stayed up through forced deep idle. A day preview is blocked by the in-progress alert; Cancel was tapped. Cold start reached Home between 44 and 62 seconds, after a 7127 ms activity time, with the existing notification grant inspected and no permission request. The Vyvanse row expands to "Catalogue reference (not reviewed)". No set and no dose were logged.

## 2026-10-03 — Home rendered through the LAN proxy, then the emulator system server died

Metro listens on 8084. A proxy on 8083 (and 8081) turns Metro's chunked multipart bundle into one Content-Length body. The emulator's `10.0.2.2` path and `adb reverse` still do not deliver that body. The host Wi-Fi address does. Signed-in Home appeared, including the sleep shortfall card, and the UI thread then stayed inside "Reclaim isn't responding". Wait did not dismiss it. The emulator lost its activity service and was started again with Swiftshader, without wiping data. The new process is on the load-error screen under the same dialog. The 1 October session was not opened and no set was logged.

## 2026-10-03 — Reclaim left open, product UI did not load

The dev client was started and not closed. `MainActivity` came up cold in 4322 ms and stayed white. A proxy in front of Metro can hand the guest an intact Content-Length bundle, including for a multipart Accept header. This activity’s first fetch was `GET /` and was still chunked. Later Reload and a bundle-location change to port 8082 did not issue another fetch. The 1 October session was not opened and no set was logged.

## 2026-10-02 — Mood and Sleep cards read, bundle path stalled

A process restart reached Home without the profile gate, so the underscore onboard key did save. Mood shows `mood_fallback` (category Mood). Sleep shows the local 7-day average card, not the shortfall insight, over a 7h 16m night. "Show me" was not tapped and no record was written. The emulator cannot load the next bundle: adb reverse returns no payload, and the NAT path corrupts chunked multipart (`0xd` where a chunk size was expected). A Content-Length body from the host is intact. A trial that stripped the multipart header inside Metro stopped the packager from answering and was reverted.

## 2026-10-02 — Onboarding flag can be stored, reminder labels are on screen

The local onboard key included a colon. SecureStore rejects that character, so the read and the write both threw and a cold start with a slow profile check stayed on "Still here." The key now uses an underscore. Try again reached the profile and the log recorded the local flag as set. Settings shows "Clear reminder notifications" on the Notifications card and again on Med reminders. Those buttons were not pressed. Log out was not pressed. No dose was logged.

## 2026-10-02 — Session footer, stale dialog, and the sleep card on screen

A Guided week-4 push was started from the pinned Start session button and deleted with no set logged. The sticky footer sits above the 3-button bar, and scrolling puts Done and Skip set above Minimize. One health foreground service stayed up across Home and came back on the same set. An older session from 1 October is still in progress. Its stale dialog shows Paused, and Resume starts a short clock. That session was minimized and left in place. Home's daily signal is the sleep-shortfall card: category Sleep, copy matching the static insight, and an "Associated with sleep" chip. Settings did not render; it showed a network-request snackbar. Animator scales were restored to 1. Navigation stayed on the three-button bar.

## 2026-10-02 — Handover is keep walking

`docs/eif/RESUME.md` is the start prompt. The operator wants the remaining nodes done without a pause between them. The stop list is native rebuild, wiping data, the missing public gate schema, N-0030, a throwaway mailbox, the phone battery check, and re-applying the live SQL that already landed.

## 2026-10-02 — Weeks 3 and 4 repeat the same five sessions

Week 3 is Oct 12–18 and week 4 is Oct 19–25. Both show push, pull, quad legs, upper, posterior-chain legs, and a Saturday rest, with the same chips as the earlier weeks. No session was started. The week strip can flash “Week 1” while those days are still loading, because the fallback counted from today. The label now waits for the loaded `week_index`.

## 2026-10-02 — Run tables applied with a text session link

`run_sessions.training_session_id` is text because `training_sessions.id` is text and the app stores `session_<millis>`. The new run-session and route-point ids are uuid. Insert and update policies require the linked training session, or the linked run session, to belong to the same user. The three existing training sessions were not rewritten. `delete-account` was not deployed, and the installed debug client was not rebuilt.

## 2026-10-02 — Live catalog, app_logs owner reads, run-route type mismatch

Outbound Postgres to the Supabase pooler times out on this network. The Management API can run SQL. `moddatetime` remains in `public` because `profiles` updates call it; the trigger was not changed. Anonymous SELECT on `app_logs` is closed. The owner-only authenticated policies remain, and the rollback probe passed with no leftover synthetic rows. The run-route migration did not apply: it declares `training_session_id` as uuid, and the live `training_sessions.id` column is text. None of the three stored session ids are uuid-shaped. Those run tables were not created.

## 2026-10-02 — Existing medications hide the empty-state coach

The retained account's Medications screen lists four medications and does not show the first-medication coach. No dose was logged. The coach-on-an-empty-account check still needs a throwaway account.

## 2026-10-02 — Same five templates, debug client confirmed

Week 2 repeats week 1: push, pull, quad legs, upper, posterior legs, then a rest day. Pull's ninth exercise is Farmer's Walk. Glute-ham raise, bench dips, and muscle-ups are not scheduled. The running client is 1.0.5 / versionCode 15 and debuggable. Signed-in Home, Training, Analytics, and Settings are on that client. No session was started and log out was not tapped.

## 2026-10-02 — Week figures and the profile gate

The profile gate was the emulator failing to resolve names. On this Wi-Fi the host resolver is 192.168.95.52. Launching the emulator with `-dns-server 8.8.8.8` leaves `google.com` unknown. Without that flag, names resolve and Supabase port 443 connects. ICMP to public addresses can still be lost. Try again then reached signed-in Home. The stock emulator host `10.0.2.2:8081` still corrupts the multipart bundle. The app loaded through `adb reverse` to `127.0.0.1:8081`. Tuesday Pull and Friday posterior-chain legs do not include glute-ham raise, bench dips, or muscle-ups, and neither do the three days already opened. No session was started.

## 2026-10-01 — Farmer's Walk figure

Wednesday legs includes Farmer's Walk. Its details sheet says Core • Carry and shows an upright standing figure, with the catalogue carry cues. Upper and Monday push do not include glute-ham raise, bench dips, or muscle-ups. The pinned Start session button covers the lower exercise rows, so the ? has to be scrolled above it. A later back left the app. No session was started.

## 2026-10-01 — Gesture Home scored

Signed-in Home settled under gesture navigation. On this API 36 image, `navigation_mode` 2 does not switch the bar while the three-button overlay stays enabled. The gestural overlay does. The activity reloaded through Checking sign-in and the profile gate, then Home returned. The tab row ends at the navigation bar (63px). The labels sit 12px above the gesture pill. The bottom 9px of those labels fall inside the mandatory gesture region, which starts 21px above the bar. Navigation was restored to 3-button and Home settled again. No session was started.

## 2026-10-01 — Emulator open restored

Signed-in Home is on screen again. React Native was sending the dev client to `10.0.2.2` on this emulator. The app preference `debug_http_host` is `127.0.0.1:8081`, and `adb reverse` carries that port. Metro served the cached bundle. `navigation_mode` stayed 0. No session was started. `npm start` now runs `scripts/prepare-android-metro.js` first.

## 2026-10-01 — Gesture Home still not scored

The watch-mode Metro accepted a connection and did no work, so it was replaced with a CI Metro (`CI=1`, reloads disabled) on port 8081. A host request compiled the Android bundle (3534 modules, 69103ms). The dev client still times out while reading response headers, and its websocket log names `ws://10.0.2.2:8081`. Cold start shows "Reclaim isn't responding"; Wait keeps the process, and a missed Wait is killed as a background ANR. `anr_show_background` is 1 on the emulator. Gesture navigation was not switched. `navigation_mode` stayed 0. No session was started and no live query was sent.

## 2026-10-01 — Gesture Home was not switched

adb was restarted after it stopped answering. Metro had exited. A localhost Metro is listening again and reverse is listed. Reclaim showed the splash once, then the process was gone and the launcher was in front. No crash buffer entry. Metro logged no bundle request. Gesture navigation was not switched. `navigation_mode` stayed 0. No session was started and no live query was sent.

## 2026-10-01 — Home loaded through adb reverse

GlobalProtect stays off. The emulator route `10.0.2.2:8081` answers Metro and then drops bytes in the JS bundle, which leaves the dev client on a white screen. `adb reverse tcp:8081 tcp:8081` plus `http://127.0.0.1:8081` delivered an intact bundle. Signed-in Home settled. `navigation_mode` stayed 0. No session was started and no live query was sent. `npm start` is `expo start --dev-client --localhost`.

## 2026-10-01 — Metro reload stayed on the loading bar

The dev launcher showed System UI isn't responding. Wait was tapped. The first
open of `10.0.2.2:8081` was a socket timeout. Opening `127.0.0.1:8081` loaded
the bundle as far as Couldn't confirm your profile. Try again was tapped, and
the emulator process was then replaced. After that, `/status` on
`10.0.2.2:8081` still returned packager-status:running, and an adb reverse
probe of `127.0.0.1:8081` returned empty. A fresh open stayed on Loading from
10.0.2.2:8081. Metro was idle and three sockets stayed established. Gesture
navigation was not switched. `navigation_mode` stayed 0. No session was
started and no live query was sent.

## 2026-10-01 — Emulator outbound traffic blocked gesture Home

emulator-5554 was not attached at the start of the pass. The earlier Metro
process was still listening on port 8081. A host-GPU boot died with
`VK_ERROR_DEVICE_LOST`. A Swiftshader boot loaded the bundle from
`10.0.2.2:8081`. The signed-in gate stayed on "Couldn't confirm your
profile" because the emulator resolved names and then dropped ICMP and HTTP.
Gesture navigation was not switched. `navigation_mode` stayed 0. No session
was started and no live query was sent.

## 2026-10-01 — Start prompt replaced

`docs/eif/RESUME.md` now points at HEAD `a601651`. The 2026-09-29 text that
sent the next session to N-0020 is no longer the start prompt. Ledger status
still returns `LEASE_NOT_OWNER: R20260930C`.

## 2026-10-01 — Sleep, Mindfulness, and Meditation clear the 3-button bar

Sleep, Mindfulness, and Meditation were opened on emulator-5554 in 3-button
mode. Sleep's last card is Connect and sync, and it sits above the system
buttons. Mindfulness ends on Jump to Mood above those buttons. Meditation
history ends on No sessions yet above those buttons. No session, reminder,
or meditation was started. Gesture navigation was not switched.

## 2026-10-01 — Rest-complete cue posted during deep idle

One Dumbbell Shoulder Press set was logged on emulator-5554. The rest card
showed 2:02. The screen was turned off and the device was forced into deep
idle. While deep state was still IDLE, the notification list contained
"Rest complete" for the next set, with Done, Skip, and Edit, and the ongoing
training notification was still there. The same health foreground service
stayed up through that window. After idle was cleared and the screen woke,
the session showed set 2 and the service was no longer listed. The session
was deleted. Training showed Next Session / Start. This was not an OEM phone.
The authorized app_logs apply was stopped after 75 seconds. It was not
repeated, and the live policy is unchanged.

## 2026-10-01 — Guided foreground service stayed up in deep idle

A guided Upper session on emulator-5554 started one foreground service,
`ReclaimSessionForegroundService`, type health. With the screen off and the
device forced into deep idle, that service stayed in the foreground. No set
was logged. The session was deleted and Training showed Next Session again.
The rest-end cue was not waited for, and this was not an OEM phone.

## 2026-10-01 — Signed-in screens clear the 3-button bar

Analytics, Settings, Mood, and Medications were opened on emulator-5554 with
3-button navigation. The tab bar sits above the system buttons. Settings,
Mood history, and Medications, scrolled to the end, keep their last controls
above that bar. The medication history sheet does too. The drawer’s About row
clears the bar when the drawer is scrolled to the end. Sleep, Mindfulness, and
Meditation were not opened. The live app_logs migration timed out again and
was not applied.

## 2026-10-01 — moddatetime unread; app_logs recipe closed in source

The public `moddatetime` warning was not assessed. One linked catalog query
did not return within 90 seconds and was stopped. No trigger was changed.
The app_logs checked-in SELECT recipe no longer allows `auth.uid() IS NULL`.
The live policy is unchanged until `20261001160000_app_logs_owner_select.sql`
is applied on its own. `db push` would also apply the unapplied run-route
migration, so that command stays unused. Anonymous inserts stay in the recipe.
Release stays blocked on the live read.

## 2026-10-01 — Emulator showed the Home session line and the sleep chip

emulator-5554 booted. The first open timed out on the computer's network
address. Metro was reversed to `127.0.0.1:8081` and the current bundle loaded.
Signed in. Home's training tile reads "Upper day" and "Week 1 of 4. Today's
plan is Upper (Shoulders/Arms)." Why this? on the sleep shortfall shows
"Associated with sleep". The debug manifest for this install is still
foreground service type `health`, so the run location type was not in the
build. Shots stay under `.eif/audit/` and are not committed.

## 2026-10-01 — The standard test command uses a 30-second budget (N-0052)

`npm test -- --reporter=verbose` from `app/` is the full harness. `vitest.config.ts`
sets `testTimeout` to 30 seconds because a cold sqlite import on this Windows host
takes longer than Vitest's 5-second default. The script is still `vitest run`, so
CI uses the same budget. No test file was removed and no assertion was weakened.
The pool stays threads, files stay serial, and no worker cap was added. The mood
import test that sets its own 20-second budget was left as it is. The standard
command passed 169 files / 1040 tests in 369.29s and the process exited.

## 2026-10-01 — Home names why today's session is on the plan (N-0033)

The training tile and the Home workout action say which stored week and which
stored day this is. A run day says the plan is a run. A hybrid day adds that a
run is also on that day, read from the stored plan. An open session says it is
already started. A finished session says it is finished. A program with no day
today says no session is on today's plan. The sentence does not explain
physiology, and it does not rebuild the plan. Production chrome stays as it is.
The screen was not rendered. The emulator is down.

## 2026-09-30 — Association chips name sleep, mood, and the session (N-0035)

Opening **Why this?** on an insight shows chips for sleep, mood, and a training
session when those signals are part of the suggestion. The labels are
"Associated with sleep", "Associated with mood", and "Associated with a
training session". Nerd mode is not required. Receptor names are not the chip.
The glossary descriptions use "associated with" and do not say that a signal
causes an outcome. Rule conditions, stored tags, and routes are unchanged.
The chips were not rendered. The emulator is down.

## 2026-09-30 — Technique figures follow the catalog movement (N-0034)

The stick figure in exercise details uses the exercise's first movement intent.
A name guess is only the fallback when that intent is missing. The previous
resolver let "row", "raise", "bench", and "dip" override the catalog, and it
reordered secondary intents ahead of the primary one. That drew a lateral raise
for a glute-ham raise, a plank for a carry, a bench press for a bench dip, and
an overhead press for a muscle-up. Set completion, planned sets, and the
notification Done path are unchanged. The figure is still one pose per movement
intent, not a separate drawing per exercise. The emulator was down, so the
details screen was not rendered.

## 2026-09-30 — Tab screens use the live bottom inset (N-0008)

Scroll clearance above the tab bar is `reclaimLiveTabBarScrollInset`: tab body
64, plus the live system inset, plus 16. Gesture navigation and 3-button
navigation no longer share the 140 fudge. Dashboard, Settings, Training,
Meds, Mood, Sleep, Mindfulness, Meditation, Integrations, Notifications,
Data & Privacy, About, Training analytics, Signal graph, and Evidence notes
use that hook. The meds history sheet pads by the live inset plus 16. Auth
scroll padding includes the same bottom inset so the form clears the system
nav. The training session scroll clears the absolute footer once. The footer
already includes the system inset, so the old 140 is not added again. Both
navigation modes still need an emulator pass.

## 2026-09-30 — Wear OS companion stays a proposal (N-0043)

No watch module was added. The phone notification mirror is the watch path:
guided Done and the run cue can show on a paired watch, and opening the phone
must not cancel that guidance. `WearablesDeliveryService` is still a stub and
returns no cards. A live Wear workout UI is not Health Connect's after-the-fact
exercise write. A later build would keep the phone as the owner of the session,
the one foreground service, and the route. A separate Wear app, Play Wear
track, and watch location are not in this cycle. Resting heart rate and heart-rate
variability stay out.

## 2026-09-30 — A run uses the one health foreground service with location (N-0042)

The guided-session service stays one service. Its manifest type is `health|location`.
`startForeground` adds the location type only when the session is a run.
Strength, mindfulness, and meditation stay health-only. Fine location is
requested when a run starts and it is not already granted. A denied prompt
still opens the run, and the route is not recorded. GPS updates live inside
that same service. The cue is a `TRAINING_RUN` intent (`training_run:{sessionId}`)
through `setIntent` and reconcile. It has no set-Done action, so an empty run
is not finished by the strength Done handler. Finish writes Health Connect
exercise type 56 (running) and an `exerciseRoute` from stored points. Strength
stays type 70 with no route. `run_homes`, `run_sessions`, and `run_routes` are
the route tables, with RLS on `user_id`. Points inside 200 m of a saved home
are not inserted. 200 m is a privacy radius, not a training-load number.
No saved home means the track is stored unchanged. Save home is an explicit
control on the run session. The migration file is
`app/supabase/migrations/20260930140000_run_routes.sql`. It was not applied:
the Supabase CLI reached project `bgtosdgrvjwlpqxqjvdf` and then timed out
connecting to the pooler. Do not deploy the updated `delete-account` function
until that migration is applied. After it lands, those three tables are
required delete targets. Device GPS, GPX playback, the run screen, Play
declaration, the FGS demo, and Data Safety are queued. No pace, zone, or
minute table was added.

## 2026-09-30 — Training mode is strength, running, or hybrid (N-0040)

Mode is stored on the existing profile JSON: `constraints.trainingMode` and
`profile_snapshot.trainingMode`. A running goal label (`5k`, `10k`, or
`custom`) and an optional typed kilometre value live on the same JSON. No new
column. Missing or unknown mode is strength, and that plan matches the previous
strength split. Running days are template `run` with empty lifting intents.
The session builder returns no exercises and duration 0, because
`RUNNING_DESIGN.md` does not define a minute table. Hybrid keeps the strength
split and marks `scheduledRun` only on push, pull, and upper days. A run is
not placed inside a leg, lower, or full-body session, and a full-body week
has no run day. Saving setup still abandons the active program and builds a
new plan, so a mode change does not rewrite a started session. Strength setup
does not ask for location. Running skips equipment, constraints, and baselines.

## 2026-09-30 — Running design cites sources and does not invent a minute table (N-0041)

`docs/training/RUNNING_DESIGN.md` is the citation home for running and hybrid
claims. Progression is minutes of run and walk, not pace (Garber et al. 2011,
PMID 21694556, as a population guideline, not a session template). Intensity
is the talk test (Foster et al. 2008, PMID 18277826). Goals are 5 km, 10 km,
or a chosen distance, with no finish time. Hybrid runs stay off leg-strength
days because running plus lifting is associated with smaller strength and
hypertrophy gains than lifting alone (Wilson et al. 2012, PMID 22002517).
The running deload minute cut is not defined. The lift deload is not applied
to running minutes. No commercial plan was copied.

## 2026-09-30 — Session calories are re-read with provenance (N-0039)

A finished session stores Health Connect active calories for the session window,
with `energySource`, `energyReadAt`, and `energyWindow`. The finish path used
to read that window once. It now reads again about a minute later, and again
when training history is open while `energyRereadPending` is set, until 30
minutes after the end. A later read replaces the stored total only when it is
greater, or when no positive total was stored. A smaller or empty later read
does not wipe a larger one. Active-calorie records are time intervals, so the
total is not split onto sets. The 60-second and 30-minute waits are time for a
late Health Connect ingest. They are not training-load constants. A worn-watch
check was not run.

## 2026-09-30 — Session volume caps are a harness assertion (N-0024)

The 100-scenario volume harness fails if a new-plan session exceeds the written
caps: 25 primary, 15 accessory, 10 isolation, or 120 sets in that session.
It still does not assert a sets/muscle/week band. CI unit tests on `main`,
`reclaim/canonical-recovery-clean`, and `fix/training-confident-ux` run
`npm test` from `app/`. That script is `vitest run`. A GitHub Actions run was
not watched from this machine.

## 2026-09-30 — Week index is recorded; sets, load, and RIR are not waved (N-0023)

A new program-day session records planner week 1–4 on `SessionPlan.weekIndex`.
Any other value is omitted. Week 1 and week 4 of the same new build keep the
same exercises, set counts, target reps, suggested weights, and rest. The
routine audit's week-multiplier sentence is an example, and it defines no RIR
targets. `rules.v1.json` has neither key, so neither was added. A two-hold
deload stays a 10% step-rounded load with increment 0. That deload weight is
the suggested load. The increase step is not added on top. Started and guided
planned sets stay frozen. This does not make the routine scientifically correct.

## 2026-09-29 — Weekly volume caps and the fractional set count (N-0011)

New session builds read `rules.v1.json` `volumeCaps`: 25 primary, 15 accessory,
and 10 isolation planned sets in that session, and 120 planned sets in total.
Those keys are exercise priorities, not muscles. There is still no accepted
sets/muscle/week band. The audit's 10–20 sentence stays an example. A new plan
counts fractional muscle sets as 1.0 per primary tag and 0.5 per secondary tag.
That count does not cut volume. Measured sessions were already inside the
written caps, so the 100-scenario baseline did not move. Started and guided
planned sets stay frozen. Week role totals can exceed 25 and 10; that week
scope is not in the rules, so it was not applied.

## 2026-09-29 — Experience level and per-exercise load ceilings (N-0022)

Experience is a field on the existing profile JSON, not a new column.
`constraints.experienceLevel` and `profile_snapshot.experienceLevel` store
beginner, intermediate, or advanced. A missing or unknown value resolves to
beginner on a new session build. Setup shows those three chips. A suggested
load is capped at that exercise's Epley working weight only when that exercise
has its own 1RM. Bodyweight stays 0. Exercises without a 1RM keep the previous
default. Started and guided planned sets stay frozen. The volume harness now
measures the beginner default: weeks 1–4 are still copies, the seed is still
18 lifts, and accessories can still occupy compound slots. Shorter beginner
sessions brought estimated duration over 60 minutes from 28/100 scenarios to
0/100. That is a measurement, not a claim that the routine is scientifically
correct.

## 2026-09-29 — One program-day session builder (N-0021)

Product code builds a session from a program day through `buildProgramDaySession`.
That function delegates to the existing engine builder. Weeks 1–4, the missing
weekly set budget, accessory-in-compound slots, and the 18-lift progression
seed are unchanged. A started session, and a guided session that already has
items, keep the planned sets written at start. A new unstarted build can take
a new plan. Default full Vitest was 988/990 with two 5-second sqlite timeouts.
The 30-second retry passed 158 files / 990 tests. Gym notes from the
2026-09-29 production APK are observations in
`docs/eif/baseline/GYM_20260929_PRODUCTION_APK.md`.

## 2026-09-29 — Muscle taxonomy for the weekly sets line (N-0020)

The weekly sets line buckets primary tags through `muscleTaxonomy.ts`.
Catalogue strings and the isolation-bump keys are unchanged. `core` and the
other previously dropped regional tags now land in Chest, Back, Shoulders,
Arms, Legs, or Core. `cardiovascular` and `full_body` stay out of those six
labels. Unknown catalogue tags fail the taxonomy test. The line still adds one
count per primary tag. The session-preview line was not captured on device.

## 2026-09-29 — Rest-end timer identity (N-0066)

A rest-end timer promotes `deliverNow` only when the timed intent is still the
snapshot taken before the session read. A replacement or a clear during that
read is left alone, and a closed session is not promoted. The now-slot dismiss,
in the timer and in the timed-receive listener, runs only when that slot is
still the prompt captured before the await. Scheduled cancellation stays in
the reconciler. Set completion and the one health foreground service are
unchanged. Default full Vitest passed 156 files / 979 tests. The device check
was not run, so this is not a completed guided, watch, or lock-screen proof.

## 2026-09-29 — Notification cancellation authority (N-0059)

Scheduled notification create and cancel now go through NotificationScheduler
only. Medication and reminder clears edit intents and reconcile. Open training,
mindfulness, and meditation guidance intents are kept. The cancel-all OS call
is gone. Presented-tile dismiss remains, and N-0066 still has to bind rest-end
dismiss to the current prompt. Device cancellation was not run. Default full
Vitest was 967/970 with three 5-second sqlite timeouts (N-0052). Those three
files passed alone, and a 30-second full retry passed 154 files / 970 tests.

## 2026-09-29 — Stuck dev-client launch

A white "Bundling 100%" screen after the N-0061 debug install cleared when
Reclaim was fully closed, its emulator process ended, and the app reopened.
Metro was already running. Do that before reinstalling, clearing data, or
changing the network setup.

## 2026-09-29 — One health session foreground service (N-0061)

Guided training, mindfulness and meditation now share one app-owned
HeadlessJsTaskService, type health. The prohibited background-actions package
is removed. The same open session is not restarted, and closing the phone UI
does not stop the service. Set completion is unchanged. The debug APK was
installed on emulator-5554 without clearing data. Guided, rest, Done, Doze and
Wear behaviour are still unproven, so N-0017 and N-0042 are not compliant.
Full Vitest passed 153 files / 965 tests on the default timeout.

## 2026-09-29 — Neutral insight category headings (N-0067)

Insight cards display domain labels instead of title-cased internal tags.
Sleep, Breathing and Mood replace Serotonin, Vagal and Dopamine headings.
Rule data, action routes and telemetry source tags are unchanged. Chemistry
chips stay on the N-0035 surface. Default full Vitest still has one 5-second
timeout (N-0052); the 30-second retry passed 151 files / 959 tests. No device
or Metro was attached, so rendered acceptance is queued. The therapist-export
insight pill still prints the raw tag and was left for a later node.

## 2026-09-28 — Insight-copy audit and continuation checkpoint (N-0065)

Reviewed 89 static insights and revised 242 text fields across 84 records. Rules,
thresholds, identifiers and action routes remain identical. Observations now refer
to actual logs instead of inferred brain chemistry, treatment effects or readiness;
medication prompts do not choose dose timing. N-0067 owns still-unsafe category
headings derived from internal tags. Rendered review is pending: no attached ADB
device or reachable Metro in bounded checks; no recovery loop attempted.

Gate details (including default-run timeouts, not hidden by retry) live in
docs/eif/baseline/N0065_INSIGHT_COPY_REVIEW.md. The interim whole-programme account
is docs/eif/CHECKPOINT_REVIEW.md; optional Cursor catch-up is HANDOFF_CURSOR.md in
the same directory. Neither is release approval. No version bump or final build.

## 2026-09-28 — Notification intent races (N-0060)

Store operations now serialize within the JS runtime; delivery acknowledgement is
conditional on prompt revision and awaited by the reconciler. Timed receive checks
delivery identity. Full 150 files / 953 tests pass, types 0, audit 27/27. Native
delivery and whole watch-alive compliance remain unverified. N-0066 charters the
separate stale rest-timer promotion/dismissal race; N-0059/N-0061 remain open.

## 2026-09-28 — Medication coach state truth (N-0064)

First-medication coaching now requires an undismissed, successfully loaded empty
list. It is absent for existing medications, loading/refetching and read errors.
No medication/dose writes or reminder changes. Full 149 files / 941 tests pass;
types 0 and audit 27/27. AVD after evidence and final approval remain queued.

## 2026-09-28 — Mood save outcome and drafts (N-0062)

Successful check-in persistence is now separate from failed summary refreshes.
Only an unchanged submitted note is cleared; edits made during saving survive.
The canonical writer and synchronous duplicate guard remain. Rendered deferred
tests pass; full 148 files / 930 tests, types 0, audit 27/27. No AVD or Metro is
available in the bounded check; final visual/journey acceptance remains queued.

## 2026-09-28 — Audit and resume hygiene (N-0029)

The training dual-path audit is pinned to LF and fails closed on search/tool errors.
Git Bash 27/27, typecheck 0, full 147 files / 923 tests pass. The legacy System32
Bash acceptance cannot pass while WSL lacks rg; it remains queued, not waived.
AGENTS and RESUME now reflect the canonical Expo recovery and recorded deployment.
No app code or runtime environment changed. Continue wave-2 findings at N-0062.

## 2026-09-28 — Association copy pass (N-0028)

Mood now labels parallel context Related patterns. Targeted insight, glossary,
catalogue and calendar-hint wording avoids affirmative causation; the missed-dose
insight no longer advises restarting a medication schedule. All 89 rule contracts
and catalogue metadata remain unchanged. Broader unsupported health assertions are
chartered as N-0065. Full 923/923, types 0, dual-path 27/27. AVD/Metro unavailable;
visual review remains queued, with no restart or reinstall attempted.

## 2026-09-28 — U5 Sentry event names (N-0027)

Resumed the preserved R20260922B work. Settings preference writes and local wind-down
assignment/completion writes now emit closed `reclaim.u5.experiment.*.v1` event names
after successful persistence. New properties contain only enabled/duration/count state;
global Sentry scope remains unchanged. Delivery is best effort and disabled by the
existing development configuration. Focused 7/7, full 147 files / 923 tests, types 0,
dual-path audit 27/27. Live receipt and product journeys are not inferred from unit tests.

## 2026-09-22 — Canonical Expo runtime recovered after explicit bundle action

In the retained `npm run android` session, the initial automatic launch timed out/ANRed,
then Expo terminal `a` triggered Android bundling and Reclaim opened. ADB independently
confirmed a booted emulator, 1.0.5/vc15 PID, focused MainActivity, running Metro, rendered
Home, and responsive Settings navigation. The environment is usable for retained-session
journeys; the remaining observed limitation is unreliable initial launch sequencing and
timing. No persistent multipart, networking, native-build, or product root cause is
claimed. Do not restart/reinstall while this session remains healthy. N-0056 ledger
closure still waits on N-0053's missing blocker-resolution operation; N-0026 still needs
actual-product TTF rather than development-launcher timing.

## 2026-09-22 — Notification permission removed from first render (N-0026)

The startup shell now renders before notification housekeeping. Cold startup and the
mounted notification hook only inspect the existing OS grant; permission requests remain
behind explicit feature actions. Startup reconciliation remains single-path in the
mounted hook after notification categories are ready. Focused test, types, full 145-file
/ 918-test suite, dual-path 27/27, and catalogue 357/0 pass at `da07c8b`. The required
ADB product-render timing is not complete: the canonical Expo path currently reaches a
blank MainActivity and OkHttp rejects Metro's multipart response as malformed. BL-0010
records the operator reset; do not reuse the 6679 ms development-launcher timing as
product TTF and do not return to the historical APK path.

## 2026-09-21 — Explicit medication content-review tier (N-0032)

Catalogue matching no longer enables curated mode without complete explicit review metadata. Unreviewed references are labeled separately on profile and education surfaces; PRN remains independent. Governance fails malformed/future review records. All 357 existing rows/content remain unchanged and unreviewed; no reviewer provenance or clinical copy was invented. Full suite 145 files / 918 tests, types, dual-path, catalogue and wrapper pass; AVD review remains queued. Metadata validation is not clinical certification or independent authentication of review evidence. Policy: docs/meds/CATALOG_REVIEW_POLICY.md. Resume N-0026; live app_logs exposure N-0063 and guided transport contradiction N-0061 remain release blockers.

## 2026-09-21 — Live RLS assessment finds anonymous app-log reads (N-0019 → N-0063)

Read-only linked catalog metadata confirms sleep_sessions has two owner-only ALL policies. app_logs has anon SELECT permission and a PUBLIC permissive SELECT policy allowing auth.uid() IS NULL, so newer owner-only policies do not close anonymous reads. The unsafe recipe also exists in SUPABASE_MISSING_TABLES.sql. No real log rows read, no migration applied, no breach asserted. N-0063 is chartered as a release blocker requiring authorized live correction and synthetic role probes. Observed sleep policy SQL and repeatable metadata query are checked in; full 143 files / 906 tests and other source gates pass. Continue N-0032; prior zero advisor ERROR is not a security sign-off.

## 2026-09-21 — Mood Save ignores concurrent presses (N-0018)

MoodScreen retains createMoodCheckin as its writer. A guarded button takes a synchronous ref lock before awaiting the existing save callback, exposing disabled/loading/busy state until completion and releasing on failure for retry. Focused rendered component tests 4/4; full 142 files / 904 tests, types, dual-path, catalogue and wrapper checks pass. AVD remains N-0056-blocked; visual review queued. N-0062 is chartered for distinct post-save refresh-error wording and new-draft preservation. N-0017 transport contradiction is documented at f5bf5dc / EV-0027, with corrective N-0061; continue independent N-0019 without rediscovery.

## 2026-09-21 — Account deletion identity boundary (N-0058)

Deletion now binds the confirmed account to a validated captured JWT and checks response userId. A short-lived privacy-operation lease guards serialized auth storage and hides navigation until cleanup ends; data-only reset shares exclusion. A newer persisted identity is preserved, while only the server-deleted ID is tombstoned. Deferred and real-SDK races pass; full suite 141 files / 900 tests, types, 27/27 dual-path, catalogue and 14/14 wrapper checks pass. N-0051 source re-review is recorded, but live wipe/visual verification remains N-0056-blocked. Preparing wave 2 exposed native cancellation and intent-write races (N-0059/N-0060), plus the actual guided background-actions transport contradicting invariant 5; that contradiction must be chartered before N-0017 proceeds. No final release or programme-complete claim.

## 2026-09-21 — Combined Stage 1 review finds account-switch race (N-0051 → N-0058)

Re-reviewed combined source diff 4962b3f..67ebba9. Security migrations and real SQL probes pass; advisors re-run at zero ERROR / two WARNs. Full rerun 140 files / 884 tests PASS; typecheck, dual-path, catalogue, wrapper 14/14 and live snapshot check pass. Review found deletion's user lookup and current-token invocation are not identity-bound, and shared cleanup can erase a newer session. N-0058 is chartered as the next source node and release blocker, with deterministic race acceptance criteria. N-0051 stays unclosed; live wipe N-0047 is AVD-blocked. RESUME/PROGRESS point directly to N-0058 without rediscovery. No final build or programme-complete claim.

## 2026-09-21 — Search paths pinned; security advisors zero ERROR (N-0050)

CLI migration pins pg_catalog, public, pg_temp on the four flagged functions without changing bodies or prior grants. Pre/post rollback SQL proves timestamp and sleep-duration triggers work and incompatible temporary training tables cannot shadow the integrity report. Live proconfig/grants verified. Full suite 140 files / 884 tests PASS; other gates green. Advisors now zero ERROR; remaining WARNs are moddatetime in public (N-0057) and leaked-password dashboard protection. Stage 1 combined review is next; AVD deletion and EIF gate-contract blockers remain unresolved.

## 2026-09-21 — Administrative function grants restricted (N-0049)

CLI migration revokes PUBLIC/anon/authenticated EXECUTE on handle_new_user and verify_training_user_integrity, preserving service_role. No app RPC callers found. Rollback probes before/after prove both client roles denied and signup profile trigger still works; live metadata confirms effective grants. Function bodies unchanged. Full harness 139 files / 882 tests PASS; other source gates green. Next N-0050 pin four search paths.

## 2026-09-21 — Program views now respect caller RLS (N-0048)

Applied the two security_invoker options via a scoped CLI migration without replacing view definitions or widening policies. Live rollback-only fixtures prove both authenticated users see their own aggregates and cannot read each other's rows, before and after application. Fixtures fully rolled back. Current source has no direct view callers. Full harness 138 files / 880 tests PASS; typecheck, dual-path and catalogue green. Next N-0049 restrict function EXECUTE. Migration files are applied individually via CLI db query; legacy migration history has not been baselined or bulk-pushed.

## 2026-09-21 — Fail-closed server deletion deployed (N-0055)

Required snapshot tables (including vitals_daily) can no longer be silently skipped. Only absent future run_sessions/run_routes with structured 42P01/PGRST205 codes are optional. Missing columns, permissions, FK and connection errors stop before auth removal. Actual-handler tests cover all 26 required tables. Full suite 137 files / 878 tests PASS; other gates and live snapshot check pass. CLI deployed only delete-account; version 2 ACTIVE, verify_jwt=true confirmed. No account deleted. N-0047 blocked by AVD EOF/ANR; continue N-0048 security views. EIF gate contract blocker persists.

## 2026-09-21 — Client account deletion semantics (N-0046)

Account deletion now requires confirmed server success; missing functions cannot silently downgrade to a partial data wipe. Both Settings and Data & privacy say Delete account. Cleanup signs out locally before resetting onboarding, clears queries/device data independently, and reports cleanup warnings without asking to repeat a successful server deletion. Deleted identities cannot be revived by late auth/bootstrap results. The separate limited data-only API keeps the account and reports retained service-only tables; it is not an all-data UI promise. Full suite 137 files / 844 tests PASS; typecheck, dual-path 27/27, catalogue and wrapper 14/14 pass. AVD retry booted but dev launcher EOF / app ANR prevented product rendering: HUMAN_CHECKS and N-0056 record exact evidence. Visible approval waits for the final build. Next source node N-0055; no live account was deleted.

## 2026-09-20 — Live deletion schema guard (N-0045)

Generated `docs/schema/user_keyed_tables.json` from live Supabase catalog metadata: 26 public user-keyed tables including profiles.id. Refresh/check via `scripts/refresh_user_keyed_tables.py`; no customer rows read. Vitest covers actual Edge Function sequencing and snapshot keys. Deletion verification now requires exact zero counts and an absent auth user; missing snapshot tables and unknown counts fail. Full suite 134 files / 824 tests PASS, typecheck 0, dual-path 27/27, catalogue 357/0, live refresh check unchanged. Runtime account wipe remains N-0047, and EIF completion remains blocked on N-0053's public gate schema. Review found broad server missing-table error matching; N-0055 owns its correction.

## 2026-09-20 — EIF closure gap exposed (R20260920D)

N-0044 code pushed `137055d`, EV-0017 recorded, application gates pass (807/807). Completion is NOT recorded: public runtime rejects QUALITY_GATE with empty verification/quality. N-0053 adds only public wrapper operations (help, inspect, event, release), with 14 passing Python tests. It does not change runtime internals or bypass gates. Public payload documentation is missing; exact blocker in `docs/eif/ESCALATION.md`. N-0054 owns eleven historical invalid completion gates exposed by `inspect health`. Continue authorised source work around these blockers; never claim the programme complete from node status alone.

## 2026-09-20 — R20260920D Stage 1 deletion alignment

Operator requested Stage 1 Supabase follow-ups before wave 2, one writer and a final consolidated review. N-0044 adds the five deployed priority tables to server deletion and a separate service-role inventory group; client fallback eligibility is unchanged. Verification CLI imports the full inventory directly. Supabase CLI independently confirms delete-account ACTIVE v1 with JWT verification. Live wipe is still unverified.

N-0044 gates: typecheck 0; 132 files / 807 tests pass using configured threads with a 30-second test timeout and Metro stopped; dual-path 27/27; med catalogue 357 rows / zero issues; wrapper pytest 3/3. Default-run timeout/worker failures are chartered as N-0052. Stage 1 N-0045–N-0051 are chartered; `.eif/JOURNEYS.yaml` defines the requested AVD journeys with honest NOT_RUN status. AVD is vc15 debuggable but product loading timed out; runtime retry pending.

Resume from `docs/eif/PROGRESS.md`, not this historical entry. Hooks remain off; `main` untouched; pre-existing changes preserved.

## 2026-09-20 — Close-out + CLI handoff prep (Composer run)

**Branch:** `fix/training-confident-ux`. Never `main`. Ledger rev 110.

- **Git:** pushed `35e51a5`, `c5b9311` (previously unpushed), then `4735228` (N-0016), `4bd2bd5` (N-0037 correction), and this handoff commit.
- **N-0016:** committed + ledger EV-0015, `AWAITING_APPROVAL`. AVD renders **UNABLE_TO_VERIFY** (emulator services unreachable; no stale session on device) — capture steps in `HUMAN_CHECKS.md`.
- **Verification of last session:** N-0007 committed/tested/AWAITING_APPROVAL ✅ · HC permission vitest ✅ · Design Lab `__DEV__` static test ✅ · `delete-account` Edge Function exists and is wired ✅ but **NOT deployed** (Supabase CLI: only `verify-play-integrity` live) · client fallback **was** attempting RLS-blocked `training_events` → fixed in `4bd2bd5` with a static assertion (EV-0016).
- **engine.py:** no edit exists — `.eif` copy is byte-identical to framework HEAD `9bde379`. Finding + CLI friction list in `docs/eif/EIF_FRAMEWORK_DEFECTS.md`.
- **New:** `scripts/eif_node.py` ledger wrapper (status/add/lease/evidence/complete/await-approval/human-check, `--dry-run`, PROGRESS append, LEDGER_PENDING on failure) + `scripts/test_eif_node.py`.
- **Handoff SoT:** `AGENTS.md` (renamed from `agents.md`, rewritten, canonical); `CLAUDE.md` = `@AGENTS.md` + Claude notes; `app/CLAUDE.md` = pointer; `.cursor/rules/*.mdc` defer to AGENTS.md (meds rule fixed: 357 rows, no branch claim); `docs/eif/RESUME.md` start prompt.
- **Charter:** Stage C addendum in `CHARTER.md`; ledger ⇄ charter 43/43 nodes incl. R0–R4 (N-0039–N-0043).
- **Harness:** typecheck 0 · vitest **132 files / 806 tests** · dual-path 27/27 · med-catalog 357 rows · wrapper smoke 3/3.

**Next agent:** `docs/eif/RESUME.md` → first unfinished node **N-0017**.

## 2026-09-20 — N-0016 stale timer UI fix landed (awaiting visual approval)

**Branch:** `fix/training-confident-ux`. Never `main`.

- **N-0016:** Discovery baseline `docs/eif/baseline/N0016_STALE_TIMER.md`. UI-only fix in `TrainingSessionView` + `staleSessionTimerDisplay.ts` — no `sessionWorkAuthority` / `applySetCompletion` edits. Paused header while stale prompt; dismissable dialog with Minimize; Resume uses display bout from now.
- **N-0007:** Still in `docs/eif/AWAITING_APPROVAL.md` — do not complete until visual approve.

**Next:** Operator visual approve N-0016 / N-0007, or continue wave 2 **N-0017** (mid-guided foreground notification storm).

## 2026-09-20 — Stage C corrections: N-0036 / N-0037 / N-0038; N-0007 awaiting visual approval

**Branch:** `fix/training-confident-ux`. Never `main`. Ledger PRG-20260917T222550 rev 105.

- **N-0036:** `declared = requested = used` for Health Connect, including the location family (currently none on all three sides). Steps and ActiveCalories stay — they are already read in product code (nudge + session window). Vitest: `healthConnectPermissionUse.test.ts`.
- **N-0037:** Edge Function `delete-account` (service role) wipes user-keyed tables including `training_events` and reserved `run_sessions`/`run_routes`, then deletes the auth user. Client invokes it; undeployed-function fallback is RLS-allowed tables only. Live zero-row proof is in `docs/eif/HUMAN_CHECKS.md`.
- **N-0038:** Design Lab entry, route, and Auth button stay `__DEV__`. Navigators load via `loadDesignLabScreen` (`__DEV__` require). Static vitest proves no production import and no deep link.
- **N-0007:** Settled empty `activeSessionId` query is `missing` (clears id), not a spinner loop. Listed in `docs/eif/AWAITING_APPROVAL.md`. Do not mark complete until visual approve.

**Next:** N-0016 stale-timer SoT audit (stop if the fix would touch session-authority internals).


## 2026-09-19 — Park C-D UI; N-0005 onboarding retry

**Branch:** `fix/training-confident-ux`. Never `main`.

Operator parked production shell redesign. Lumen stays the candidate (not a ship): menu is weak; icon use and card separation are open. Decision D-0003 supersedes D-0001. N-0030 deferred. Design Lab mocks remain under `app/src/screens/dev/designLab/` and `.eif/audit/N-0030/`.

N-0005: remote timeout/error on `profiles.has_onboarded` routes to `OnboardRetry` (signed-in, Try again). Confirmed `has_onboarded false` / no row still goes to Welcome. Local true still short-circuits to the app.

## 2026-09-19 — GATE 1 closed; Stage C started (Hearth + N-0014)

**Branch:** `fix/training-confident-ux`. Never `main`.

Operator: **Hearth** UI; extra features = retention / return / interest / science / flow.

Chartered C-F: N-0033 Home why-this-session (after Hearth), N-0034 exercise technique illustrations, N-0035 sleep×mood×session chips. N-0031 split. N-0017 AC extended: phone foreground must not kill watch/guided-alive intents.

**CONSTRAINT:** Guided training exists so the watch can run the session without opening the phone. Opening the app must not stop watch notifications or guidance.

N-0014: `deleteAllPersonalData` now covers `mood_checkins` + training sessions (items CASCADE). `training_events` remains client-undeletable (append-only RLS). Notification wipe: `clearAllIntents` + reconcile, not `cancelAllScheduledNotificationsAsync`.

Science-backed volume/loads stay in C-R F1–F6 (later). Technique illustrations are N-0034, not a silent patch on guided authority.

## 2026-09-18 — Kill Writer B (weekly training scheduler)

**Branch:** `fix/training-confident-ux`. Never touched `main`.

Deleted `app/src/lib/training/scheduler.ts` (`generateWeeklyTrainingPlan`, `determineWeeklySplit`, `getScheduledTemplateForToday`, plus unused `getTrainingRoutineTemplateId` / `findNextAvailableSlot`). TrainingSetupScreen no longer fire-and-forgets a weekly plan.

**Stale `training_*` rows — no database migration.** Remote `routine_suggestions` and local day-state can still hold accepted `training_*` ids from past setup. Dashboard used those as `kind: 'training'` and skipped `todayProgramDay`. Client ignore is enough:

- `omitTrainingRoutineSuggestions` on load/save/merge
- Dashboard persist/accepted-items/remote-templates skip `training_*`
- `defaultRoutineTemplates` no longer ships gym `training_*` habits

Leftover remote rows sit unused until TTL/overwrite. Do not run a Supabase delete.

**Gate:** `splitWriterUnification.test.ts` + `audit:training-dual-paths` (CI). `buildFourWeekPlan` is the only split producer.

## 2026-09-18 — EIF Phase 2/3 audit-and-fix pass (six items)

**Branch:** `fix/training-confident-ux`. Never touched `main`.

| Item | Result |
|------|--------|
| 1 | `tsc` clean. Vitest **764/764**. Dual-path audit **19/19** (Git bash; System32 bash fails CRLF). Med-catalog QA **357 rows**, 0 governance issues. Record: `docs/eif-bootstrap/PHASE_2.md` |
| 2 | `goalSetterSweeps.test.ts` — weekday count invariant; `secondaryGoal` unread; 3-day scheduler shapes locked |
| 3 | Kill `generateWeeklyTrainingPlan` / `determineWeeklySplit` as a **training** writer. Keep `buildFourWeekPlan` + program days. Not deleted until accepted |
| 4 | Tab bar `paddingBottom: insets.bottom`. AppScreen live `64 + insets.bottom + 16`. Remaining screens still use 140 fudge — listed in `docs/eif-bootstrap/PHASE_3.md` |
| 5 | Mindfulness test, Settings tests, mood trend alerts → `setIntent` + `reconcileNotifications` (`ONE_SHOT`) |
| 6 | Empty catches in `onboarding.ts`, `onboardingProgress.ts`, `TrainingScreen.tsx` → `logger.debug` in `__DEV__` |

**Not:** live HEAD APK (AVD still 1.0.4/vc8). Edge-to-edge is Expo 54 default + targetSdk 36, not an `app.config` flag. Onboarding timeout → `'no'` is the right fail-safe. Zustand unused. agents.md still says vc12; tree is vc15.

## 2026-08-05 — vc14 AAB ready; Production draft open for upload


**Lane check:** `fix/training-confident-ux` @ `c63cdd9` · Play app `com.fissioncorporation.reclaim` (developer 5641315425025656247).

| Item | Status |
|------|--------|
| EAS production AAB | **FINISHED** — `1.0.5` / **versionCode 14** · build `69c978f6-bced-4a77-9b56-1f4bf02ab9ce` |
| Local AAB | `releases/reclaim-1.0.5-vc14-c63cdd9.aab` (~128 MB) |
| Manifest scan | Keep set present (HR, ActiveCal, Steps, Sleep, SpO2, RR, BodyTemp, WRITE_EXERCISE); **no** RHR / HRV / TotalCalories |
| Console Health apps | Purposes saved earlier (ghosts marked stale-not-in-AAB) |
| Production draft | Create release prepare open — **Human must Upload AAB** (browser cannot drive OS file picker); release notes drafted |
| eas submit | Blocked — no Google Service Account in non-interactive |

**Do not** Send for review until vc14 is uploaded; **exclude** Closed testing vc6/1.0.2 from the batch.

## 2026-08-05 — Play reject keep-and-justify + P1–P6 product fixes

**Branch:** `fix/training-confident-ux` (uncommitted until Human asks). Rejected binary: vc11.

| Unit | Result |
|------|--------|
| **P0** | Keep HC set. In-app `HealthConnectDataUseMap` (Integrations + Data & Privacy); Sleep HR/SpO2/RR/temp HC labels; mindfulness Steps+HR copy; session metrics “Active calories (Health Connect)” / Saved to HC; listing + OQ1 draft scrub ghost RHR/HRV/TotalCalories; version floor **1.0.5 / vc12** |
| **P1** | Training footer: post-end Done → `onComplete`; work-complete primary **Save & close**; Minimize only while incomplete |
| **P2** | Human-form arms torso-relative; conditioning armElevate pinned; mapping heuristics + tests |
| **P3** | Onboarding remote error/timeout → `onboardStatus='no'` (no `markOnboardingComplete`) |
| **P4** | Experiment spacing only when card renders; Streaks → Signal/teal insight shell |
| **P5** | Meds `clearAllMedReminderIntents` (`med:` only) — no `cancelAllReminders` thrash |
| **P6** | `docs/handover/competitive-gaps-memo-2026-08-05.md` |

**Validation:** `npm run typecheck` ✅ · focused vitest (exerciseSessionWriter, humanFormPoses, movementPatternCues) ✅. **Not:** production AAB built / Console scrub / resubmit (Human).

**Next:** commit/push when asked · EAS production AAB (autoIncrement >11) · Human Console delete ghost HC rows + paste OQ1 draft · exclude Closed testing vc6 from batch · resubmit.

## 2026-07-29 — Device feedback U1–U5 (meds / sleep / human form / convergence / lock Start)

**Branch:** `fix/training-confident-ux` (uncommitted until Human asks).

| Unit | Result |
|------|--------|
| **U1** | Med Taken: durable queue + mark-after-success + invalidate (Wear/lock) |
| **U2** | Sleep history: split `30d` vs `30d:ui` query keys + keepPreviousData |
| **U3** | Human form: torso tip + squat hip drop; arms not pendulum; accent legs on lower-body |
| **U4** | Convergence: continuous last-28 calendar X + tick labels; mood thicker linker + co-occurrence rings; pad/clip so strokes stay in card |
| **U5** | Mindfulness/meditation **Option B**: Start `opensAppToForeground: false` + FGS session runtime + DONE intent tile; durable queue; singleton FGS owner (`guided` \| `mindfulness` \| `meditation`) |

**Validation:** `npm run typecheck` ✅ · focused vitest (humanForm, signal chart, action queue, FGS owner) ✅. **Not device-smoked.**

**Next:** commit/push when asked · new EAS preview · locked-phone smoke (Med Taken, mindfulness Start/Done, meditation Start, convergence clip, human form squat vs press).

## 2026-07-27 — Guided delivery U4 (exact-alarm soft UX + Play doc)

**Branch:** `fix/training-confident-ux`.

- Soft guided-start prompt when `canScheduleExactAlarms()` is false; Open settings → `ACTION_REQUEST_SCHEDULE_EXACT_ALARM`; **never blocks** guided start.
- Native `ExactAlarmModule` + config plugin `withExactAlarmModule`; FGS rest-end remains primary.
- Play paste: `docs/release/play_schedule_exact_alarm_declaration_2026-07-27.md` — declare `SCHEDULE_EXACT_ALARM` only (not `USE_EXACT_ALARM`).
- **Next:** EAS `qa-guided-trace-apk` + locked-phone smoke Alarms OFF/ON.

## 2026-07-24 — Guided delivery U1–U3 (duplicate dismiss + timed grace + FGS rest-end)

**Branch:** `fix/training-confident-ux`.

- **U1:** Duplicate guided delivery no longer dismisses the shared now-slot tile (`guidedDuplicateDismiss`).
- **U2:** Past-due `training_at` stays in reconcile plan for 10m grace; `firedAt` write-back on timed receive (`trainingTimedPlan` + `markTrainingTimedPromptFired`).
- **U3:** FGS-alive rest-end timer is **primary** delivery — arms with `scheduleTrainingTimedPrompt`, ticks from FGS loop, presents via intent `deliverNow` + reconcile on `reclaim-training-at-*`. OS date alarm remains best-effort (exact-alarm grant).
- Audit: `docs/audits/guided-delivery-dismiss-and-exact-alarm-audit-2026-07-24.md`.
- **Next:** U4 exact-alarm UX gate + Play declaration note; new EAS preview for locked-phone / exact-OFF smoke.
- **versionCode:** EAS `appVersionSource: remote` — last preview reported remote **8** (local `app.config` versionCode may differ).

## 2026-07-22 — Guided rest OS ids + absolute rest-end + close safety net

- Rest `training_now` and rest-end `training_at` use **separate** Android notification ids (`reclaim-training-*` vs `reclaim-training-at-*`) so arming rest-end cannot cancel the live rest tile.
- Timed rest-end + stale “Still training?” use absolute **date** triggers from `scheduledAt` (not relative seconds).
- Work-complete no longer wipes `training_stale` before close succeeds; no-pending-work Wear Done/NEXT_SET runs `finalizeTrainingSessionAndCleanup`; pending close re-arms stale.
- Audit: `docs/audits/guided-rest-notification-audit-2026-07-22.md`. New EAS preview recommended for device smoke (JS-heavy; no native bump required for ids/triggers).

## 2026-07-21 — FGS lifecycle + Wear action correctness hardening

- FGS no longer stops on TrainingSessionView unmount/minimize (keep-awake only); stops on clear/finalize/stale/no-active-session.
- Guided SET_DONE/SKIP/NEXT_SET: mark processed **after** persist; reject mismatched prompt `issuedAt`.
- ACTIVITY_RECOGNITION deny refuses FGS start; icon fallback; clearStale stops FGS.

## 2026-07-21 — Guided-session FGS + action queue (Unit A; sticky removed)

**Branch:** `fix/training-confident-ux` · Gate doc: `docs/audits/guided-session-fgs-gate-2026-07-21.md`

- Replaced Expo sticky `TRAINING_SESSION_ACTIVE` with real Android FGS (`health` type) via `react-native-background-actions` + `plugins/withGuidedSessionForegroundService.js` + `guidedSessionFgs.ts`.
- Wired start: session-start schedule + `guidedSessionRuntime`; stop: clear intents / runtime stop.
- Durable FIFO `guidedNotificationActionQueue` so multi Wear Done is not last-response-only.
- Runtime `1.0.4` / versionCode 9 — **new EAS preview required** before Gate 3 device smoke.
- Unit B signal chart shipped in same push (see section below); Wear Gate 3 still device-blocked.

## 2026-07-21 — Signal chart Unit B (combined convergence)

- `DashboardSignalChart`: mood + sleep + training.sessionsThatDay + meds.adherencePct7d; analysis strip; day scrub figures.
- Backfill: honest `training.sessionsThatDay` + rolling `training.weeklySessionCount`; med adherence via `computeAdherenceFromSchedule(..., asOf)`.
- Gate doc updated — Unit B code complete; Wear Gate 3 still requires new EAS APK.

## 2026-07-20 — Device-smoke fixes shipped (Wear + Home signal + spacing)

**Branch tip:** `59b5f77` (pushed) on `fix/training-confident-ux`.

**Shipped:**
- Wear: cursor-aware after-persist schedule; between-exercise rest parity; sticky `TRAINING_SESSION_ACTIVE`; rest cursor write from handler; Next-set no Done overlay; headless simulations green.
- Home: `DashboardSignalChart` under insights + ledger backfill (mood/sleep/training); drawer Signal graph retired.
- Spacing: Sleep/Mood/Meds/Training/Settings/Analytics hotspots.

**Needs:** new EAS preview; device Wear Done smoke; Human Play Console paste still pending.

**Next:** full SWOT audit (Opus) in progress.

## 2026-07-20 — Product locks: Signal chart on Home + D1 notif pending approve

**D5 locked:** Combined multi-metric chart on **Dashboard under insights** (not inside Insight cards). Always backfill mood/sleep/training(+). Retire drawer Signal graph. Vibey interactive motion TBD at implement.

**D1:** Foreground “session active” notification defined for Human — **awaiting approve** before Wear delivery unit.

## 2026-07-20 — Device smoke deep audit (read-only; no fixes)

**Branch:** `fix/training-confident-ux` @ `7639c35`.

**Human feedback:** Signal graph empty / not needed as page; padding still wrong; Wear Done/Next does not reach phone until app opened; rest flaky; remnant Done confirm; jump → wrong notif focus.

**Consultant:** Fable credits exhausted → Opus CONSULT READY. Skill: `.cursor/skills/bug-audit/SKILL.md`. Full register: `docs/audits/device-smoke-deep-audit-2026-07-20.md`.

**Top defects (CONFIRMED):** D1 delivery wake-dependent · D2 after-persist schedule ignores cursor · D3 Wear rest omits `hasNextExercise` · D4 SetFocusOverlay re-confirm · D5 ledger no backfill · D6 double-gap spacing contract.

**No code changes.** Awaiting Human fix gate + optional D5/D1 UX forks.

## 2026-07-20 — Play-bound elevation: U3–U9 shipped (tonight APK package)

**Branch:** `fix/training-confident-ux`.

**U3:** Drawer `SignalGraph` — multi-series bars from `readSignalLedgerMultiSeries` only; honest “seeding” empty state.

**U5:** Settings `experimentsEnabled` (default OFF) → Home `DashboardExperimentCard` evening wind-down 14d (`behavioralExperiment.ts`, scoped storage).

**U7:** `medCatalog.batch4.json` (+50) → **357** governed rows; `npm run med-catalog-qa` clean.

**U8:** Analytics `AppCard marginBottom={0}`; Integrations InformationalCards `marginBottom={0}` (parent owns gap).

**U9:** Integrations copy documents Steps + Active calories feature paths; draft `docs/release/play_oq1_hc_data_safety_draft_2026-07-20.md` for Console paste (Human).

**Prior tonight:** U1 ledger · U2 explanations · U4 adaptive · U6 meds copy (`b602089`).

**Needs:** new EAS preview from tip; evening Wear/Home + Signal graph + Settings toggles smoke; Human pastes Play Console OQ-1.

**EAS:** queued from `770b868` — see Expo build link in chat / expo.dev project builds.

## 2026-07-20 — Play-bound elevation: U1 ledger + U6 meds copy

**Branch:** `fix/training-confident-ux`.

**Plan:** `docs/handover/playbound-elevation-plan-2026-07-20.md` (Opus CONSULT READY — everything in tonight’s APK; migration approved; adaptive/experiments opt-in).

**U1:** SQLite migration v6 `reclaim_signal_ledger`; `signalLedgerFlatten` + repository; `InsightsProvider.refresh` best-effort snapshot write after `setLastContext`.

**U6:** Honest meds education vs diagnosis — keep mechanism; boundary caption; fix MedsScreen “won’t tell you what a medication does” lie.

**Still in-flight tonight:** U2 explanations · U3 graph · U4 adaptive · U5 experiment · U7 catalog batch4 · U8 padding · U9 Play OQ-1.

## 2026-07-20 — Layer 2 remote exercise stills + close audit fix

**Branch:** `fix/training-confident-ux`.

**Layer 2:** `exerciseIllustrations.v1.json` (~25 money lifts) → public Storage/CDN URL; `ExerciseIllustration` loads remote WebP with stick-diagram fallback (offline/404). Zero APK media. Upload checklist: `docs/handover/exercise-stills-upload.md` (bucket `exercise-stills`).

**Audit fix:** `closeTrainingSession` marks pending-close *before* session load so Wear headless close cannot fail open; load failure enqueues minimal `finalizeSession`. Unknown `exercise_id` no longer crashes SetFocusCard.

**Needs:** create/upload stills to Supabase bucket (until then stick fallback); new EAS preview for L1+L2+close fixes.

## 2026-07-20 — Layer 1 exercise how-to (text, zero APK media)

**Branch:** `fix/training-confident-ux`.

**Problem:** How-to felt broken — only ~27 catalog IDs matched cues (13 orphan keys like `back_squat` vs `squat`); in-session card showed intent labels, not steps.

**Ships:** Remapped + expanded `exerciseCues.v1.json` (~104/137 exercises, 0 orphans); governance vitest; SetFocusCard shows live numbered How-to tips from `exercise.cues` (tap → full modal). Stick SVGs unchanged; remote stills still deferred (Layer 2).

**Needs:** evening training smoke on existing preview (or next EAS if you want this in the binary).

## 2026-07-18 — Session close authority (blank-spinner / resurrect loop)

**Branch:** `fix/training-confident-ux`.

**Device:** Old session → Done → past stale → brief Training flash → blank screen + loading spinner.

**Root:** Durable close ordered wrong / fake-success resurrect (D2–D3); auto-resume into `activeSessionId` with no fetch UI (D5); dismiss cleared on foreground; Wear last-set deep-linked back into the same open session.

**Ships:** `closeTrainingSession` (ended_at first, 10s bounds, pending-close gate); Training loading/error + Cancel; no silent mid-session finalize — “Complete session?”; shared `isSessionWorkComplete`; stale re-eval on AppState; Discard → Save & close; Wear last-set navigates to hub only.

**Needs:** new EAS preview; force-close + Save & close / Cancel once on current build to unstick any zombie open row.

## 2026-07-18 — Device bugs: last-set auto-finalize + kill prep Wear notifs

**Branch:** `fix/training-confident-ux`.

**Causes:** (1) Last SET_DONE cleared prompts but never `finalizeTrainingSession` → session stayed open. (2) Guided prep scheduled “Tap to begin” OS notifs with no actions → Wear “Show on phone”. (3) Start failure = real Supabase `Network request failed` (offline/flaky).

**Fixes:** Auto-finalize on last set (Wear + in-app); remove prep OS notifs; clearer start-error copy. Stick-figure how-to still deferred (need photo/clip/text unit).

**Needs:** new EAS preview.

## 2026-07-18 — U3+U4: swap guidance + mood starfield quiet

**Branch:** `fix/training-confident-ux`.

**U3:** Swap exercise persists refreshed `planned.intents` from catalog (how-to chips follow the new movement). Pattern stick diagrams remain the illustration ceiling until a real asset pipeline (deferred).

**U4:** Removed `PremiumStarfield` from Mood (quieter check-in); deleted dead `StarfieldFullPage`. Dashboard hero starfield kept.

**Next:** New EAS preview smoke (U1–U4). Wear companion still parked.

## 2026-07-18 — U2: insight hygiene (primary night, mood freshness, crisis ladder)

**Branch:** `fix/training-confident-ux`.

**Ships:** `selectPrimaryNight` so morning naps ≠ last night; mood trend/last require logs within 3 calendar days; `mood-sustained-low` CTA → reach out / Share first, 988 secondary (still reachable).

**Not done this unit:** full sleep provenance ledger UI (D5) — deferred; still no schema migration.

**Next:** U3 exercise content · U4 starfield/motion.

## 2026-07-18 — U1: guided session notification truth + keep-awake

**Branch:** `fix/training-confident-ux`.

**Ships:** Cursor-aligned notification `next` (`buildNotificationWorkChain` + session `current_exercise_index`); swap exercise rebinds guided prompt (same path as jump); `SET_DONE` background (no forced unlock); `expo-keep-awake` while guided session active; honest Guided Prep / Preview copy (no false “watch will start”).

**Awake reality:** Keep-awake + background Done improves the bridged loop. Full Android foreground service (true Doze immunity screen-off) still parked — needs native FGS module. Wear mini-companion parked.

**Next:** U2 insight hygiene / safety ladder / primary night.

**Not touched:** applySetCompletion SSOT, companion APK, promotional run.

## 2026-07-17 — Insight loop Unit 3: verify-lite acknowledgment

**Branch:** `fix/training-confident-ux`.

**Ships:** Local-only verify-lite after executable insight actions — `insightVerifyLite` records match + conditions; on later Dashboard refresh (≥90s, TTL 72h), if conditions no longer match → dismissible acknowledgment + `insight_condition_cleared` telemetry. Exported `conditionsMatchContext` from InsightEngine. No schema / notifications.

**Promotional run:** stays **ON** until ≥1000 users.

**Next:** EAS preview smoke (UI + insight CTAs + verify-lite) + Play submit prep (OQ-1).

**Not touched:** InsightsProvider limits, reconciler, applySetCompletion, promotional flag, lagged correlations.

## 2026-07-17 — Insight loop Unit 2: rules audit + intent coverage

**Branch:** `fix/training-confident-ux`.

**Ships:** `docs/audits/insight-rules-audit.md` (full 89-rule matrix); expanded `actionIntent` to ~84 executable rules; left advice-only for crisis (988), water fallback, and meds-catalog educational overlaps. Free-tier clarified: top 10 *matching* by priority (not file order). No clinical copy rewrites needed; no threshold retunes. Promotional run remains ON until ≥1000 users.

**Next:** Unit 3 verify-lite → EAS smoke + Play submit prep.

## 2026-07-17 — Insight loop Unit 1: executable action intents

**Branch:** `fix/training-confident-ux`.

**Ships:** Typed `actionIntent` on InsightRule/Match; `insightActions.resolveInsightAction`; ~25 rules tagged in `insights.json`; Dashboard CTA navigates/logs for real (no “Action queued” snackbar); Primary Action can surface “From today’s signal”; InsightCard hides button for advice-only (988 lifeline CTA kept).

**Promotional run:** stays **ON** until ≥1000 users (Human lock) — do not unwind paywall for monetization before that milestone.

**Next:** Unit 2 rules audit → Unit 3 verify-lite → Play submit + EAS smoke (can parallel).

**Not touched:** InsightsProvider limits, reconciler, applySetCompletion, promotional flag.

## 2026-07-17 — Docs sync + Play readiness + Fable market elevation consult

**Branch:** `fix/training-confident-ux` @ `ae20e35` (pushed).

**Docs:** handovers + `outstanding-backlog.md` + Play readiness/blocker matrix + `HEALTH_API_COVERAGE.md` + `AGENTS.md` + `market-elevation-consult-2026-07-17.md`.

**Play:** Manifest declares `READ_STEPS` + `READ_ACTIVE_CALORIES_BURNED` (second rejection cited these). Resubmit needs Console/listing alignment (**OQ-1**) or intentional strip. Default connect still omits steps/calories (feature-path).

**Fable CONSULT:** READY — Signal Engine roadmap (explain → readiness-adjusted training → experiments → widgets). Full write-up in handover. Do not start U1 until EAS smoke + Play path chosen.

## 2026-07-17 — Home section gaps: kill AppCard double-margin (real padding fix)

**Branch:** `fix/training-confident-ux`.

**Why prior “padding fixes” failed:** `reclaimSectionSpacing` (16) stacked with `AppCard` default `marginBottom: lg` (16) → most Home gaps **32**. Daily signal used `embedInTightVerticalStack` (mb 0) → **16**. Looked like “inconsistent padding.” Tweaking footnotes alone never fixed it.

**Rule now:** parent owns inter-section gap only. Nested cards pass `marginBottom={0}` (plumbed on InformationalCard/ActionCard). Footnotes/quota use `RECLAIM_CARD_BLOCK_GAP` (10). Restored `reclaimBelowHeroContent` paddingTop 16 (removed `paddingTop: 0` override).

**Files:** AppCard wrappers + DashboardGreeting/Insight/Arc/Today/Recovery/PrimaryAction/PostOnboarding + MedicationContextFootnotes + Dashboard.tsx.

**Needs:** new EAS preview. Device smoke: legend→greeting→signal→footnotes→arc all read as even 16 section rhythm.

## 2026-07-17 — Preview UI regressions: insight chrome + session modal + section gaps

**Branch:** `fix/training-confident-ux`.

**User report (preview APK):** (1) Daily signal support emphasis gold/amber border looked wrong; (2) Training Start/Review → dim overlay with no sheet/buttons; (3) tighter gap under Daily signal vs other Home sections.

**Root causes:** Support emphasis used amber outline; Paper `Modal` + `flex:1` collapses content height on Android; empty InsightQuotaBadge wrapper still applied `marginBottom: 10` and footnotes used `marginTop: 10` vs canonical `RECLAIM_SCREEN_SECTION_GAP` (16).

**Fixes:** Teal wash/left bar only (`dashboardInsightEmphasis` + `InsightCard`); `SessionPreviewModal`/`GuidedPrepScreen`/`SessionDetailModal` solid `elevation.level3` + explicit sheet height (no Modal `flex:1`); quota badge only when free; footnotes use section gap.

**Needs:** New EAS preview to verify on device (current APK still has the bugs).

**Not touched:** Wear Done / reconciler / applySetCompletion / med module.

## 2026-07-15 — Training follow-up audit + confident UX fixes

**Audit branch:** `chore/reclaim-uiux-audit-pilot` @ `3545d42`. **Fix branch:** `fix/training-confident-ux`.

**Audit:** `docs/audits/training-followup-audit.md` — Wear Done inbound fragile vs outbound rest-complete OK; HC write-on-finish only; Mindfulness deep link ignored; Android HR nudge no baseline; X-11 dual week sources; stick diagrams pattern-only.

**Confident fixes (no guided SET_DONE / reconciler / applySetCompletion):** X-11 week_index authority; stale 6h→5h in-app only; Mindfulness autoStart+intervention; meditation/mindfulness notification type fallbacks.

**Held:** Wear Done durable transition, jump↔notifs, live workout/kcal, HR baseline, 5h push, diagrams, confirm overlay.

**Handover:** `docs/handover/training-confident-fixes-handover.md`

## 2026-07-15 — X-26 cold-start fix: background reconcile + splash bar polish

**Branch:** `chore/reclaim-uiux-audit-pilot`. **Not committed** (await ask).

**Gate:** `runStartupNotificationPermissionGate` awaits permission + `clearBadge` only; `reconcileNotifications()` fires in background (still intent→reconcile; no ad-hoc schedule). Splash copy: “Almost ready…”. `logger.info` on gate complete for release measurement.

**UI:** Splash loading bar — soft primary halo, teal border, sheen + shimmer (skipped when `reduceMotion`).

**Files:** `notificationStartupGate.ts`, `useStartupGate.ts`, `types.ts`, `RootNavigator.tsx`, unit test `startup/__tests__/notificationStartupGate.test.ts`.

**Not touched:** X-11 week labels; reconciler internals; `applySetCompletion` / session work authority.

## 2026-07-15 — UI Excellence post-remediation device QA

**Branch:** `chore/reclaim-uiux-audit-pilot` @ `f0cac28` (remediations through `a40d053`). **Docs updated, not committed** (QA report only).

**Build:** local release APK `releases/reclaim-release-ui-remediation-f0cac28.apk` (debug-signed; embeds Phases 1–7 JS). Emulator-5554. Google re-auth after keystore change.

**Smoke:** PASS — dark Dashboard/Training/Meds; Notifications→Settings deep link; Moments; history pluralization (`1 exercise • 1 set`); Training labels (drawer+titles). PARTIAL — Support section via Settings (`qa-support-settings.png`); drawer shows Support/Training. BLOCKED — session Finish/complete + stale Resume/Discard (adb Start no-ops; stale needs `__DEV__` + `EXPO_PUBLIC_STALE_SESSION_MINUTES`). X-11 still visible (Week 3 vs Week 2). X-11/X-26 not implemented.

**Log:** `docs/audits/remediation-log.md` (Post-remediation device QA). Evidence: `docs/audits/evidence/qa-*.png`.

## 2026-07-15 — Phase 8 Cold-start audit (X-26) — diagnosis only

**Branch:** `chore/reclaim-uiux-audit-pilot`. **Not committed** (per task). **No startup-gate code changes.**

**Audit:** `docs/audits/cold-start-audit.md`. Evidence: `docs/audits/evidence/cold-start-x26-*`. Emulator-5554, APK `1.0.3`/build8. `logger.debug` ENTRY_CHAIN/STARTUP_GATE **absent** on release APK (`__DEV__` gated).

**Measured:** START→`Running "main"` ~2.2–3.4 s; UI “Notification setup…” through **10 s**, Home by **12 s**; GESTURE HANDLER ~12–14 s. Dominant: splash awaits `reconcileNotifications()` in notifications gate (permission already granted). Fix recommended (not implemented): await permission only; reconcile in background.

## 2026-07-15 — Phase 7 Stale-session guard (B1-S-01) — uncommitted

**Branch:** `chore/reclaim-uiux-audit-pilot`. **Not committed** (per task).

**Part A first:** `docs/audits/stale-session-audit.md` — timer = wall-clock `started_at`→`now` in `TrainingSessionView`; activation = `TrainingScreen.activeSessionId` + `inProgressSession` (`started_at && !ended_at`); tabs blocked by early return rendering `TrainingSessionView`. `sessionWorkAuthority` does not own timer/activation → Part B proceeded.

**Part B:** On session-view mount, if start older than `STALE_SESSION_HOURS` (6) and no set logged in window → Dialog Resume/Discard; clock frozen until choice. Discard = `handleComplete` (Finish path). DEV: `EXPO_PUBLIC_STALE_SESSION_MINUTES`. Files: `sessionUiConstants.ts`, `staleSessionGuard.ts`, `TrainingSessionView.tsx`. Typecheck + focused vitest pass.

## 2026-07-15 — Phase 5 Shell IA (B4-Dr-01/X-23, B4-Dr-03/X-09, B1-D-01) — uncommitted

**Branch:** `chore/reclaim-uiux-audit-pilot`. **Not committed** (per task).

**Done:**
1. Drawer Support → `HomeTabs` / `Settings` with `{ openSection: 'support' }` (`AppNavigator`); `SettingsScreen` already honored `openSection`.
2. User-facing **Exercise → Training** (drawer tile, drawer `options.title`, error-boundary label, LifecycleHero hub chip). Route name `Training` unchanged.
3. B1-D-01: real surface is **LifecycleHero** Mood hub chip (status marker + Skia z-order), not HomeDashboardTile visual band. Capsule padding/zIndex + wider `CAPSULE_W` for Training.

**Inspected, no edit:** `DashboardStateTiles` / `HomeDashboardTile` / `MoodRhythmVisual` / `visualBandHeightRatio` — textPlane already `zIndex: 3` above visualBand `0`.

## 2026-07-15 — Full-app UI excellence audit complete; remediation Phases 0–8 next (branch: chore/reclaim-uiux-audit-pilot)

**Status:** Evaluation-only audit **done** (Batches 1–4). Findings in `docs/audits/ui-audit-master.md` + `ui-audit-batch-{1-4}.md`; evidence in `docs/audits/evidence/`. Onboarding closed via **code review** (onboarded account blocks visual). **No app code changed** during audit.

**Handover:** `docs/handover/ui-excellence-audit-handover.md`  
**Remediation tracker (stub):** `docs/audits/remediation-log.md`  
**Next:** User-approved remediation Phases 0–8 (strict order, commit+push per phase). Build: `releases/reclaim-preview-1.0.3-build8-ui-fixes.apk`. Emulator captures were **light theme** (X-07) — Phase 0 verifies dark.

**Gotchas:** Cold deep links need 14–18s splash; ADB full path on Windows; `drawer-open.png` (batch 1) misnamed — use `drawer-open-b4-v2.png`.

## 2026-07-03 — FINAL PASS phases 1–8 complete (branch: cursor/final-pass-phases-67d1)

**Status:** All eight final-pass phases implemented and pushed. Walkthrough with per-phase pass/fail: `docs/audits/final-walkthrough.md` (automated = pass everywhere; device walkthrough checklist pending — no device in this environment).

**Phase 1 (notifications):** dumb triggers. Payload = sessionId + verb + display strings + issuedAt. Two intent slots per session (`training_now:{id}`, `training_at:{id}`), one OS identifier `reclaim-training-{id}` updated in place. Rest-end = absolute `scheduledAt`; reconcile never re-materializes past intents. All handlers derive work from DB at fire time (`deriveActiveWorkTarget`). staleHint + evidence gate DELETED. Duplicate delivery: response-key claim (issuedAt salt) + in-flight set.

**Phase 2 (progression):** `decideDoubleProgression` — top-of-range @ RPE≤8 → +2.5 upper / +5 lower; below range or RPE 9–10 → hold; two holds at same load → deload 10% (3-session history seed). `suggestLoading` no longer bounces loads via e1RM when history exists. Reason strings in set card + history. Bodyweight shows "Bodyweight", never 0kg.

**Phase 3 (HR nudge):** 15-min HC polling; resting+35 sustained + steps-inactive gate; 2h debounce; quiet hours; honest settings copy. READ_STEPS added to manifest plugin (needs next native build + Play declaration).

**Phase 4:** one mood reminder/day at user time (default 20:00), skipped when logged (next-3-day one-shots). Sleep celebrations only on manual import with new nights; cold-open silent.

**Phase 5:** single-spring achievement animation (0.96→1.06→1.0, ≤450ms, one haptic, confetti removed).

**Phase 6:** med detail collapsed (+About expander, "Every day", labeled dose, no 0% adherence); hero emoji removed; ConfidenceBadge + chip legend replace debug strings; one dismissible insight per screen at top; in-session next-set pill header; canonical chip spec in theme (36px/r18); engineer-voice copy rewritten; streak arcs → next badge threshold, Lv hidden until level 2.

**Phase 7:** forecast journal (record + grade at check-in, frozen once graded, accuracy summary); Weekly Stability Report Sunday 19:30 — FIXED: weekly narrative + daily signal previously had appTag without logicalKey so the reconciler cancelled them (never delivered); both now intent-based. Streak repair = one per ISO week, 24h window. **Home widgets DEFERRED (native build).**

**Gates:** tsc clean · vitest 630/630 · audit:training-dual-paths 19/19 · eslint no new errors (2 pre-existing dup-import errors untouched).

**Gotchas for next agent:** device must be on runtimeVersion 1.0.3 + correct channel before judging OTA fixes; only-alert-once is via identifier replacement (Expo has no Android setOnlyAlertOnce); legacy `training_rest:/set:/first:` intents are dropped by reconcile + cleared on sight; `tsconfig` now sets `allowImportingTsExtensions` (syncDisplay imports `sync.ts` explicitly for Metro).

## 2026-06-24 — Training unification PR-G–H complete; D1–D9 met (branch: cursor/cloud-agent-1782316881540-7ft0i)

**Status:** Full unification plan A–H landed. **PR-G:** `trainingSessionProgression.ts` extracted; tier tests implemented (stale, parity, simulation, finalize). **PR-H:** `finalizeTrainingSessionAndCleanup` for alert End + in-app Complete; deleted `buildGuidedRestNotificationContextAfterCompletedSet`; audit extended to 19 checks; CI gate added.

**Audit:** `npm run audit:training-dual-paths` — **19/19 pass**.

**Tests:** 599/599 pass; typecheck pass.

**D10:** Fresh-agent re-read recommended before gym device QA.

## 2026-06-24 — Training unification PR-D–F complete; audit passes (branch: cursor/cloud-agent-1782316881540-7ft0i)

**Status:** PR-D: `scheduleGuidedTrainingSessionStart` from DB items; removed `computeFirstSetInfo`; prep schedules after DB write. PR-E: in-app skip persist-first + `scheduleGuidedTrainingAfterSetPersist`. PR-F: `replayTrainingOfflineQueueAndRefreshUI` in useNotifications, SyncEngine, TrainingScreen.

**Audit:** `./scripts/audit-training-dual-paths.sh` — **14/14 pass** (D9 met for known violations).

**Tests:** 587/587 pass + 12 todo scaffolds; typecheck pass.

**Remaining before gym test:** PR-G (tier tests, `trainingSessionProgression.ts` extract), PR-H (deletion pass, scaffold tests → real), D10 fresh-agent re-read.

## 2026-06-24 — Training unification PR-A–C (branch: cursor/cloud-agent-1782316881540-7ft0i)

**Status:** Phases 0–3 of full unification plan landed. **PR-A:** `docs/training/guided-session-unification-contract.md` + `scripts/audit-training-dual-paths.sh` (fails on 3 remaining violations). **PR-B:** `NEXT_SET` → `scheduleGuidedTrainingNextSetFromDb` (DB work chain, not payload lookahead). **PR-C:** In-app `handleSetComplete` → `scheduleGuidedTrainingAfterSetPersist`; removed `notifyRestStartIfNeeded` / `scheduleRestFinishNotification` from `TrainingSessionView`.

**Commits:** `536d3f8` (PR-A), `ce62b2c` (PR-B), `9840343` (PR-C).

**Audit:** 11 pass / 3 fail — remaining: `computeFirstSetInfo` (PR-D), offline replay invalidation gaps (PR-F).

**Tests:** 584/584 pass + 12 todo scaffolds; typecheck pass.

**Next:** PR-D session start unification, PR-E persist-first skip, PR-F replay wrapper, PR-G tests, PR-H deletion pass. Device gym QA blocked until D1–D10.

## 2026-06-24 — Training persist unification Phases 1–4 complete (branch: cursor/cloud-agent-1782316881540-7ft0i)

**Status:** Full training SSOT pass. Phase 1: notification `SET_DONE`/`SKIP_SET` → `applySetCompletion`/`applySetSkip`. Phase 2: `scheduleGuidedTrainingAfterSetPersist` derives notification chain from DB (`trainingNotificationWorkPlan` + `getTrainingSession`). Phase 3: `applySetEdit` canonical edit path; in-app Done persist-first; `buildNotificationWorkChain` for rest context. Phase 4: `finalizeTrainingSession` shared by `TrainingSessionView` + alert End; offline replay invalidates `training:session:*` + `set_logs`.

**Key files:** `applySetCompletion.ts`, `applySetEdit.ts`, `finalizeTrainingSession.ts`, `trainingNotificationWorkPlan.ts`, `scheduleGuidedTrainingAfterSetPersist.ts`, `guidedTrainingNotificationActions.ts`, `TrainingSessionView.tsx`, `TrainingScreen.tsx`, `postReplayQueryInvalidation.ts`.

**Tests:** 579/579 pass (incl. `trainingNotificationWorkPlan.test.ts`, persistence parity, replay invalidation).

**Device QA:** Cloud agent has no Android SDK/emulator or paired watch — user validates at gym.

## 2026-06-24 — Training persist unification Phase 1 (branch: cursor/cloud-agent-1782316881540-7ft0i)

**Status:** Notification `SET_DONE` and `SKIP_SET` now route through canonical `applySetCompletion` / `applySetSkip` (same DB contract as in-app). Removed inline `logTrainingSetWithRetry` fork in `guidedTrainingNotificationActions.ts`. `applySetCompletion` gained retry-then-queue for online failures. `isExerciseFullyLoggedOnItem` fixed to require every planned set index (not count-only). Cache patch after persist mirrors in-app speed layer only.

**Key files:** `applySetCompletion.ts`, `guidedTrainingNotificationActions.ts`, `TrainingSessionView.tsx`, `sessionWorkAuthority.ts`.

**Tests:** `applySetCompletion.test.ts`, `guidedTrainingNotificationActions.persistence.test.ts`, `sessionWorkAuthority` gap-index case. `npm test` 577/577.

**Next:** Derive notification scheduling from DB read (`deriveActiveWorkTarget`) instead of payload lookahead; unify `handleSetUpdate` edit path; single session-end finalize; device QA watch+phone.

## 2026-06-16 — Launch prep: PR #9, promotional run, Supabase meds column (branch: feat/meds-catalog-governance)

**Status:** PR #9 open → merge to `reclaim/canonical-recovery-clean`. CI workflow extended to that branch. `EXPO_PUBLIC_PROMOTIONAL_RUN` defaults ON (production EAS `env` set to `"1"`); set `"0"` when enabling payments. `meds.catalog_match_key` applied on Supabase project `reclaim` (bgtosdgrvjwlpqxqjvdf). Emulator smoke OK (dark home + tiles). **Main integration:** `feat/meds-catalog-governance` has no common ancestor with `main` — promote via `reclaim/canonical-recovery-clean` first; `main` merge is a separate unrelated-history integration.

**Validation:** typecheck pass; tests 563/563 (prior run).

## 2026-06-16 — Reskin close-out: light hero glow + emulator QA (branch: feat/meds-catalog-governance)

**Status:** Final reskin polish. `BrainVisualization` + `NodeToBrainConnectors` use theme-aware glow opacity on light. Phase 4 touch-up doc marked complete (splash config, brain glow). Emulator QA (dark): hero brain, state tiles, daily signal, 30-day arc, teal JS splash; Appearance light toggle needs one manual confirm (ADB chip coords unreliable).

**Validation:** `npm run typecheck` pass; `npm test` 563/563. Closeout PNGs in `docs/reskin/final/06–09-closeout-*.png`.

## 2026-06-16 — Reskin Phase 5 complete (branch: feat/meds-catalog-governance)

**Status:** Phase 5.1–5.6 done on dashboard presentation layer. Tile domain glow + brighter data viz (5.1). Aurora drift **removed** after review — user preferred static tiles (5.2 skipped). Entrance choreography: `Reveal`, insight cross-fade, streak ring fill, count-up (5.3). Haptics wired + Settings toggle (5.4). `DashboardThirtyDayArc` read-only trend (5.5). Splash → teal mark on `#0b1220` (5.6). 5.7 hero tilt skipped.

**Validation:** `npm run typecheck` pass; `npm test` 563/563. Emulator smoke dark/light; tile grid static (no aurora / forecast loop / chevron pulse).

## 2026-06-07 — Reskin Phase 3 + Phase 4 touch-ups (branch: feat/meds-catalog-governance)

**Status:** Phase 3.1–3.4 done. Unified chrome (`reclaimChrome.ts`), transformation paywall + RC offering copy, `InsightQuotaBadge` (10 of 88), premium particle backdrop. Phase 4: logo teal retint, starfield off in light, milestone confetti respects reduced motion. Handoff: `docs/reskin/design-handoff-report.md`.

**Validation:** `tsc` pass; `npm test` 563/563. Sandbox purchase/restore manual on device.

## 2026-06-07 — Reskin Phase 2 complete + Phase 4 touch-up list (branch: feat/meds-catalog-governance)

**Status:** Phase 2.1–2.4 done. Splash square fix (transparent `ReclaimLogo` canvas). Hero loops gated on focus + scroll in-view + reduced motion (`useHeroMotionActive`). Light-theme hero capsule palette in `LifecycleHero`. Phase 4 backlog in `docs/reskin/phase-4-touchups.md` (logo teal re-tint, native splash bg, starfield on light).

**Validation:** `tsc --noEmit` pass; `npm test` 563/563. Emulator: dark home hero + state tiles + glows OK; Appearance light toggle needs manual confirm (ADB chip taps unreliable).

## 2026-06-07 — Reskin Phase 2.1–2.3 (branch: feat/meds-catalog-governance)

**Status:** Fonts + type scale + Dashboard split done. **2.4–2.5 (motion pass) deferred** for user review.

**2.1:** `@expo-google-fonts/schibsted-grotesk` + `hanken-grotesk` via `ReclaimFontsProvider`; splash holds until `fontsReady`; `withReclaimFonts` on Paper theme.

**2.2:** Widened MD3 typescale in `reclaimPaperFonts.ts`; `reclaimTypography` + `appThemes.typography` use display/body families.

**2.3:** `Dashboard.tsx` split — 7 new section components (`DashboardHeroBackdrop`, `DashboardPostOnboardingGuide`, `DashboardStateTiles`, modals, overlay host, snackbar). Logic stays in screen.

**Validation:** `npm run typecheck` pass; `npm test` 563/563 pass. `Dashboard.tsx` ~2526 → ~2342 lines (logic retained in screen).

## 2026-06-07 — Reskin Phase 1 complete (branch: feat/meds-catalog-governance)

**Status:** Phase 1.0–1.4 done. Theme toggle (`appearanceMode`: system/light/dark) persisted in `userSettings`, resolved via `AppThemeProvider` + `resolveAppTheme` + `useColorScheme()`. Settings → Appearance chips. Teal tokens + `domainAccents` in `binaxisColors.ts`.

**Validation:** `npm run typecheck` pass; `npm test` pass (incl. `resolveAppTheme.test.ts`).

## 2026-06-07 — Reskin Phase 1 tokens (branch: feat/meds-catalog-governance)

**Status:** Steps 1.1–1.4 complete (theme toggle 1.0 deferred). Teal primary/secondary (`#53c9ca` / `#72d7d8`), calm error (`#ec5a5e`), `domainAccents` on both themes via `binaxisColors.ts`. Hero/streaks (`CelebrateRow`, `BrainVisualization`, `NodeToBrainConnectors`) read `useAppTheme().domainAccents`. Accent hex swapped in `TagPills`, `MoodFaces`, `NetworkStatusIndicator`; test mock primary updated.

**Validation:** `npm run typecheck` pass; `npm test` 559/559 pass.

**Out of scope (Phase 1):** Theme toggle (1.0); decorative hex in dashboard tiles, logo, mood weather, etc.

## 2026-06-07 — Reskin Phase 0 follow-ups (branch: feat/meds-catalog-governance)

**Status:** `recoveryRestore.test.ts` flake fixed — mock `recoveryProgressRepository` directly (avoids `expo-sqlite` hang via real `loadBlobMirrorForUser`). Both tests pass in ~100ms.

**Reskin brief updated:** Phase 0.3 baseline capture = native/Maestro for pixel PNGs; `docs/reskin/phase-0/` HTML for colour diff. Phase 1.0 adds theme toggle (system/light/dark) before token swap.

## 2026-06-07 — Med catalogue international brand aliases (branch: feat/meds-catalog-governance)

**Status:** ~57 brand/INN alias sets folded into catalogue JSON (`brandNames` / `matchAliases` on existing rows). No regional overlay layer — aliases live in `medCatalog.*.json` only.

**Examples:** Paracetamol→acetaminophen, Salbutamol→albuterol, Lustral/Efexor/Venlor, Pantocid/Topzol, Rivotril, Eltroxin, Nurofen, etc.

## 2026-06-07 — Med catalogue batch 3 expansion (branch: feat/meds-catalog-governance)

**Status:** Catalogue expanded **215 → 305 rows** via `medCatalog.batch3.json` (90 new entries).

**Source:** ClinCalc 2023 Top-200 outpatient prescription gaps + common generics/combos (statins, GLP-1/SGLT2, insulins, hormones, combos like Augmentin/Norco/Advair).

**Files:** `app/scripts/generateMedCatalogBatch3.mjs`, `app/src/data/medCatalog.batch3.json`, `medCatalog.ts` merge + category labels.

**Validation:** `npm run med-catalog-qa` — 0 governance issues; `npm run typecheck` pass; medCatalog tests pass (incl. batch3 match cases).

## 2026-06-07 — Med module Phase 5: catalog_match_key persistence (branch: feat/meds-catalog-governance)

**Status:** Phase 5 complete — stable catalogue link persisted on `Med`; hot paths use `resolveMedCatalogMatch` (key-first, name fallback).

**What changed:** `catalog_match_key` on `Med` + `upsertMed` auto-resolve. `listMeds` in-memory enrich + async backfill. `findMedCatalogItemById` + `medCatalogMatch.ts`. SQL: `app/Documentation/meds_catalog_match_key.sql` (apply in Supabase).

**Validation:** `npm run typecheck` pass; 81 focused med vitest tests pass.

**Med rebuild:** Phases 0–5 complete on `feat/meds-catalog-governance`.

## 2026-06-07 — Med module Phase 4: governed tag fusion (branch: feat/meds-catalog-governance)

**Status:** Phase 4 complete — catalogue tags × user state fusion drives `domainSignals`, detail notes, insight `meds.domainOverlap`, and tag-aware rules.

**What changed:** `medCatalogFusion.ts` + tag→domain maps in `medCatalogGovernance.ts`. `computeMedContextNotes` uses `domainSignals` (removed dead `catalog` input). `InsightContext.meds.domainOverlap` + 3 new `insights.json` rules. All generated fusion copy governance-linted.

**Validation:** `npm run typecheck` pass; 95 med/fusion vitest tests pass.

**Next:** Phase 5 — optional `catalog_match_key` persistence.

## 2026-06-07 — Med module Phase 3: insight SSOT for detail context (branch: feat/meds-catalog-governance)

**Status:** Phase 3 complete — `useMedDetailContext` reads mood/sleep from `InsightsProvider` (`lastContext` + `lastSource`); no duplicate mood/sleep fetches in med-detail path.

**What changed:** `buildMedDetailInsightSignals()` bridge; canonical lookback constants exported from `contextBuilder.ts`. Per-med dose logs still fetched for dose history + adherence signals.

**Validation:** `npm run typecheck` pass; 65 med vitest tests pass.

**Next:** Phase 4 — tag fusion + `domainSignals` + insight rules.

## 2026-06-07 — Med module Phase 2: inline detail panel (branch: feat/meds-catalog-governance)

**Status:** Phase 2 complete — detail renders inline on MedsScreen accordion; no stack push in normal flow.

**What changed:** `MedInlineDetailPanel` composes Phase 1 blocks over `useMedDetailContext`. MedsScreen accordion (one expanded med). `navigateToMeds(focusMedId)`, notifications, and `reclaim://meds/:id` land on MedsHome+expand. `MedDetails` route kept as redirect shell.

**Validation:** `npm run typecheck` pass; 62 med vitest tests pass.

**Next:** Phase 3 — SSOT via `InsightsProvider.lastContext` (remove duplicate mood/sleep fetch in hook).

## 2026-06-07 — Med module Phase 1: detail context + extracted components (branch: feat/meds-catalog-governance)

**Status:** Phase 1 complete — zero behavior change; MedDetailsScreen is thin composition.

**What changed:** `useMedDetailContext(medId)` frozen output `{ med, catalogMatch, profileMode, schedule, doseHistory, contextNotes, domainSignals }`. Four presentational blocks under `components/meds/`. Badge logic centralized in `medProfileMode.ts`. Signal helpers in `medDetailSignals.ts`.

**Validation:** `npm run typecheck` pass; 38 med Phase 1 vitest tests pass.

**Next:** Phase 2 — inline `MedInlineDetailPanel` on MedsScreen (no stack push).

## 2026-06-06 — Training session second-system removal (branch: feat/meds-catalog-governance)

**Status:** Committed + pushed (`ec4a308`).

**What changed:** Removed parallel optimistic position authority from guided training UI. Single source of truth is DB `performed.sets` + `current_exercise_index`, read via React Query and `sessionWorkAuthority.ts`. Writes go through `applySetCompletion()` with RQ cache patches (`sessionQueryPatch.ts`) for instant UI only.

**Key files:** `TrainingSessionView.tsx`, `sessionWorkAuthority.ts`, `applySetCompletion.ts`, `sessionQueryPatch.ts`, `sessionDerivedState.ts`, `guidedNotificationRoute.ts`, `guidedExternalSetDoneTransition.ts`.

**Validation:** `npm run typecheck` pass; 54/54 training vitest tests pass.

**Next:** Optional — route `guidedTrainingNotificationActions.ts` through `applySetCompletion` for one persistence module.

**Audit:** `docs/audits/second-system-removal-verification.md`

## Handover pointer

**Med rebuild session handover:** `docs/handover/meds-module-rebuild-handover.md` — phase status, frozen contracts, Phase 2 file list, validation commands.
