# V2 implementation gap analysis

Date: 2 December 2026. Baseline: Product & Engineering Blueprint V2.0 Mathematical Edition (`CLAUDE.md`, `docs/00`–`docs/20`, `reference-engine/`, `fixtures/`), integrated into this repository on this date.

Scope: what the code in this repository actually does, measured against each blueprint requirement. Nothing here is described as built unless a source file and a test are named.

**Status words.** Implemented = behaviour matches the requirement and a test proves it. Partial = some of it exists. Deviates = code exists but follows a different rule (the legacy PRRD or a later owner decision). Missing = no code.

## 0. Summary

| Engine | Blueprint | State of the code | Verdict |
|---|---|---|---|
| ACR (rating) | 02, 11.1–11.5 | Nothing. An interim sequential Elo exists as an unused comparator only. | **Missing** |
| AME (matchmaking) | 03, 11.6, 11.8 | Greedy per-court selection from the legacy PRRD. No SCI, no quality function, no joint optimizer. | **Mostly missing; partner split partial** |
| FRE (fair rotation) | 04, 11.7, 11.8 | One continuous "opportunity credit" ledger from the PRRD. No two-ledger accounting, buckets or protected status. | **Deviates** |
| Competition | 05, 11.9 | One point per win, legal scores, shared ranks, corrections by revision. Season-total board only; tie order and periods differ. | **Partial** |
| Integrity and publication | 15, 16, 19 | Event-sourced log, idempotency, versioned corrections, full replay. No publications, snapshots, pre-match freeze or tenant security in the app that is live. | **Partial** |
| UI/UX | 07, design/ | Organizer flow, themes and accessibility are built. No public pages, TV, profile, history or governance screens. | **Partial** |

The app that is live is the legacy PRRD league manager with a V2 visual theme. The operational core (attendance, courts, reserve → start → score, corrections) is sound and tested. The three intelligence engines are not the V2 engines.

**Tests run on this date:** 17/17 supplied arithmetic contract tests (`python3 -m unittest discover -s tests -p "test_*.py"`), 97/97 TypeScript unit and integration tests, 24 + 10 browser checks, 5 end-to-end tests. None of these certify any V2 engine; the 17 are arithmetic contracts only.

**Not reproduced:** the legacy V1 simulation in `validation/` (needs numpy/scipy; it overwrites its own results and must run in a disposable copy). Planned in roadmap step R2.

## 1. Adaptive Competitive Rating (ACR)

Source today: `src/domain/rating.ts` (`computeLevels`) is a sequential team-average Elo, win or loss only. As of this date it is imported by nothing in the app and is kept solely as the "winner-only Elo" comparator that 02 (Validation) requires.

| Req | Requirement (short) | Status | Source | Test |
|---|---|---|---|---|
| CONST-01, ACR-001 | Latent skill 0, public `R = exp(x)` = 1.00, identical prior, no floor or cap, no manual edits | Missing | — | Contract only: `tests/test_math_contract.py::test_neutral` |
| ACR-002, 11.2 | Exact legal-score likelihood (14 outcomes, tiebreak term), team contrast = skill sum difference, match random effect integrated by Gauss–Hermite | Missing | Arithmetic for the independent-game case only: `reference-engine/math_contract.py::score_probability` | `test_known_scores`, `test_normalization`, `test_symmetry` (contract only) |
| ACR-003, 11.3 | Weekly random-walk states from entry, MAP of `J(x)`, convergence and gradient checks, deterministic replay | Missing | — | — |
| ACR-004 | Refit of the connected network at session end; absent players can move; no transitive bonus; disconnected components unaffected; uncertainty grows with inactivity | Missing | — | — |
| ACR-005, 11.4 | Laplace covariance, validity checks, posterior-predictive probabilities; official vs live lifecycle; watermarked atomic publication | Missing | — | — |
| ACR-006 | Provisional 0–9, developing 10–24, established ≥25 sets with ≥5 partners, ≥8 opponents, sigma ≤ 0.25 and identifiability | Missing | — | — |
| ACR-007 | Explanation: before/after, direct vs network update, version and date; no invented attribution | Missing | — | — |
| 11.5, AME-002 | Session Challenge Index `x_open + clip(alpha·delta, ±c)`, separate from live estimate, reset each session | Missing | Arithmetic only: `math_contract.py::sci` | `test_sci` (contract only) |
| 02 Validation | Benchmarks vs winner-only Elo, score Elo, static network; log loss, calibration, coverage | Missing | Comparator 1 exists: `src/domain/rating.ts` | `tests/domain/rating.test.ts` (7 tests of the comparator itself) |

**What the data already supports.** Every finished set is stored with four player ids, the two teams, the full game score, start and end times, and its correction history (`result.recorded`, `result.corrected`, `result.voided` events). That is sufficient input for the ACR. Not stored: tiebreak points (optional in 05) and playing side.

## 2. Adaptive Matchmaking Engine (AME)

Source today: `src/domain/selection.ts` (`selectFour`, `chooseTeams`) and `src/domain/decide.ts` (`recommend`). Rule: the most-owed eligible player is a mandatory anchor; up to nine alternatives within 1.0 credit form a pool; all three-player combinations are scored lexicographically (same last-result group, fewest partner repeats, longest wait); the four are split to minimise immediate and seasonal partner repeats, then opponent repeats, then result-band and win-ratio balance.

| Req | Requirement (short) | Status | Source | Test |
|---|---|---|---|---|
| AME-001 | Opening: points zero, frozen official ACR, first session fair seeded randomisation, rotate openings across weeks, no elite court | Partial. Courts are interchangeable and no skill is used. Opening order is deterministic (owed, wait, id), not seeded-random; no opening history. | `selection.ts::orderCandidates` | `tests/domain/selection.test.ts` |
| AME-002 | SCI drives challenge level | Missing | — | — |
| AME-003 | Prior winning partners split in their next ranked match; oppose if together; prefer losing splits; audited exception | Partial. Immediate former-partner repeat is the first key of the team split, so winners and losers are both split when four are chosen. It is a preference, not a constraint with an audited exception, and it does not track "last ranked partner until next ranked match" across an unranked set. | `selection.ts::chooseTeams` | `selection.test.ts` (partner-repeat cases) |
| AME-004, 11.8 | Joint multi-court lexicographic optimisation; three pairings × sides; up to two alternatives; no worse fairness for quality | Missing. Courts are filled greedily one at a time. One proposal per court; "Choose other players" is a manual override. | `decide.ts::recommend` | — |
| 11.6 | Quality `Q = .30B + .25S + .20K + .10P + .10I + .05V` from latent skills and covariance | Missing | Weight sum only: `test_weights` (contract) | — |
| CONST-04, D04 | Winner continuation only at equal fairness, only for players just released | Deviates. The code prefers four players who share a last result (winners with winners, losers with losers) inside the tolerance pool. That is a grouping preference, not the V2 continuation rule. | `selection.ts::selectFour` | `selection.test.ts` |
| AME-005 | Calibration matches 10–15%, information gain | Missing | — | — |
| AME-006 | Fallback, override reason required, hard constraints enforced, decisions logged | Partial. Override requires a reason and is stored on the match snapshot; hard checks (court free, players eligible, no double booking) are enforced. No objective terms or algorithm version logged. | `decide.ts` (`reserve` with `override`) | `tests/domain/boundaries-coach-standings.test.ts`, `tests/integration/api.test.ts` |
| CLAUDE.md | Interim rating must not influence matchmaking | Implemented. `rating.ts` is imported by no other module. The team split's last key uses each player's recorded season win ratio (`replay.ts::seasonForm`), as the PRRD specified; it never affects who is selected. | `selection.ts` | Containment check in `tests/personal/backend.test.ts` |

## 3. Fair Rotation Engine (FRE)

Source today: `src/domain/engine.ts` (`SessionEngine`, credit integration, ledger). Rule: while a player is checked in and available, credit accrues at `4·min(C_usable, ⌊N/4⌋) / (mu·N)` sets per minute with mu ≈ 44.2 minutes; each ranked start delivers one; balance = delivered − credit. The ledger carries across the season's Mondays.

| Req | Requirement (short) | Status | Source | Test |
|---|---|---|---|---|
| FRE-001 | Entitlement independent of skill, wins or status; eligibility intervals; late arrival from check-in; rest stops accrual | Implemented | `engine.ts` (intervals, `usableCourtsAt`), `decide.ts::readyCandidates` | `tests/domain/accounting.test.ts` (15 tests) |
| FRE-002, 11.7 | Two ledgers: time debt in minutes (`E^T − T`) and event-based start debt (`4k/N_e` per dispatch), plus continuous wait; booked vs actionable ledgers | Deviates. One hybrid ledger: accrual by time, debit by start. No minute-based actual-time debt, no per-dispatch accrual, no separate booked and actionable ledgers. Wait since ready is tracked. | `engine.ts` | `accounting.test.ts` (tests the PRRD formula) |
| FRE-002 | Incomplete ranked starts consume the opportunity; completed opportunities tracked; cancelled reservations cost nothing | Partial. Interrupted sets keep the start; cancelled reservations cost nothing. No "repeated incomplete burden" tie-break. | `engine.ts::finishMatch` | `accounting.test.ts`, `boundaries-coach-standings.test.ts` |
| FRE-003, 11.8 | Bucketed lexicographic priority (0.25 starts, 5 min), no-start-yet tier, consecutive-set limit, seeded tie | Missing. Ordering is exact balance, then wait, then id, with a 1.0 tolerance pool. | `selection.ts::orderCandidates` | `selection.test.ts` |
| FRE-003 | **No cross-week debt** | **Deviates.** The season ledger carries debt from one Monday to the next, as the PRRD required. | `src/domain/replay.ts` (shared ledger) | `accounting.test.ts` |
| FRE-004 | Protected status after two feasible bypasses; ordering among protected; logged forced skips | Missing. The mandatory most-owed anchor gives a related guarantee but there is no bypass count. | — | — |
| FRE-005, W9 | No new ranked set inside the conservative duration (0.90 quantile; 38 min until 30 samples) | **Deviates.** PRRD value was a 65-minute block. On 2 December the owner approved "warn instead of block" for the personal app; the blueprint says do not auto-suggest. | `types.ts::blockingBufferMinutes`, `decide.ts::courtAvailability` | `tests/personal/backend.test.ts` ("late in the session…") |
| FRE-006 | Declines, grace expiry (2 min), proposal TTL (30 s), court closures cancel impossible reservations | Partial / deviates. Court withdrawal cancels impossible reservations. Reservation timeout was 10 minutes (PRRD) and was removed for the personal app on 2 December. A player's refusal of a ranked set is recorded (`player.ranked_refusal`), but there is no grace window or "unavailable until ready" rule. | `decide.ts` (`setWindows`, `sweep`) | `boundaries-coach-standings.test.ts` |
| D16 | Coach sets unranked, approved, never displace a feasible ranked match | Implemented | `decide.ts::coachProposal` | `boundaries-coach-standings.test.ts` |

## 4. Competition and ranking

Source today: `src/domain/scoring.ts` (`validateSetScore`, `computeStandings`), `src/server/views.ts::standingsView`.

| Req | Requirement (short) | Status | Source | Test |
|---|---|---|---|---|
| COMP-001 | One set; legal scores 6–0…6–4, 7–5, 7–6; reject impossible scores and duplicate players | Implemented | `scoring.ts::validateSetScore`, `decide.ts` (`complete`) | `boundaries-coach-standings.test.ts`, `tests/personal/backend.test.ts` (6–5 rejected) |
| COMP-001 | Optional tiebreak score stored and validated; immutable format version per session | Missing (tiebreak points). Scoring rules freeze at first ranked play. | `scoring.ts` | — |
| CONST-03, COMP-002 | One point per winning player; finalized ranked sets only; no bonuses | Implemented | `views.ts::standingsView`, `engine.ts::countsInStandings` | Reconciliation (`wins = 2 × sets`) in `boundaries-coach-standings.test.ts`, `backend.test.ts`, `api.test.ts` |
| COMP-002 | **Session points reset to zero; session champion = most victories** | **Missing.** Only a season-total board exists. | — | — |
| COMP-002, 11.9 | Tie order: wins, win %, average game differential, pre-match opposition strength, then shared rank | Deviates. Ties are shared on wins alone (or optionally broken by win rate). Game differential is not computed. Opposition strength needs the ACR. | `scoring.ts::computeStandings` | `boundaries-coach-standings.test.ts` |
| COMP-002 | Boards for session, day, week, month, season; lifetime skill separate | Missing (season only) | — | — |
| COMP-002 | Monthly performance board: win rate, ≥12 sets across ≥3 sessions; "no qualified champion" when empty | Missing. A win rate and a PRRD "adjusted rate" are displayed without qualification. | `scoring.ts` | — |
| COMP-003, 15 | Match states proposed → confirmed → playing → finalized; interrupted, resumed, abandoned; no result on abandonment | Implemented with different names (reserved, in_progress, completed, interrupted; relocate and approved extension). No explicit "proposed" record: proposals are computed, not stored. | `engine.ts`, `decide.ts` | `boundaries-coach-standings.test.ts` (27 tests), `e2e/organizer.spec.ts` |
| COMP-004, 16 | Corrections by new revision with reason and actor; original kept; replay of standings | Implemented | `decide.ts` (`correctResult`, `voidResult`), `replay.ts` | `boundaries-coach-standings.test.ts`, `api.test.ts`, e2e "corrections" |
| COMP-004 | Dispute flag; scorekeeper role; 48-hour window | Missing | — | — |

## 5. Data integrity and historical publication

| Req | Requirement (short) | Status | Source | Test |
|---|---|---|---|---|
| 12.1, 19 | Every mutation: idempotency key, expected version, transactional append; same key same payload returns the saved response | Implemented (server and on-device) | `src/server/service.ts`, `src/web/local/backend.ts::executeCommand` | `api.test.ts`, `backend.test.ts` ("retries…never duplicate"), e2e stale-device test |
| 16 | Immutable event log; correction by revision; no hard delete of results; deterministic replay | Implemented | `src/domain/replay.ts` | `accounting.test.ts`, `api.test.ts` |
| 15 | Session states draft → checkin_open → live → suspended → closing → closed → archived | Partial: draft, ready, live, closed, reopened. No suspended, closing or archived. | `engine.ts` | `boundaries-coach-standings.test.ts` |
| 16 | Freeze pre-match intelligence (skill, uncertainty, prediction, versions, rationale) at start | Partial. The selection rationale and basis version are stored on the match. There are no predictions to freeze. | `decide.ts` (`ProposalSnapshot`) | `selection.test.ts` |
| 16, 12.2 | Rating run manifest, watermark, atomic publication, immutable snapshots, shadow runs | Missing | — | — |
| 15, 12.3 | Standings publications: draft → published → revised, stored with watermark | Missing. Standings are computed on read. | `views.ts` | — |
| 06, 19 | Authoritative server store, tenant isolation, roles owner/organizer/scorekeeper/viewer, public read model | **Deviates in the live app.** The published app keeps all data on the organizer's device, with an optional private backup to Supabase. A server version exists in this repo (`src/server`, PostgreSQL, organizer and viewer roles, public read-only link) and passes its tests, but is not deployed and has no row-level security or owner/scorekeeper roles. | `src/web/local/*`, `src/server/*` | `api.test.ts` (13), e2e viewer and public-link tests |
| 17 | Pilot data separate from official history; launch starts everyone at 1.00 | Not yet relevant; no mechanism to mark a league as pilot or to start an official season clean. | — | — |

## 6. Public and organizer UI/UX

| Req | Requirement (short) | Status | Source | Test |
|---|---|---|---|---|
| 07, design/ | Light and dark themes from tokens; contrast; 44px targets; status text with colour; reduced motion | Implemented | `src/web/tokens.css`, `scripts/build-tokens.mjs`, `src/web/styles.css` | `npm run tokens:check` (40 pairs), `scripts/audit-personal.mjs` |
| 07 Key flow | Score → review → confirm/start, separate start, stale refresh, reasons shown, manual fallback | Implemented for one court at a time | `src/web/pages/Live.tsx` | `e2e/organizer.spec.ts`, audit A–C |
| 07 | Organizer overview: create session, participants, check-in, court windows, rest/return, close | Implemented | `src/web/pages/Setup.tsx`, `Live.tsx`, `Season.tsx` | audit, e2e |
| 07 | Public Home, Live, Rankings, Players, Profile, History, Methodology without sign-in | Missing in the live app (no shared data). A basic public read-only page exists only in the undeployed server version. | `src/web/pages/Public.tsx` | e2e public-link test |
| 07 | Rankings tabs: competition, performance, skill; period filters; revised/provisional labels | Missing (one season board) | `src/web/pages/Standings.tsx` | — |
| 07 | Profile: rating trend, uncertainty status, partner/opponent history, minutes | Partial: match history, partners, minutes. No rating. | `src/web/pages/Players.tsx` | — |
| 07 | Court TV, session report, admin governance | Partial: a fairness review page exists. No TV or governance. | `src/web/pages/Review.tsx` | — |
| 07 | No predicted win probability shown publicly; no fake live data; demo labelled | Implemented | `src/web/main.tsx` (`DemoBar`) | audit |

## 7. Containment carried out on this date

| Action | Evidence |
|---|---|
| Level tab, level card, trend line and "Provisional/Established" labels removed from the app | `src/web/pages/Standings.tsx`, `Players.tsx` restored; audit check F3 asserts none are shown |
| Level values removed from the data the screens receive | `src/server/views.ts`; `tests/personal/backend.test.ts` asserts no rating field is exposed |
| Interim Elo cannot influence matchmaking | `src/domain/rating.ts` is imported by no module; it never was used by selection |
| Match data, scores, victories, corrections and history untouched | No change to `engine.ts`, `decide.ts`, `replay.ts` or stored events |

## 8. Contradictions and decisions

See `architecture-decisions/002-legacy-prrd-superseded.md` for the PRRD-versus-V2 conflicts and `architecture-decisions/003-open-decisions.md` for the decisions that need the owner before engine work starts.
