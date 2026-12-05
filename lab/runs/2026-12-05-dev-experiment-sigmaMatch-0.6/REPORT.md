# Simulation lab report: 2026-12-05-dev-experiment-sigmaMatch-0.6

Synthetic data only. Every figure below was produced by the command in this folder's `manifest.json`; cells show the mean across runs with the 5th to 95th percentile in brackets.

- Command: `npx tsx lab/run.ts --set dev --runs 100 --engine v2 --trace 0 --acr {"sigmaMatch":0.6} --out lab/runs/2026-12-05-dev-experiment-sigmaMatch-0.6`
- Code: commit `b2668ee1dabcbe53363097db2e4f2fa6be42e27c` on `v2-integration`
- Seeds: 100 starting at 2026120500000 (set "dev"); generator: even run index: independent; odd: misspecified
- Runs: v2 100; 74 s
- Each run: 4 sessions, 3 courts, 240 minutes, 16 aliases L01..L16 plus two synthetic entrants N01 (week 2) and N02 (week 3)

## What was actually running

- **v2**: V2 Fair Rotation Engine + Adaptive Matchmaking Engine (src/domain/v2/fre.ts, ame.ts via advisor.ts), switched on by rule rotationEngine = v2
- **legacy**: Rotation of the live app as deployed today (src/domain/decide.ts recommend, selection.ts). NOT V2.
- **rating**: ACR candidate in shadow only: fitted after each session, used to score predictions; never given to the scheduler, never an official rating.
- **comparators**: Winner-only Elo and score-aware Elo with the reference benchmark settings. Comparators, not V2.
- Matchmaking skill input: none (official rating not released): quality separates candidates by partner and opponent variety only
- Rating candidate `acr-ts-2.0-candidate.1` with EXPERIMENTAL parameters (sigma0 0.5, tau 0.05, sigmaMatch 0.6); Performance Index `pi-candidate-0.1`; generator `lab-generator-1.0`
- The matchmaking search budget of 300 ms is replaced by 30,000 clock readings so a run depends only on its seed. Latency figures are wall-clock on this machine and are excluded from the run digest.
- No app storage, account backup, credentials, network or real player data is read or written. Output goes only to the --out directory.

## Hard invariants (must be zero)

| Engine | Runs | Runs with a hard-invariant failure | Points = 2 x sets, recount equal | Replay rebuilds the same state |
|---|---|---|---|---|
| v2 | 100 | 0 | yes, every run | 100% of runs |

Checked in every run: no double booking, attended time reconciles, only legal scores, no duplicate result, one point per finalized win (recounted from the generator's own record, after score corrections), full replay of the event log equals the live state, the V2 ledger followed every event, and (V2 arm) no protected player passed over without a stated reason.

## Failures and target misses by type

| Engine | Code | Kind | Occurrences | Runs affected | Example id |
|---|---|---|---|---|---|
| v2 | AME-SAME-GROUP | target | 211 | 97 of 100 | `AME-SAME-GROUP/2026120500000/v2/1` |
| v2 | FRE-START-SPREAD | target | 26 | 22 of 100 | `FRE-START-SPREAD/2026120500007/v2/2` |

An id is `code/seed/engine/n`; `npx tsx lab/run.ts --replay <seed> --engine <engine> --generator <generator>` reproduces the run with its full event trace.

## Fair rotation

### By engine

| Measure | v2/all |
|---|---|
| Players attending per session | 15.3 (14.3 to 16.3) |
| Sets completed per session | 15.5 (14.3 to 16.8) |
| Sets interrupted per session | 0.51 (0.00 to 1.25) |
| Largest gap in sets started among full-window players (worst session) | 1.22 (1.00 to 2.00) |
| Same gap, mean of sessions | 0.80 (0.25 to 1.25) |
| Gap in court minutes among full-window players, mean (min) | 37.0 (23.3 to 51.4) |
| Same gap, worst session (min) | 53.2 (36.3 to 75.2) |
| Mean absolute time debt (min) | 14.8 (11.9 to 18.3) |
| Largest absolute time debt (min) | 47.8 (36.6 to 66.2) |
| Total waiting per player per session, mean (min) | 51.3 (40.9 to 61.2) |
| Longest single wait in the run (min) | 61.1 (48.6 to 74.5) |
| 90th percentile single wait (min) | 29.3 (23.8 to 34.1) |
| Most sets in a row by one player | 4.9 (4.0 to 6.0) |
| Court use, share of booked time | 87.2% (81.2% to 91.2%) |
| Court use, share of usable time | 97.5% (97.3% to 97.7%) |
| Free court while four waited and a set could start (court-min per session) | 0.0 (0.0 to 0.0) |
| Free court inside the last-start cutoff (court-min per session) | 57.3 (41.9 to 78.6) |
| Protected players passed over without a reason (per run) | 0.0 (0.0 to 0.0) |

Usable time = booked time minus time a court was free with fewer than four assignable players, minus time a court was free inside the last 38 minutes of the booking (the V2 cutoff, applied to both arms for comparison). This definition is a candidate; docs/08 names the target but does not define it.

## Matchmaking as realized (no skill input)

### By engine

| Measure | v2/all |
|---|---|
| Winning pairs kept together in their next set (per run) | 0.00 (0.00 to 0.00) |
| Partnerships repeated within a session | 5.1% (1.5% to 9.7%) |
| Distinct partnerships / all partnerships (season) | 80.7% (75.0% to 86.2%) |
| Sets where three or four players came straight from the same previous set | 44.5% (32.5% to 57.1%) |
| Most sets two players shared in one session (worst session) | 5.2 (5.0 to 6.0) |
| Close sets (margin of two games or fewer) | 26.2% (17.9% to 37.9%) |
| Blowouts (6-0 or 6-1) | 37.6% (27.4% to 49.2%) |
| Mean margin (games) | 3.80 (3.41 to 4.21) |
| Hidden imbalance: mean distance of the true win chance from 50% | 0.292 (0.257 to 0.317) |
| Suggestions from the fallback instead of the matchmaking engine (per run) | 0.0 (0.0 to 0.0) |
| Suggestions found by bounded search rather than exact search | 9.6% (0.0% to 16.2%) |
| Time to compute a suggestion, median (ms, this machine) | 0.34 (0.27 to 0.43) |
| Same, 95th percentile (ms) | 82.9 (18.7 to 148.0) |
| Same, slowest (ms) | 209.0 (116.9 to 351.5) |

## Rating candidate in shadow (never shown, never used for scheduling)

Predictions are frozen before each session from earlier sessions only. Lower log loss is better; a coin flip scores 0.693. Week 1 is always exactly even, so the comparison uses weeks 2 to 4.

### By engine and generator

| Measure | v2/independent | v2/misspecified |
|---|---|---|
| Candidate log loss, weeks 2+ | 0.596 (0.500 to 0.720) | 0.653 (0.506 to 0.784) |
| Score-aware Elo (frozen per session), weeks 2+ | 0.612 (0.545 to 0.704) | 0.643 (0.553 to 0.739) |
| Winner-only Elo (frozen per session), weeks 2+ | 0.625 (0.568 to 0.704) | 0.648 (0.563 to 0.727) |
| Candidate Brier score, weeks 2+ | 0.206 (0.162 to 0.263) | 0.228 (0.167 to 0.294) |
| Rank agreement with hidden skill after week 1 | 0.61 (0.23 to 0.87) | 0.50 (0.16 to 0.82) |
| after week 2 | 0.70 (0.43 to 0.88) | 0.62 (0.35 to 0.78) |
| after week 3 | 0.77 (0.59 to 0.88) | 0.70 (0.50 to 0.86) |
| after week 4 | 0.79 (0.66 to 0.93) | 0.74 (0.59 to 0.90) |
| 95% interval contains hidden skill, after week 1 | 99.4% (93.8% to 100.0%) | 98.0% (87.5% to 100.0%) |
| after week 4 | 98.9% (94.4% to 100.0%) | 96.6% (88.9% to 100.0%) |
| Largest rating change after the first session (rating starts at 1.00) | 0.71 (0.45 to 1.05) | 0.81 (0.48 to 1.28) |
| Estimates of absent players that moved (per run) | 8.4 (4.0 to 12.0) | 7.5 (4.0 to 12.0) |
| Rating rose after a losing week (player-weeks per run) | 4.6 (2.0 to 8.0) | 4.7 (2.0 to 8.0) |
| Rating fell after a winning week (player-weeks per run) | 3.9 (1.0 to 8.0) | 4.3 (1.0 to 8.0) |

### Calibration of the candidate

**v2/independent**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1163 | 50.8% | 49.9% |
| 55% to 60% | 381 | 57.4% | 54.1% |
| 60% to 65% | 307 | 62.6% | 63.5% |
| 65% to 70% | 314 | 67.5% | 67.2% |
| 70% to 80% | 479 | 74.7% | 77.0% |
| 80% to 90% | 288 | 84.2% | 83.3% |
| 90% to 100% | 97 | 92.8% | 91.8% |

**v2/misspecified**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1162 | 50.8% | 50.7% |
| 55% to 60% | 352 | 57.6% | 53.7% |
| 60% to 65% | 340 | 62.4% | 54.7% |
| 65% to 70% | 297 | 67.5% | 59.3% |
| 70% to 80% | 506 | 74.7% | 69.2% |
| 80% to 90% | 367 | 84.2% | 75.2% |
| 90% to 100% | 148 | 93.8% | 84.5% |

Hidden skill exists only in the simulator. These figures say how the candidate behaves on synthetic players; they do not show accuracy for real people.

## Performance Index (experimental candidate, not a rule)

PI = mean of (won - predicted chance) over a player's completed sets, with the frozen prediction above. A team-result residual; it feeds nothing.

### By engine and generator

| Measure | v2/independent | v2/misspecified |
|---|---|---|
| Mean PI across players (0 = predictions unbiased) | 0.006 (-0.010 to 0.020) | 0.007 (-0.006 to 0.020) |
| Spread of PI across players (standard deviation) | 0.153 (0.128 to 0.196) | 0.136 (0.105 to 0.170) |
| Players flagged (PI beyond two standard errors), weeks 2+; about 5% expected if predictions were exact | 6.7% (0.0% to 16.7%) | 8.9% (0.0% to 17.6%) |
| Correlation of PI (weeks 2+) with how far the week-1 rating was below hidden skill | 0.61 (0.33 to 0.78) | 0.62 (0.38 to 0.77) |
| Correlation of PI (weeks 2+) with hidden skill | 0.53 (0.22 to 0.75) | 0.48 (0.11 to 0.70) |
| Correlation of week-1 PI (all predictions 50%) with hidden skill | 0.58 (0.16 to 0.82) | 0.47 (0.19 to 0.74) |

## Competition

| Group | Sessions | Shared title | Champion's sets minus the median player's | Gap between most and fewest sets played in a session | Champion was the strongest by hidden skill |
|---|---|---|---|---|---|
| v2/independent | 200 | 2.0% | 0.36 | 2.46 | 32.0% |
| v2/misspecified | 200 | 4.0% | 0.30 | 2.32 | 29.0% |

The champion is the player with the most victories, as the rules say. The table reports unequal opportunity next to it; it does not propose a different champion.

### Score corrections

| Measure | v2/all |
|---|---|
| Mis-keyed scores corrected by revision (per run) | 1.62 (0.00 to 4.00) |
| Sets counted (per run) | 62.0 (57.0 to 67.0) |

### Score distribution

| Group | 6-0 | 6-1 | 6-2 | 6-3 | 6-4 | 7-5 | 7-6 |
|---|---|---|---|---|---|---|---|
| v2/independent | 12.4% | 20.4% | 20.4% | 17.9% | 16.8% | 6.6% | 5.6% |
| v2/misspecified | 20.6% | 21.8% | 18.0% | 16.3% | 13.3% | 6.0% | 4.1% |
