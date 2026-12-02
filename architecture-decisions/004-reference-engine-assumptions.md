# ADR-004: Assumptions, simplifications and gaps in the V2 reference engines

Status: recorded for owner review, 2 December 2026
Purpose: the blueprint forbids silently simplifying the intelligence engines. Every place where the standalone references (`reference-engine/v2/mmc_ref/`) make an assumption, narrow the specification or leave something out is listed here. None of the engines is integrated into the app or publishes anything.

## ACR (`acr.py`, `likelihood.py`)

| # | Item | Kind | Detail |
|---|---|---|---|
| A1 | Tiebreak probability `h = p` | As specified | docs/11.2 simplification, kept. |
| A2 | States only at entry week, weeks with evidence and the as-of week | Exact | Skipped weeks are marginalised by the `tau² × gap` term; results equal the full weekly chain. |
| A3 | Entry week defaults to the first match week when none is supplied | Assumption | Registration dates are not yet available to the engine. |
| A4 | Solver is damped Newton with the exact Hessian | Deviation in method | docs/11.3 names L-BFGS or trust-region as candidates. Diagnostics and tolerance are as specified; multistart tested on one fixture. |
| A5 | Dense Hessian and dense inverse | **Deviation** | docs/11.4 says not to build a dense inverse at scale. Measured limit: usable to about 64 players over a year. A sparse solver is required for the load target. |
| A6 | `max_condition = 1e10` for covariance validity | Unregistered parameter | Not in docs/13; needs a registry entry before release. |
| A7 | Identifiability check uses the static contrast matrix | Simplification | Temporal states are not included in the rank check (docs/11.4 notes they complicate it). |
| A8 | Live estimate is a full refit of the same objective | As specified | Not approximate; no flag needed. |
| A9 | Tie tolerance for all-time skill ranks | Missing | Ranks from full-precision estimates with a configured tolerance are not implemented. |
| A10 | Most-improved significance test, current form (last 10 sets) | Missing | Not started. |

## FRE (`fre.py`)

| # | Item | Kind | Detail |
|---|---|---|---|
| F1 | One conservative duration for every court and player | Assumption | Per-court or per-format durations are not modelled. |
| F2 | A reserved court counts as actionable capacity | Assumption | It was legally startable when reserved. |
| F3 | Bypass is counted for every waiting player who could finish a full set when a ranked dispatch starts | Simplification | docs/12.1 asks whether the player "could feasibly be included under hard constraints"; mandatory side conflicts are not checked here. |
| F4 | "Consecutive sets" resets when a player is bypassed or rests | Interpretation | The blueprint does not define the counter. |
| F5 | Protected players are ordered by skips, then the wait bucket, then older protection | **Deviation** | docs/11.8 says "wait desc"; the 5-minute bucket is used so equality stays transitive. |
| F6 | Opening history is an input | Gap | Nothing yet derives "starts in the last four attended opening rounds" from stored sessions. |
| F7 | Optional 2–3 minute synchronisation window | **Missing** | Not implemented. |
| F8 | Interrupt and resume of the same match | **Missing** | Only finish or abandon; pause is session-wide. |
| F9 | An unranked set cannot take a feasible ranked slot | **Missing** | Unranked reservations are accepted without that check. |
| F10 | Session suspended/closing states, court schedule changes mid-match | Partial | Block and window changes cancel impossible reservations; in-flight resolution is left to the caller. |

## AME (`ame.py`)

| # | Item | Kind | Detail |
|---|---|---|---|
| M1 | Courts are interchangeable and every assignable player fits every startable court | Assumption | Follows from F1. As a result protection never competes with the number of starts in this reference. |
| M2 | Bounded search is a seeded multi-restart exchange search | Method choice | Not integer programming or beam search. Fairness objectives 1–3 are exact in every mode. It matched the exhaustive oracle on 25 of 25 small random instances; no oracle exists for larger ones. |
| M3 | Time budget reached at 24 players / 4 courts and 64 / 16 | Limitation | Returns the best found, flagged approximate, within 1.5 s. |
| M4 | Calibration share target (10–15%) | **Missing** | Only the information-gain term acts; no monitoring or target. |
| M5 | Alternatives are the best other assignments met during the search | Limitation | In bounded mode they are not guaranteed to be the second and third best. |
| M6 | Winning-pair exception requires organizer approval | Partial | The proposal flags it; `approve` does not yet demand a recorded reason. |
| M7 | Network bridge diagnostics, mismatch-rate monitoring | Missing | docs/11.6. |
| M8 | Opening rotation across weeks | Indirect | Achieved only through the partner and opponent history terms and the seeded tie. |

## Pipeline (`pipeline.py`)

In-memory contracts only. Atomicity holds because execution is single-threaded; database transactions, leases, retries and outbox are step R8.

## Not yet done at all

- **Closed-loop policy simulation** of FRE + AME + ACR together (4/12/52 weeks; random, winner-first, fair-random and fixed-quartet baselines; utilisation, start spread, protected bypasses, split rate, predicted balance). The Gate 3 targets in docs/20 are therefore unmeasured for V2.
- **TypeScript ports** of ACR, FRE and AME with parity tests (only the competition engine is ported).
- Integration with the application, tenant security, public pages.
