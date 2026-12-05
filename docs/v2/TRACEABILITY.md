# Requirements-to-tests register (live)

Companion to `docs/18-requirements-traceability.md`. Only rows with executed tests are listed; everything else in docs/18 is still SPEC. "Reference" means the standalone Python engine; nothing here is integrated into the app or published unless the Integrated column says so.

Commands:
- Contract: `python3 -m unittest discover -s tests -p "test_*.py"` (17 tests)
- Reference: `cd reference-engine/v2 && python -m unittest discover -s tests -p "test_*.py"` (numpy 2.3.5; 134 tests as of 5 Dec, of which earlier breakdown: ACR 45, FRE 36, AME 24, competition 12, pipeline 10)
- App: `npx vitest run`

| Requirement | Test ID (docs/18) | Source | Executed tests | Integrated in app |
|---|---|---|---|---|
| CONST-01, ACR-001 | MAT-001 | `mmc_ref/acr.py::fit` | `test_acr.NeutralStart` (3) | No |
| ACR-002 | MAT-002 | `mmc_ref/likelihood.py::match_loglik` | `test_acr.Likelihood` (7), `ScoreAwareness` (3) | No |
| ACR-003 | MAT-003 | `acr.py::fit` | `Likelihood.test_MAT003…`, `Integrity.test_MAT003…` (2), `Temporal` (1) | No |
| ACR-004 | MAT-004 | `acr.py::fit`, `explain` | `Network` (6), `IdentifiabilityOverTime` (7) | No |
| ACR-005, ACR-006 | MAT-005 | `acr.py` (covariance, classes, prediction) | `Uncertainty` (3), `Confidence` (3), `IdentifiabilityOverTime` | No |
| ACR-005 lifecycle, ACR-007, 16 | MAT-006 | `acr.py::publish`, `mmc_ref/pipeline.py` | `Integrity.test_MAT006…`, `test_pipeline` (10) | No |
| 02 Validation, VAL-01 (synthetic part) | VAL-T01 (part) | `mmc_ref/validate.py`, `scaling.py`, `baselines.py` | `runs/validate-2026-12-02`, `runs/scaling-2026-12-02`, `runs/legacy-v1-repro-2026-12-02` | No |
| FRE-001 | FRE-T01 | `mmc_ref/fre.py` (eligibility, intervals) | `test_fre.TimeLedger` (8) | No |
| FRE-002 | FRE-T02 | `fre.py::advance`, `start`, `finish` | `test_fre.StartLedger` (6), W5 cases | No |
| FRE-003, FRE-004 | FRE-T03 | `fre.py::fairness_tier`, `priority_order`, `select_fair` | `test_fre.BucketsAndProtection` (11), W6 cases | No |
| FRE-005, FRE-006 | FRE-T04 | `fre.py` (cutoff, grace, decline, closure) | `test_fre.Cutoff` (4), `Integrity` (3), W9 | No |
| AME-001 | AME-T01 | `mmc_ref/ame.py::propose` | `test_ame.Joint` (opening seeded, no elite court) | No |
| AME-002 | AME-T02 | `acr.py::session_challenge_index`, `pipeline.py::sci_for_session`, `ame.py` (K term) | `test_acr.ChallengeIndex`, `test_pipeline`, `test_ame.Quality` (challenge) | No |
| AME-003 | AME-T03 | `ame.py` (objective 4, 6) | `test_ame.FairnessFirst` (cross-pairing, four players, W5) | No |
| AME-004 | AME-T04 | `ame.py::propose` (exhaustive and bounded) | `test_ame.Joint.test_AME_T04…` (oracle, 25 instances), `Quality` (7) | No |
| AME-005, AME-006 | AME-T05 (part) | `ame.py::fallback`, `approve`, `match_quality` (I term) | `test_ame.Approval` (4), `Quality` (information gain) | No |
| COMP-002, 11.9, 12.3 | COMP-T02 | `mmc_ref/competition.py`; port `src/domain/competition.ts` | `test_competition` (12); `tests/domain/competition.test.ts` (42, incl. 36 parity cases) | **No** (module built, not used by the screens) |
| COMP-001 | COMP-T01 | `src/domain/scoring.ts::validateSetScore` | `tests/domain/boundaries-coach-standings.test.ts` | Yes |
| 13 registry | — | `pipeline.py::configs_from_registry` | `test_pipeline.Registry` (engine defaults equal `parameters.json`) | No |
| Pilot separation (17, CONST-10) | — | `src/web/local/store.ts` (`phase`), `Season.tsx` | `tests/personal/backend.test.ts` (backup carries `phase: pilot`) | Yes |
| Backup and restore (PRD-012 part) | OPS-T01 (part) | `src/web/local/backend.ts` | `backend.test.ts` ("a full history survives backup → wipe → restore…"), audit D1/D2 | Yes |
| Addendum: production cleanup 1–9 | OPS-CLEAN | `src/web/local/cleanup.ts`, `backend.ts::cleanDemoData`, `importBackup` guard, `src/web/mode.ts`, `scripts/build-pages.mjs` | `tests/personal/cleanup.test.ts` (9), `scripts/check-isolation.mjs` (11), audit A0, P0–P4 | Yes |
| Addendum: attendance lifecycle 1–8, 11, 12 (legacy engine) | OPS-LIFE | `src/domain/engine.ts`, `decide.ts` | `tests/personal/lifecycle.test.ts` (26) | Yes (legacy engine) |
| Addendum: lifecycle on the V2 engine | FRE-T01…T04 | `mmc_ref/fre.py` | `test_fre.OperationsAddendum` (4) and the rest of `test_fre` (36 in total) | **No** (reference only) |
| Addendum: lifecycle 9, 10 (ACR for new and returning players) | MAT-001, MAT-004 | `mmc_ref/acr.py` | `test_acr.NeutralStart`, `IdentifiabilityOverTime` | **No** (no rating in the app) |
| Addendum: operational exceptions | OPS-EXC | `decide.ts`, `src/web/pages/Live.tsx` | `lifecycle.test.ts` ("operational exceptions…", 5), e2e court loss | Yes (legacy engine) |
| Addendum: attendance control panel, empty states | OPS-UI | `Live.tsx::PlayersPanel`, `AddPlayerSheet`, `Season.tsx`, `Personal.tsx` | audit W1, P4, H1 (44 px), 320 px checks | Yes |
| Containment | — | `src/server/views.ts`, `src/web/pages/*` | `backend.test.ts` (no rating exposed), audit F3 | Yes |

Not yet covered by any executed test: closed-loop policy simulation (Gate 3 targets), AME-T05 calibration share, COMP-T03 (V2 state names, disputes), E2E-T01 against V2 engines, SEC-T01/T02 (tenant RLS, scorekeeper), OPS-T01 offline and solver-failure drills in the app, OPS-T02, VAL-T01 on real pilot data. TypeScript parity exists for the competition engine only. Known assumptions and gaps: `architecture-decisions/004-reference-engine-assumptions.md`.


## V2 integration branch (`v2-integration`), 2 December 2026

Not on the live app. "In app" below means on this branch, behind the V2 rule switch (off by default) or hidden. This section supersedes the "Integrated in app" column above for the rows it repeats.

Commands and results on this date:
- `npx vitest run`: 370 of 370 (20 files)
- `cd reference-engine/v2 && python -m unittest discover -s tests`: 130 of 130
- `python3 -m unittest discover -s tests -p "test_*.py"`: 17 of 17
- `npm run check:isolation` 11 of 11; `npm run audit:personal` 32 of 32; `npm run audit:account` 10 of 10; `npm run e2e` 5 of 5

| Requirement | Source | Executed tests | In app (branch) |
|---|---|---|---|
| FRE-001 to FRE-006: TypeScript equals reference | `src/domain/v2/fre.ts`, `frac.ts`, `det.ts` | `tests/domain/v2-fre-parity.test.ts` (44; 40 scenarios, 1,890 steps) | Yes, shadow always; decides when switched on |
| FRE lifecycle in the app (addendum 1 to 12) | `src/domain/engine.ts::mirror`, `v2/advisor.ts` | `tests/personal/lifecycle-v2.test.ts` (18) | Yes, behind the switch |
| AME-001 to AME-006: TypeScript equals reference | `src/domain/v2/ame.ts`, `likelihood.ts`, `gh.ts` | `tests/domain/v2-ame-parity.test.ts` (44; 309 proposals, 52 bounded) | Yes, behind the switch |
| AME in the app: joint proposal, winners split, variety, fairness first, frozen record, organizer team change | `v2/advisor.ts::ameProposal`, `decide.ts` | `tests/personal/matchmaking-v2.test.ts` (8) | Yes, behind the switch; neutral skills |
| ACR-001 to ACR-006: TypeScript equals reference; locked rules | `src/domain/v2/acr.ts` | `tests/domain/v2-acr-parity.test.ts` (49; 42 histories) | **No display.** Shadow only |
| VAL (real-data evidence, aggregate) | `src/domain/v2/shadow.ts` | `tests/domain/v2-shadow.test.ts` (6) | Organizer download only; no ratings |
| COMP-002, 11.9, 12.3, publication and revision | `src/domain/competition.ts`, `src/server/views.ts::competitionView`, `backend.ts::publishStandings` | `tests/domain/competition.test.ts` (42), `tests/personal/competition-app.test.ts` (7) | Yes |
| 07 UI: public home, rankings, players, Court TV; containment | `src/server/publicView.ts`, `src/web/pages/Board.tsx`, `Public.tsx` | `tests/personal/public-view.test.ts` (6), e2e "standings and public read-only link" | Yes (organizer device; public link in server mode) |
| Assisted mode: swap players at the court, players choose pairs, winners stay split unless a reason is given | `src/domain/decide.ts` (`swapPlayers`, reserve), `replay.ts`, `Live.tsx` (`SwapSheet`, `PairsPicker`) | `tests/personal/swap.test.ts` (12, both engines), audit S1, S2, T1 | Yes |
| Strategic supplement (lab, Performance Index, identity, registration, multi-community) | see `docs/strategy/TRACEABILITY.md` | `tests/lab/lab.test.ts` (15), `tests/domain/v2-performance.test.ts` (10), `test_performance.py` (4) | Lab and index: offline only. Rest: proposed |
| Delete a session with a visible record (ADR-005 no. 15; "no hidden deletion") | `src/web/local/backend.ts` (`deleteSession`), `store.ts` (`SessionDeletion`), `Season.tsx`, `Audit.tsx` | `tests/personal/delete-session.test.ts` (5), `audit:personal` X1 | Yes (phone app only) |
| E2E-T01 (synthetic, all engines) | `reference-engine/v2/mmc_ref/integrated.py` | `runs/integrated-2026-12-03/RESULTS.md`, `runs/integrated-2026-12-02-regression/4w` | Reference only |

Still not covered by any executed test: AME-T05 calibration share, COMP-T03 (disputes, V2 state names), SEC-T01/T02 beyond the 13 server integration tests, OPS-T01 offline reconciliation, OPS-T02, VAL-T01 on real pilot data, consecutive-set limit. Assumptions and gaps: ADR-004 and ADR-005.
