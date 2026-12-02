# V2 remediation roadmap (for owner approval)

Date: 2 December 2026. Nothing below R0 has started. Order follows `CLAUDE.md` (work sequence) and `docs/09`: standalone reference engines first, shadow only, integration after parity, publication only after the gates in `docs/20`.

Guard rails for every step: existing operational functions keep working; all 97 current tests stay green or are replaced by the V2 test for the same behaviour; no official ACR is published before Gate 2 and owner sign-off; no deployment or paid service without approval.

| Step | Deliverable | Proves | Depends on |
|---|---|---|---|
| **R0 (done)** | Blueprint in the repo; interim Level removed; gap analysis; ADR-002/003 | 17/17 contract tests; containment checks | — |
| **R1** | Owner decisions Q1–Q7 (ADR-003) | — | Owner |
| **R2** | **Standalone ACR reference engine** (`reference-engine/v2/acr/`, Python): exact 14-score likelihood, Gauss–Hermite match effect (24 and 48 nodes), weekly random-walk states from entry, MAP with analytic gradient, convergence diagnostics, Laplace covariance with validity checks, identifiability report, confidence classes, SCI, deterministic manifest | MAT-001…006: neutral start; normalisation and symmetry; gradient vs finite differences; rise after a close loss and fall after a weak win on constructed cases; absent-player movement; disconnected component unchanged; inactivity keeps the mean and widens uncertainty; correction replaces evidence; replay reproduces within tolerance; worked examples W1–W4, W7 | Q2 |
| **R3** | **Comparators and benchmark**: winner-only Elo (existing), score Elo, static score network, legacy tempered model; 4/12/52-week simulations incl. misspecified generators; V1 simulation reproduced in a separate run folder | Log loss, calibration, rank correlation, interval coverage, with tuned baselines and held-out seeds. Reports actual numbers, including failed gates. | R2 |
| **R4** | **Competition engine V2** (pure TypeScript module + reference): session points and champion, tie order with exact rationals, game differential, period boards, monthly performance board with qualification, shared ranks | COMP-T01…T03, W8 | Q6 |
| **R5** | **FRE V2 reference**: event-ordered two-ledger accounting, booked vs actionable, buckets, protected bypass, no cross-week debt, cutoff by duration quantile | FRE-T01…T04, W5, W6, W9 | Q3, Q5 |
| **R6** | **AME V2 reference**: quality terms, joint lexicographic optimiser with exhaustive small-case oracle, winner split and continuation rules, alternatives, timeout fallback | AME-T01…T05; oracle comparison; 12/13/18/20-player cases | R2, R5 |
| **R7** | **TypeScript ports** of R2, R5, R6 with parity tests against the reference outputs; run in **shadow** beside the current engines on real session logs | Parity within stated tolerance; shadow reports; no effect on play | R2–R6 |
| **R8** | **Authoritative store and publication model**: move sessions to the server version; roles; rating runs with watermark and atomic publish; standings publications; pre-match freeze; pilot flag and clean official launch | SEC-T01/T02, W10, backup and restore drill | Q1, Q7 |
| **R9** | **Switch engines** behind flags (FRE, then AME), after shadow review | Gate 2 invariants at zero violations | R7, R8 |
| **R10** | **Public product**: Home, Live, Rankings (competition, performance, skill), Profile, History, Methodology, Court TV, to the design reference | UI acceptance in `docs/v2` and `docs/mmc/DESIGN_SYSTEM.md` | R8 |
| **R11** | **Pilot and release gates** per `docs/17` and `docs/20`; official ACR published only after Gate 4 sign-off | Pilot evidence | all |

## Suggested first approval
Approve R2, R3 and R4 together. They are standalone, touch no running behaviour, and R4 delivers the locked competition rules (session champion, tie order) that players will notice first. R5–R6 follow while R2–R3 results are reviewed.

## Tomorrow's session
Runs on the current operational app as pilot week 1 (observation): attendance, courts, starts, scores and corrections are recorded. No rating is shown. Everything recorded can be rated later by the ACR.

## Status update, 2 December 2026 (evening)

| Step | Status | Evidence |
|---|---|---|
| R1 decisions | Done (ADR-003 accepted) | `architecture-decisions/003-open-decisions.md` |
| R2 ACR reference | **Built**, 45 tests | `reference-engine/v2/mmc_ref/acr.py`, `likelihood.py` |
| R3 benchmarks | **Run**; gate not passed | `runs/validate-2026-12-02/RESULTS.md`, `runs/scaling-2026-12-02`, `runs/legacy-v1-repro-2026-12-02` |
| R4 competition | **Built** (Python and TypeScript, parity), not wired to screens | `mmc_ref/competition.py`, `src/domain/competition.ts` |
| R5 FRE reference | **Built**, 32 tests | `mmc_ref/fre.py` |
| R6 AME reference | **Built**, 24 tests, oracle comparison | `mmc_ref/ame.py` |
| R8 (contracts only) | Publication pipeline contracts built, 10 tests; no database yet | `mmc_ref/pipeline.py` |
| R7, R9–R11 | Not started | — |

### Next, in order

1. **Closed-loop policy simulation** (FRE + AME + ACR together) against random, winner-first, fair-random and fixed-quartet baselines over 4/12/52 weeks, reporting the Gate 3 metrics. This is the largest missing piece of validation.
2. Close the gaps in ADR-004 marked Missing (F7, F8, F9, M4, M6, A9).
3. Owner decisions from validation (below).
4. TypeScript ports of ACR, FRE and AME with parity fixtures, then shadow runs on real pilot logs.
5. Sparse solver for the ACR before any community above about 64 players.

### Decisions arising from validation (owner)

| # | Question | Evidence | Recommendation |
|---|---|---|---|
| V1 | First-session rating movements are large (95th percentile about 0.5, right direction about two times in three). Reduce the entry prior, or keep it and limit what is displayed early? | `RESULTS.md` finding 7 | Keep sigma0 = 0.50 in the model for now. Do not display a number during the provisional band (0–9 sets); show "Provisional" only. Test sigma0 = 0.35 with tau = 0.05 on training seeds, then confirm on new seeds. |
| V2 | The train-tuned parameters did not beat the registry defaults on test seeds. | Finding 4 | Keep the registry defaults. |
| V3 | "Established" is sensitive to tau because the limit (0.25) is near the steady-state uncertainty (0.21). | Finding 9 | Leave as is until real pilot data; revisit the limit with the tau decision. |
| V4 | Largest single-week move for an absent player was 0.27. | Finding 8 | Keep; make the "network reassessment" label mandatory in the profile design. |

## Status update, 3 December 2026: operations addendum

Source: `design/operations-addendum/`. Detail: `docs/v2/OPERATIONS_STATUS.md`.

| Item | Status |
|---|---|
| Production data cleanup and permanent demo isolation | **Done and deployed.** Live build has no demo generator; practice app is separate; restore guard; on-device cleanup with safety copy. |
| Attendance lifecycle verification (legacy engine) | **Done**, 26 tests. One defect found and fixed (planned departure under the simple time rules). |
| Fairness entitlement formula | **Verified** on the legacy engine and the V2 reference against the addendum's table. |
| Operational exceptions | **Verified**; "checked in by mistake" and same-name players added. |
| Attendance control panel, production empty states | **Done and deployed.** |
| V2 Fair Rotation Engine in the app | **Not done.** Still roadmap steps R7 (TypeScript port) and R9 (switch behind a flag). The panel shows no "Priority" label until then. |

### Added to the roadmap

| Step | Deliverable | Depends on |
|---|---|---|
| R7a | Lifecycle parity fixtures: the 26 legacy lifecycle scenarios replayed through the V2 reference, as the acceptance set for the TypeScript port | R7 |
| R9a | When V2 rotation is switched on: protected "Priority" label, bypass counts, strict stale-proposal rule (any event), 38-minute cutoff, 2-minute assignment grace | R9 |
| R8a | Server-side demo and environment separation (development, staging, production projects) once data moves off the device | R8 |

### Owner decision outstanding

None. The three demo copies in the account's version history were deleted on the owner's instruction on 3 December 2026.


## Status update, 2 December 2026 (late): V2 integration branch

Branch `v2-integration`; nothing below is on the live app. Details: `architecture-decisions/005-v2-integration.md`, `CHANGELOG.md`, `docs/v2/KNOWN_ISSUES.md`, `docs/v2/TRACEABILITY.md`.

| Milestone | State | What is still open |
|---|---|---|
| M01 Fair Rotation | Ported, parity proven, integrated behind a switch, lifecycle tested | Sync window, interrupt/resume, consecutive-set limit (ADR-004) |
| M02 Matchmaking | Ported, parity proven, integrated behind the same switch with neutral skills | Skill inputs wait for rating release; calibration-share target; alternatives are stored but not shown to the organizer |
| M03 ACR | Ported, parity proven, shadow evaluation built | Gate not passed; publication job, live refit and SCI not integrated; needs release approval |
| M04 Competition | Integrated: boards, champions, publication and revisions | Daily and all-time boards in screens; opposition tie-break needs ratings |
| M05 Player experience | Player view and TV screen built | Internet access needs R8; rating elements of the profile wait for release |
| Server data (R8) | Existing server and schema tested locally only | Hosting decision, migration with rollback, realtime, offline reconciliation |
| Integrated validation | Synthetic run of all engines, plus regression | Real pilot data; phone performance; concurrent devices |

Owner decisions needed: promotion of the branch to the live app; when to switch V2 on; early rating display; hosting for R8 (ADR-005).
