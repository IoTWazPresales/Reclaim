# Awaiting visual approval — PRG-20260917T222550

## N-0085 migration for a skipped set: approved by Warren and applied live (2026-12-25, 19:46 UTC)

`app/supabase/migrations/20261225194637_complete_training_set_late_retry.sql` replaced the function `complete_training_set`. Before, a set logged after a skip could be overwritten with zero when the older skip request was retried late. Now the newer set stays; a deliberate skip still counts. Checked before: the live function was byte-identical to `20261224153802`. Checked after: live source equals the file, permissions unchanged, 380 set logs and 170 session items before and after. Behaviour was tested on a local Postgres, not with a write on the live project.

## N-0088 screens, 1.0.7 (2026-12-25): review on the phone

Renders were made from the real components with the operator's history, in dark and light. Approve or reject on the phone: the three Training tabs, the week list, the short version in the preview, the Progress tab, the share card, and the first screen for new users.

## N-0077 to N-0082 training fixes, 1.0.6 (2026-12-24): UNABLE_TO_VERIFY renders

No renders: no device or running emulator was connected, so `await-approval` was not run. Visible changes to approve or reject on the phone: finish prompt and Reopen card, "Check your rest alerts" card, small "Saved offline" line in place of the offline card, About showing version and commit, no "Checking sign-in..." on the splash. [Phone checks](../training/recovery/evidence/training-fixes-20261224-phone-checks.md).

## N-0072 policy v4 exposures and split preference (2026-11-05)

Wrapper `await-approval` under `R20261104SPLIT` for `.eif/audit/N-0072/renders` (six release-build renders from source `407bb27`; [receipt](../../.eif/audit/N-0072/renders/result.md)). Approve or reject: (1) Session Preview collapses weight confirmations into one named block and hides codes/ids/source paths; (2) weekly region line counts each exercise once per region; (3) setup Weekly split row (Auto / Full body / Upper-Lower, shown only where a policy exists) and its one-line note; (4) new-build doses as shown in the setup dry run. Saved programmes are unchanged; no Save on the operator account. Web beta alias redeployed from merge `c4e13cf` (deployment `kiuocudv7k`).


## N-0070 prescription progression ? runtime review pending (2026-11-03)

The operator approved the reps/load contract and implementation. This is not approval of rendered behaviour. The prospective changes preserve successful loads while advancing reps, increase weight only at the prescribed maximum, and explain repeats/deloads from actual frozen targets. No current-build renders exist; no `await-approval` render registration or visual pass is claimed. Runtime verification is tracked in [HUMAN_CHECKS](HUMAN_CHECKS.md) and the [scoped steps](../training/recovery/evidence/prescribed-progression-human-checks-20261103.md). N-0070 remains open. No deployment or OTA.

## N-0070 granularity and guided-session verification (2026-11-01)

Wrapper `await-approval` succeeded at20:41UTC under `R20261101RELEASEVERIFY` for `.eif/audit/N-0070/android-20261101/release-verification/session-renders` (7 scoped actual screenshots), then released lease. All4 rounded-equality rows satisfy operator granularity rule: unroundedRPE8 working < rawceiling; no raw-ceiling defect. One guided session:6items/16frozen sets match preview; notification+nativehealthFGS observed and retained after resume. Exactly oneBench100x7set persisted in canonical sets and setlog, then Cancel & delete direct checks0session/0items/0logs; original5sessions/14items/18logs preserved. No source/migration/EIF acceptance. [Current receipt](../../.eif/audit/N-0070/android-20261101/release-verification/session-result.md). Numeric OHP90x8/deadlift100x5 retained from earlier confirmations; new standing-barbell variant/correction clarification remains open. This supersedes the rounded-ceiling stop under the operator rule; queue note grants no visual approval or full-node acceptance.

## N-0070 saved setup and rounded-ceiling stop (2026-11-01)

Wrapper `await-approval` succeeded under `R20261101RELEASEVERIFY` at20:06UTC for `.eif/audit/N-0070/android-20261101/release-verification/continued-renders` (12 scoped renders), then released lease. Operator OHP90x8 update saved with Advanced/Bench105x8/Squat100x5/Deadlift100x5; reopened UI and read-only snapshot agree. All28 five-day rows match replay;16/13/17/14/16sets; weekly unresolved/30warnings/0errors. Strict rounded-ceiling comparison fails4rows although all evidence-backed loads remain below raw ceilings; one population default has no own ceiling. STOP before session; no FGS/persistence/deletion verification. No source/migration/acceptance. [Current result](../../.eif/audit/N-0070/android-20261101/release-verification/continued-result.md), [full inventory](../../.eif/audit/N-0070/android-20261101/release-verification/five-day-prescriptions.md). Earlier seven-rep stop is resolved for this input; this entry supersedes its resume blocker. Queue registration is not approval or acceptance.

## N-0070 baseline rep entry stop (2026-11-01)

Wrapper `await-approval` succeeded again under `R20261101RELEASEVERIFY` for `.eif/audit/N-0070/android-20261101/release-verification` (six scoped screenshots), then released lease. Operator supplied Advanced/Bench105x8/Squat100x5/Deadlift100x5/OHP90x7. Setup restricts reps to3/5/8; cannot enter7. Advanced is unsaved draft, weights blank; no Save/session/set. STOP per code-finding instruction. Review the [actual screen and source finding](../../.eif/audit/N-0070/android-20261101/release-verification/baseline-reps-stop.md). No five-day/session verification or EIF acceptance.


## Working-weight release install checkpoint (2026-11-01)

N-0070 partial verification only. Wrapper `await-approval` succeeded under `R20261101RELEASEVERIFY` for `.eif/audit/N-0070/android-20261101/release-verification`, then released the lease. Existing N-0070 heading prevented the wrapper adding another section; this note clarifies the newly registered scope. Installed APK hash matches recorded release; signed-in Training screenshot inspected. Setup awaits exact operator experience and lift inputs. Five-day/session/FGS/persistence/deletion checks remain pending. No acceptance or approval granted. [Partial result](../../.eif/audit/N-0070/android-20261101/release-verification/result.md).

## RA-016 ? new-build load confirmation (2026-11-01)

**Visible changes recorded; Android renders UNABLE_TO_VERIFY.** The operator explicitly excluded Android, live writes, migrations and EIF acceptance. No emulator/ADB/capture methods were attempted and no older render represents this fix. Blank-baseline dumbbell loads now show confirmation instead of copied barbell kilograms. Focus/rest/overlay/edit and notification flows preserve this state; unknown Done cannot log a set. Supported barbell/stack/per-hand sources and old frozen prescriptions retain their behavior. Automated component rendering and separate source review do not constitute Android approval. [Evidence and full changed-exercise list](../training/recovery/evidence/ra016-default-load-units-20261101.md). Manual record only; no EIF acceptance/approval event invoked. Later operator approval remains required before shipping.

## N-0070 Android 2026-11-01 - stopped on load-unit finding

Operator accepted embedded provenance by elimination; Monday-Friday saved with Strength, 40/40/10/10 goals and blank visible baselines unchanged. New weekly review unresolved/33 warnings/0 errors; old replay has different inputs. Runtime reproduces RA-016: Dumbbell Bench Press 60 kg **per dumbbell**, while barbell bench uses shared 60 kg **total bar** default. Stopped before session/set creation; no cleanup needed. Remaining steps incomplete; no acceptance or shipping approval. [Result](../../.eif/audit/N-0070/android-20261101/operator-accepted-result.md). Focused review renders remain local in that directory's `review-renders/`. Public wrapper queue result recorded in the evidence after invocation.


## N-0070 operator-account Android attempt ? 2026-10-30

**UNABLE_TO_VERIFY product visuals and acceptance.** Source `0cecd15`; step 0 confirms history governs shrugs at 17 kg per dumbbell on the valid 1 kg step. One cold boot recovered Android; execution policy rejected the documented app-launch command. No retry or account write occurred. The only screenshot is Android startup, not a Reclaim render. No weekly status/counts, five-day parity, confirmation/leg-press screen, frozen session, guidance, persistence or deletion was verified.

Wrapper `await-approval N-0070 --renders .eif/audit/N-0070/android-20261030` succeeded under `R20261030ANDROID` (stage note sequence 564). This queue registration grants no approval or node acceptance. Review the [attempt and limitations](../../.eif/audit/N-0070/android-20261030/result.md); product visual approval remains pending an executable Android journey.
## D-P2-01 / v2 cap precedence - Android approval pending (2026-10-30)

Source implementation only on `fix/training-confident-ux`, new policy
`weekly-20261030-v3`. No Android was attempted, as explicitly instructed;
**UNABLE_TO_VERIFY** presentation and device persistence. This is a manual
tracking entry, not EIF registration, acceptance, deployment or shipping approval.

Offline captured-profile change, in **each of weeks 1-4**: **Shrugs 3 x 13,
20 -> 17 kg**. All other captured loads/reps unchanged. Sets stay **68/week**;
20 warnings/week persist, including **19 `load_requires_confirmation`** (delta 0).
The separate bench fixture now applies **87.5 kg**, rather than 60 kg, at ten
reps after qualified 80 / 82.5 / 85 kg x 12 history. It is synthetic, not an
additional changed lift in the captured profile. Existing increments are retained.

Operator Android approval steps for a separately authorized device session:

1. Keep existing started/guided work frozen. Review a **new build** using the
   captured profile: inspect the shrugs load, its governing-history explanation,
   all weekly set totals and retained confirmation warnings.
2. With suitable synthetic evidence, verify the bench 87.5 kg fixture. Enter a
   later lower baseline and confirm that baseline governs the next new build;
   reopening setup must retain both entered weight/reps and evidence precedence.
3. Inspect any cap-constrained new build: five/exercise, ten/owner, 24/session,
   60-minute estimate and explicit tighter user caps; shortfalls must appear in
   existing preview/weekly review diagnostics.
4. Resume a pre-existing started/guided session and verify its stored sets,
   weights and guidance remain unchanged. Approve/reject this source checkpoint.

[Before/after rows and gate evidence](../training/recovery/evidence/resolved-policy-implementation-20261030.md).

## R09 / N-0070 - UNABLE_TO_VERIFY, unregistered (2026-10-16)

R09 changes setup validation and weekly completed/frozen/provisional muscle-set copy. Read-only ADB on 2026-10-15 returned no devices; no renders or runtime acceptance are claimed. R11 follow-up: [R09 manual steps](../../.eif/audit/N-0070/R09/human-check.md). The known EIF owner conflict prevents formal attachment/queue registration. Required wrapper tests reproduce it; no ownership repair, bypass, node acceptance or shipping permission is asserted. Branch source/evidence checkpoint only. Stop after R09; do not start R10.

## R08 / N-0070 - UNABLE_TO_VERIFY, unregistered (2026-10-15)

R08 changes the replacement dialog, session-only wording and exercise-specific prescription. A read-only ADB device check returned no devices; no visual approval or Android journey is claimed. Confirmation belongs to R11: [R08 manual steps](../../.eif/audit/N-0070/R08/human-check.md). Current source/evidence is a branch checkpoint only. Existing EIF blocker `LEASE_NOT_OWNER: R20261014R03` prevents attachment and public queue registration; no retry, ownership repair, acceptance or shipping permission is asserted. Distributed cross-device atomicity also remains unverified without an approved database transaction. Stop after R08; do not start R09.

## R07 / N-0070 ? UNABLE_TO_VERIFY, unregistered (2026-10-15)

R07 changes effective session targets and their explanations. ADB `devices`
returned an empty list; no render or Android/watch delivery is verified. Steps:
[unregistered R07 device checks](../../.eif/audit/N-0070/R07/human-check.md).
The established `LEASE_NOT_OWNER: R20261014R03` blocker prevents EIF attachment
and queue registration. This is a manual tracking note, not successful public
registration, operator approval, criterion acceptance or shipping permission.
No repeated governance investigation or bypass was attempted. Source evidence:
[R07 result](../../.eif/audit/N-0070/R07/result.md). Stop after R07.


UI that changed what the user sees. Production chrome redesign (N-0030) stays parked.

**Operator approval, 2026-10-05.** The operator approved the queued review for N-0007, N-0016, N-0018, N-0028, N-0032, and N-0058, accepted the 1.0.5 / versionCode 15 client (N-0010), and waived the remaining OEM 15-minute battery check (N-0025) on the emulator rest-in-idle evidence. Ledger `status` was tried with `--run R20260930C` and still returned `LEASE_NOT_OWNER`, so these approvals are the human record. They are not ledger `complete` events. N-0018 and N-0058 were not exercised on the device. N-0007's empty-query spinner was not reproduced on the device. N-0047 is not part of this approval.

## N-0033 why this session

Home's training tile, and the workout action when training is next, name the
stored week and the stored day. A run day says today's plan is a run. A hybrid
day says a run is also on that day. An open session says it is already started.
A finished session says it is finished. A rest day says no session is on today's
plan. The chrome is unchanged.

**Renders:** captured 2026-10-01 on emulator-5554, signed in, gesture navigation.
The training tile reads **Upper day** and **Week 1 of 4. Today's plan is Upper
(Shoulders/Arms).** Local shot: `.eif/audit/N-0033/training-tile.png`. The
priority card was the medication dose, so the sentence is on the training tile.

**Approve?** N-0033

## N-0035 association chips

Opening **Why this?** on an insight shows chips for sleep, mood, and a training
session. The wording is "Associated with". Nerd mode is not required. Receptor
names are not the chip.

**Renders:** captured 2026-10-01 on emulator-5554. Home's sleep-shortfall insight,
**Why this?** open, shows **Associated with sleep**. Mood and session chips are
absent on that card because those domains are not in the suggestion. No receptor
name. Local shot: `.eif/audit/N-0035/why-chips.png`.

**Approve?** N-0035

## N-0034 technique figures

Exercise details now draws the stick figure from the exercise's first movement
intent. Glute-ham raise hinges. A carry stays upright. Bench dips extend the
elbows. Muscle-ups pull from overhead. The figure is still one pose per
movement, not a separate drawing for each exercise.

**Renders:** 2026-10-01 emulator-5554. Dumbbell Shoulder Press opened from the live session and the figure is labeled **Overhead**, with the arms in a press. Glute-ham raise, farmer's walk, bench dips, and muscle-ups were not opened. Shot: `.eif/audit/N-0034/figure.png`.

**Approve?** N-0034

## N-0042 run session

A running day opens a session whose header says **Run** instead of a set pill.
**Save home** stores the latest phone fix as the privacy point. Points within
200 m of that fix are left off the saved route. The cue is a run notification
with no set-Done action. Strength sessions do not ask for location.

**Renders:** UNABLE_TO_VERIFY. The emulator was not available on 2026-09-30.
Metro was not rebuilt and the app was not reinstalled.

**Approve?** N-0042

## N-0022 experience chips

Training setup, Constraints & Injuries, now shows Beginner, Intermediate, and
Advanced. The line under the title says training experience sets starting
loads, and beginner is used until you choose otherwise. On emulator-5554 the
existing profile had no stored level, so Beginner opened selected. Intermediate
was selected on screen, then Exit, so the live program was not rewritten.

**Renders:** `.eif/audit/N-0022/constraints.png` and `.eif/audit/N-0022/experience-intermediate.png`

**Approve?** N-0022

## N-0067 insight category headings

Insight cards no longer title-case internal source tags into category lines.
`sleep_serotonin`, `sleep_breath_vagal` and `mood_dopamine` display Sleep,
Breathing and Mood. Stored tags, rules, routes and telemetry are unchanged.
Chemistry chips remain N-0035.

Renders: **UNABLE_TO_VERIFY** on 2026-09-29 — no attached ADB device and Metro
was unreachable. Steps: `baseline/N0067_DEVICE_CHECK.md`. Ordinary and large-text
captures are still required. Source tests are not this approval.

## N-0060 notification intent races

Concurrent intent writes no longer replace each other's document. Delivery
acknowledgement is awaited and checks prompt revision; a late old delivery cannot
mark a newer prompt fired. Replacement prompts have distinct schedule identity.
Native timing/watch-alive acceptance remains **UNABLE_TO_VERIFY**; steps are in
`baseline/N0060_DEVICE_CHECK.md`. N-0017/N-0059/N-0061/N-0066 remain separate blockers.

## N-0064 medication empty-state coaching

The first-medication coach is hidden when medications exist, while the list is
loading/refetching, or when a read fails. Existing empty-list coaching and its
actions remain; list failures now reach the existing error UI, not a fake empty
result. No medication/dose data or reminder behavior changed.

Renders: **UNABLE_TO_VERIFY**; steps `baseline/N0064_DEVICE_CHECK.md`. Prior retained
AVD evidence showed the contradiction; after evidence is still required.

## N-0062 mood save outcome and draft preservation

After persistence succeeds, a failed summary refresh now reports that the check-in
was saved and does not request another save. New note edits made during saving are
preserved. Genuine persistence failures still preserve the draft and permit retry.

Renders: **UNABLE_TO_VERIFY** — no attached AVD / reachable Metro on 2026-09-28.
Steps: `baseline/N0062_DEVICE_CHECK.md`; expected renders `.eif/audit/N-0062/`.
No runtime journey is claimed. Final operator approval remains required.

## N-0007 training loading query truth

**What changed:** If `activeSessionId` is set and the session query **settles empty**, Training no longer stays on the “Opening session…” spinner. The id is cleared and the today list returns. Error still shows Try again + Back to training. Pending still shows spinner + Cancel.

**Renders:** AVD capture **UNABLE_TO_VERIFY** this pass (no logged-in HEAD session). Source + vitest: `app/src/lib/training/activeSessionQueryTruth.ts`.

**Approve?** N-0007

## N-0016 stale session timer (guided overnight trap)

**What changed:** Stale “Resume this session?” no longer shows a 15h+ header clock or blocks the whole app. Header shows **Paused** while the prompt is open; **Resume** starts a fresh display clock from now (`started_at` unchanged); **Minimize** / backdrop dismiss uses the existing session minimize path; dialog is dismissable.

**Renders:** 2026-10-02 emulator-5554, 3-button. An existing session from 10/1/2026, 6:25:26 PM opened on Barbell Curl with the header **Paused** and the dialog **Resume this session?** Buttons: Minimize, Save & close, Resume. A tap outside returned to the Today list and left the session in progress. Resume showed **0:04**. Footer Minimize left the session in progress. It was not deleted and no set was logged. Local shots: `.eif/audit/N-0016/stale-dialog.png`, `stale-minimize.png`, `stale-resumed.png`.

**Approve?** N-0016

## N-0046 S1 separate account deletion and data reset

**What changed:** Settings and Data & privacy now explicitly say "Delete account", warn that it cannot be undone, suggest exporting first, and explain that returning requires a new account. Missing server functions no longer fall back to a partial wipe. Confirmed deletion signs out before onboarding reset; device-cleanup failures are reported separately. Review in the final build as requested; no intermediate approval stop.

**Renders:** `.eif/audit/N-0046/product-renders/privacy-screen.png`,
`privacy-bottom.png`, `delete-confirm.png`, and `after-cancel.png`.

The canonical app rendered the Data & privacy account-removal copy and native destructive
confirmation. Cancel returned safely without deleting the signed-in account. This is
visual/cancel-path evidence only; N-0047 still owns the verified throwaway deletion and
zero-row/auth-absence proof.

**Approve?** N-0046

## N-0058 Bind account deletion and cleanup to confirmed identity across auth races

**What changed:** N-0058 binds deletion to the confirmed account and blocks navigation/new sign-in through device cleanup. The busy screen uses a live-region/busy accessibility state. 900 tests pass; actual AVD rendering remains UNABLE_TO_VERIFY (N-0056 EOF/ANR). Device steps: `baseline/N0058_DEVICE_CHECK.md`. Review in Warren's final build; no intermediate approval stop.

**Renders:** `.eif\audit\N-0058 (UNABLE_TO_VERIFY — renders missing)`

**Approve?** N-0058

## N-0018 C-N mood check-in submit lock

**What changed:** N-0018 Mood Save now ignores concurrent presses synchronously and shows Saving/disabled/busy until the existing callback ends. Rendered component tests cover repeated taps, rerender and failure retry. Full suite 904/904. AVD UNABLE_TO_VERIFY under N-0056; steps in `baseline/N0018_DEVICE_CHECK.md`. Final-build review; no intermediate stop.

**Renders:** `.eif\audit\N-0018 (UNABLE_TO_VERIFY — renders missing)`

**Approve?** N-0018

## N-0032 C-M med curation-tier gate

**What changed:** N-0032 separates unreviewed catalogue matches from documented content reviews in the profile and education section. All 357 existing rows remain unchanged/unreviewed; no reviewer provenance invented. Missing/invalid review metadata cannot enable curated mode. 918/918 tests pass. AVD UNABLE_TO_VERIFY under N-0056; steps in `baseline/N0032_DEVICE_CHECK.md`. Review in the final build; no intermediate stop.

**Renders:** `.eif\audit\N-0032 (UNABLE_TO_VERIFY — renders missing)`

**Approve?** N-0032

## N-0028 C-L associated-with copy sweep

**What changed:** Mood's Related patterns label and targeted insight, glossary, catalogue and calendar-hint text now use observational language. Removed blanket missed-dose instructions. Full 923/923, types 0, dual-path 27/27; no rule contracts or catalogue metadata changed. AVD unavailable; exact final review steps in `baseline/N0028_DEVICE_CHECK.md`. No visual pass claimed.

**Renders:** `.eif\audit\N-0028 (UNABLE_TO_VERIFY — renders missing)`

**Approve?** N-0028

## N-0065 Review unsupported health certainty in static insight copy

**What changed:** Reviewed all 89 static insights; changed 242 message/action/why fields in 84 records without changing rules, identifiers or routes. Unsupported health certainty and generic medication timing instructions replaced with logged observations and appropriate referrals. Source commit 70424cc / EV-0041. Focused 34/34, types 0, audit 27/27; full retry 953/953 with 30-second timeout allowance. Default run's three 5-second timeouts remain N-0052. N-0067 category headings and N-0035 chips remain separate work. No rendered pass; exact steps in baseline/N0065_DEVICE_CHECK.md.

**Renders:** 2026-10-02 emulator-5554. Home's daily signal is `sleep-debt-accumulating`. Category line **Sleep**. Message: "Your recorded sleep shortfall estimate is over six hours." Suggested next step: "Review the entries and the sleep target used for this estimate." Why: "A calculated shortfall depends on recorded sleep and the reference target. It does not measure cognitive impairment." Chip: **Associated with sleep**. Local shots: `.eif/audit/N-0065/why2.png`. The named cards `sleep_serotonin`, `sleep_breath_vagal`, and `mood_dopamine` were not on screen.

**Approve?** N-0065

## N-0059 Centralize native notification cancellation and remove cancel-all escape path

Scheduled create and cancel now stay in NotificationScheduler. Reminder clears
edit intents and reconcile. Open training, mindfulness, and meditation guidance
is kept. Settings buttons say "Clear reminder notifications". Source tests do
not prove the device. Steps: `baseline/N0059_DEVICE_CHECK.md`.

**Renders:** `.eif\audit\N-0059 (UNABLE_TO_VERIFY — renders missing)`

**Approve?** N-0059

## N-0020 C-R F1 canonical muscle taxonomy

**What changed:** The weekly sets line buckets primary muscle tags through a closed taxonomy. Previously dropped regional tags, including `core`, now count toward Chest, Back, Shoulders, Arms, Legs, or Core. `cardiovascular` and `full_body` stay out of those six labels. Catalogue strings are unchanged. The line still adds one count per primary tag.

**Renders:** `.eif\audit\N-0020\product-renders` (UNABLE_TO_VERIFY — renders missing). Home was on screen; UI dump could not get an idle state, so the session preview was not opened. That is not acceptance of the line.

**Approve?** N-0020

## N-0070 Training decision integration and evidence contracts

**Status:** pending operator review; this queue note grants no approval.

**Renders:** `.eif/audit/N-0070/R02/correction-20261018 (UNABLE_TO_VERIFY — no PNG/JPEG image artifacts)`

**Approve?** N-0070


### R02 correction scope ? 2026-10-18

The N-0070 queue entry above covers the corrected R02 running preview in source b7644d1: actual prescribed run minutes, distance/pace qualification, honest unavailable state and confirmation wording. Public await-approval succeeded and recorded no PNG/JPEG images, UNABLE_TO_VERIFY. Follow `.eif/audit/N-0070/R02/correction-20261018/visual-steps.md`; scoped visual approval grants no full-node acceptance or completion. Nothing ships until operator approval.

## N-0072 50/50 routine policy fix and split preference

**Status:** pending operator review; this queue note grants no approval.

**Renders:** `.eif/audit/N-0072/renders; image artifacts=[{"path": ".eif/audit/N-0072/renders/03-training-week.png", "sha256": "e2d88aa3c032b2a93a63e3ece839b940c0b89ce0b43f96bf3d2a631d877f298f"}, {"path": ".eif/audit/N-0072/renders/05-preview-mon-review.png", "sha256": "962f0209f615c87b4f9dfbb7edb6338350cbd50753ff794aa8a9b9da3f96160b"}, {"path": ".eif/audit/N-0072/renders/06-preview-mon-exercises.png", "sha256": "d93d2d82fb51055513b89a69a7c5cc321a5be5ae9fe034cfa2cd27603b001935"}, {"path": ".eif/audit/N-0072/renders/08-setup-outcome-preview.png", "sha256": "432143dcccd1ca705c754e137fbab12d46f0e2100bd1f601c0c5583e40fbdc74"}, {"path": ".eif/audit/N-0072/renders/11-setup-upper-lower-selected.png", "sha256": "597e9a55c727284790079f227b4143071ae9a5942f20c87da2b4d3d599df9be7"}, {"path": ".eif/audit/N-0072/renders/12-setup-upper-lower-outcome.png", "sha256": "ab4a0aaf9aea2c4442aaf91366149c64d6729d567536e6383fa75c244c8bcd18"}]; authenticity and visual quality UNVERIFIED`

**Approve?** N-0072
