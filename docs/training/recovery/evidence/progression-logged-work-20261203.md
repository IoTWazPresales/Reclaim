# N-0076 — Progression from real logged work (Package B), 2026-12-03

Branch `fix/training-confident-ux`, on top of N-0075 (`d9a7d22`). Model: Claude Opus 5.5. Policy and citations: `docs/training/ROUTINE_AUDIT.md`, "Progression from logged work N-0076 (2026-12-03)". No database writes, migrations, Supabase settings or device interaction.

## What changed

| Item | Rule | Where |
|---|---|---|
| B1 capacity evidence | A complete session whose only barrier is `mixed_loads` (external-load mode, every planned set logged) is capacity evidence. Governing set = hardest set (highest RPE, else last) at the heaviest load that met its target reps. RIR-aware e1RM; an unrated set above the prescription counts `ABOVE_PRESCRIPTION_UNLOGGED_RIR` = 0. Next load = `epleyRpe8WorkingWeight` at the target reps, floored to the step, capped at that heaviest load. Upward only. Sets above `CAPACITY_OUTLIER_RATIO` = 1.5 × previous best are ignored and flagged. Never counts toward hold streaks, deload or stagnation. Counts as qualified for `governingLoadEvidence`, `baselineGoverns` and the N-0074 follower window. | `progression.ts` (`isCapacityEvidence`, `capacityFromPerformance`, `capacityReferenceE1RM`, `decideFromTimeline`, `decideDoubleProgression`, `deriveFollowerDecision`, `governingLoadEvidence`, `baselineGoverns`, `setRepsInReserve`) |
| B1 trace | `DoubleProgressionDecision.capacity` and `decisionTrace.capacityEvidence` (governing set, heaviest target load, next load, applied flag, previous best, ignored sets). Present only when capacity evidence exists, so earlier builds and replays are unchanged. | `progression.ts` `capacityTraceField`; `allocatedProgramSession.ts`, `balancedHypertrophy.ts`, `engine/index.ts`; `types.ts` |
| B2 uniform different load | Every planned set at one logged load ≠ prescription → that load is the basis (A3 extended to external loads). Heavier + every target met + no RPE above 8 → success at that load (double progression from it). Otherwise repeat at the logged load. | `decideDoubleProgression` |
| B3 load confirmation | Most recent session's most common logged load (tie → lower) confirms the exercise, also for incomplete or mixed sessions. Never asked twice once a load is logged. | `decideDoubleProgression`, `mostCommonLoggedLoad` |
| B4 equipment steps | Training settings: dumbbell step (0.5/1/2/2.5 kg) and smallest barbell jump (0.5/1/1.25/2.5/5 kg, both sides), stored in the existing user settings (`settings:user:v1`, scoped + legacy). `getExerciseIncrementKg` reads them; lower-body barbell = 2 jumps. Defaults = today's values. Applied on every settings read/write, before history loads (`loadTrainingPerformanceSeed`) and before setup save builds. | `exerciseLoadingProfile.ts` (policy block, `configureEquipmentSteps`), `userSettings.ts`, `trainingProgramPerformanceSeed.ts`, `TrainingSetupScreen.tsx`, `SettingsScreen.tsx` |
| B5 | Sessions at exactly the prescription: unchanged double progression. | — |

## Fixture results (tests only; `progressionFromLoggedWork.acceptance.test.ts`)

| Fixture | Prescribed / setup | Logged | Expected | Actual |
|---|---|---|---|---|
| bench benchmark (Mon) | 4×5 @97.5 (strength exposure, operator baseline) | 100×5, 105×5, 110×5@8, 110×5@10 | 102.5×5, governing 110×5@10 | **102.5×5**, governing 110×5@10 (RIR 0, e1RM 128.3) ✓ |
| bench follower (Wed) | hypertrophy exposure following Monday | — | report | **95×8** (`follow_benchmark`; 128.3 e1RM at 8 reps, RPE 8, floored to 2.5) |
| t_bar_row | 3×7 @45 | 45×7, 50×7, 60×7@9 | 57.5×7 | **57.5×7** ✓ |
| barbell_curl | 3×12 @20 | 25×12, 30×12, 20×12 (no RPE) | 27.5×12 | **27.5×12** ✓ (30×12 unrated above prescription → RIR 0) |
| cable_crunch | confirmation needed | 30×12, 30×12 (2 of 3) | 30, no confirmation | **30×12**, not asked ✓ |
| calf_raises | confirmation needed | 105×12, 106×12, 105×12 | 105, no confirmation | **105×12**, not asked ✓ |
| uniform load | 97.5 prescription | 4×5 @100 (no RPE; and RPE 8) | 100×6 | **100×6** both ✓ |
| typo set | 4×5 @100 | 100×5, 100×5, 600×5, 100×5 | ignored and flagged | **600×5 ignored and flagged** (reason + `capacityEvidence.ignoredSets`); remaining sets at the prescription → repeat 100×5 ✓ |
| lateral_raises | exact prescription | — | unchanged | **9…16 @10 kg, then 11 @11 kg** — identical at `d9a7d22` and with Package B (`.eif/audit/N-0076/gates/v5-and-lateral-identity.txt`); the brief's 12→16 segment is inside this sequence ✓ |
| v1–v5 replay | — | — | byte-identical | v2–v4: `frozenPolicyReplay` pass; v1: historical-replay suites pass (rules gated off for `prescriptionPolicy: 'v1'`); v5: all five operator v5 builds (plan + four week proposals) hash-identical before/after ✓ |

No fixture differed from the expected numbers.

## Decisions and deviations

- **Added bodyweight (B2):** "heavier with targets met = success" is applied to external-load modes only. Applying it to added bodyweight broke the approved N-0074 S7 acceptance (pull-ups prescribed at bodyweight, logged 4×12 at +10 kg: N-0074 prescribes 4×8 at +10, B2-everywhere gave 4×9 at +10). The brief extends A3 *to* the external-load modes and forbids touching N-0074, so added bodyweight keeps its A3 repeat.
- **Outlier ratio 1.5:** chosen as an entry-error guard. Reference = max(saved baseline, earlier qualified sessions, the prescription's own RPE 8 estimate). The curl fixture's genuine jump is 1.43 × its reference, so a lower ratio would have discarded real work; a typo with an extra digit is several times the reference.
- **Unrated-above-prescription RIR 0 everywhere:** `setRepsInReserve` applies it to any set above a known (> 0) prescribed load, so uniform heavier sessions without RPE also count as all-out in load evidence. This only lowers e1RM estimates.
- **Capacity scope:** complete sessions only (all planned sets logged, session ended). Incomplete mixed sessions are not capacity evidence; they still repeat. User weight edits do not mark a set "adjusted" (only accepted autoregulation suggestions do), so capacity does not filter on `adjusted`.
- **Equipment-step plumbing:** module-level engine configuration set from user settings (every read/write) rather than threading a parameter through ~40 call sites. Invalid stored values fall back to defaults. Replays and tests run at defaults.

## Gates

- Focused: `progressionFromLoggedWork.acceptance.test.ts` (20), `progressionExposures.acceptance.test.ts`, `frozenPolicyReplay.test.ts`, then all of `src/lib/training` (93 files): pass after the added-bodyweight correction above.
- `npm run typecheck`: 0 errors.
- Full suite, sequential shards: shard 1 381/56 files, shard 2 444/55, shard 3 588/55, shard 4 356 + 1 skipped/55 → **1,769 passed, 1 skipped, 0 failed, 221 files**. No shard hung; no re-runs.
- `npm run audit:training-dual-paths` (Git bash): **31 passed, 0 failed**; `rg` not on PATH, Cursor's bundled ripgrep prepended.
- v5 / lateral before-after probe: `.eif/audit/N-0076/gates/v5-and-lateral-identity.txt` (temporary detached worktree at `d9a7d22`, removed afterwards; probe test files not committed).
- Logs: `.eif/audit/N-0076/gates/`.
