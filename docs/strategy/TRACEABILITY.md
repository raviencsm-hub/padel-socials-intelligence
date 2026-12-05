# Strategic supplement: requirements to source and tests

Date: 5 December 2026. Adds to `docs/18` and `docs/v2/TRACEABILITY.md`. Status words as in `IMPLEMENTATION_ROADMAP.md`. A row without a test is not claimed to work.

Commands run for this register (5 December, branch `v2-integration`):

- `npx vitest run`: 400 of 400 passed (23 files).
- `cd reference-engine/v2 && python -m unittest discover -s tests`: 134 of 134 passed.
- `npx tsx lab/run.ts --set dev --runs 100 ...` and `--set heldout --runs 100 ...`: see the run folders.

| ID | Requirement (source section) | Source | Tests or evidence | Status |
|---|---|---|---|---|
| STR-01 | Four sessions, three courts, four hours, existing roster size, virtual clock (02) | `lab/season.ts`, `lab/run.ts` | `tests/lab/lab.test.ts` (15); run manifests | Built |
| STR-02 | Lab isolation: no production storage, credentials, restore path (02; Cowork 1) | `lab/` imports only `src/domain` | `lab.test.ts` "lab isolation" (3) | Built |
| STR-03 | Pseudonyms in every export; no real identifier (02) | `lab/run.ts` roster aliases | `lab.test.ts` alias checks | Built |
| STR-04 | Equal 1.00 start in every run (02) | `src/domain/v2/acr.ts` prior; week-1 predictions exactly even | `lab.test.ts` "everyone starts from the same prior" | Built |
| STR-05 | Results from hidden abilities, not from standings or streaks; archetypes permuted per run (02, 03) | `lab/model.ts` | `lab.test.ts` "lab generator" (3) | Built |
| STR-06 | Independent and misspecified generators; set length varies with score (03) | `lab/model.ts::playSet` | `lab.test.ts`; duration is a declared assumption | Built |
| STR-07 | At least 100 runs, recorded seeds, held-out seeds (02) | `lab/run.ts::SEED_SETS` | `lab/runs/2026-12-05-dev`, `-heldout` manifests | Built |
| STR-08 | Deterministic replay of a scenario (Code prompt 2) | `lab/run.ts --replay` | `lab.test.ts` "same seed gives the same run" | Built |
| STR-09 | Active engine versions verified; legacy never presented as V2 (02, 11) | manifest `activeEngines`; `versions.rotationEngine` in each result | `lab.test.ts` "the two arms are what they say", "legacy arm is labelled legacy" | Built |
| STR-10 | Competition: one point per win, recount, corrections, shared ranks, unequal opportunity reported (04) | `lab/season.ts` competition block; `src/domain/competition.ts` | 0 mismatches in 660 runs; `lab.test.ts` hard invariants (4), corrections (1) | Built |
| STR-11 | Fair rotation measures: debts, court time, starts, waits, bypasses, utilization booked and usable (04) | `lab/season.ts` per-session block | Report tables; usable-time definition is a candidate | Built |
| STR-12 | Matchmaking measures: winner split, variety, margins, exact or bounded search, latency (04) | `lab/season.ts` matchmaking block | Report tables | Built; predicted balance blocked (no skill input) |
| STR-13 | Rating measures: rank agreement with hidden skill, log loss, Brier, calibration, interval coverage, comparators (04) | `lab/season.ts` rating block | Report tables; failures F01, F02 | Built; gate not passed |
| STR-14 | Performance Index defined, benchmarked, isolated from rating, points and entitlement (04) | `src/domain/v2/performance.ts`, `mmc_ref/performance.py` | `v2-performance.test.ts` (10), `test_performance.py` (4); `PERFORMANCE_INDEX.md` | Built, experimental, connected to nothing |
| STR-15 | Failure register with seed, sequence, expected and observed, root cause, fix, regression, retest (05) | `lab/run.ts` register; `LAB_FAILURE_REGISTER.md` | `failures-sample.csv` per run | Built |
| STR-16 | Hard invariants separated from targets (05) | `Failure.kind` in `lab/season.ts`; `ACCEPTANCE_GATES.md` | Report section "Hard invariants" | Built |
| STR-17 | Browser walkthroughs of an isolated build (02 track A) | `scripts/audit-personal.mjs`, `audit-account.mjs`, `e2e/` | 33, 10 and 5 checks, current rotation | Built; V2-on walkthrough Unverified |
| STR-18 | 12- and 52-week benchmarks retained (02) | `reference-engine/v2/mmc_ref/benchmark.py`, `integrated.py` | `reference-engine/v2/runs/` (2 and 3 December) | Built (reference) |
| STR-20 | Google sign-in; identity is provider subject plus internal id, not email (06) | — | — | Proposed (`IDENTITY_AND_REGISTRATION_DESIGN.md`) |
| STR-21 | Profile claim, approval, one active claim per player, no name-only link, recovery (06) | — | — | Proposed |
| STR-22 | Pending, rejected, revoked users get no member privileges (06) | — | — | Proposed |
| STR-30 | Registration: capacity, waitlist, cancellation, deadlines, atomic join (07) | — | — | Proposed |
| STR-31 | Registration is not check-in and creates no entitlement (07) | Today: only the organizer's check-in creates attendance (`src/domain/decide.ts` `checkIn`) | Existing lifecycle tests | Built for check-in; registration Proposed |
| STR-40 | Optional feedback on five dimensions, linked to evidence, never feeding rating or points (08) | — | — | Proposed |
| STR-50 | Authoritative server storage, backups, recovery, offline reconciliation (10) | `src/server/` | 13 integration tests; never hosted | Built in part; migration Proposed (`MIGRATION_PLAN.md`) |
| STR-51 | Atomic reservations on the server (10) | `src/server/service.ts::executeCommand` | `tests/integration/api.test.ts` | Built, not hosted |
| STR-60 | Community scoping enforced server-side; cross-community denial tested (09) | `src/server/app.ts::seasonFor`, `requireRole` | one test: "an organizer of another league is forbidden" | Built for two roles; full matrix Proposed |
| STR-61 | Roles: platform owner, organizer, scorekeeper, player (09) | organizer and viewer only | — | Proposed |
| STR-62 | No role can change a rating by hand (09) | No command exists that sets a rating or points | `tests/personal` and domain tests have no such path; public view deny-list test | Built (by absence) |
| STR-70 | Subscription and pricing experiments after validation; no billing (10) | — | — | Not started |
| STR-80 | Threat model, migration plan, acceptance gates (Code prompt) | `THREAT_MODEL.md`, `MIGRATION_PLAN.md`, `ACCEPTANCE_GATES.md` | Documents | Proposed for review |
