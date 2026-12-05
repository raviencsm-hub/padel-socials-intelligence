# Simulation lab report: 2026-12-05-dev

Synthetic data only. Every figure below was produced by the command in this folder's `manifest.json`; cells show the mean across runs with the 5th to 95th percentile in brackets.

- Command: `npx tsx lab/run.ts --set dev --runs 100 --out lab/runs/2026-12-05-dev`
- Code: commit `b2668ee1dabcbe53363097db2e4f2fa6be42e27c` on `v2-integration`
- Seeds: 100 starting at 2026120500000 (set "dev"); generator: even run index: independent; odd: misspecified
- Runs: v2 100, legacy 100; 79 s
- Each run: 4 sessions, 3 courts, 240 minutes, 16 aliases L01..L16 plus two synthetic entrants N01 (week 2) and N02 (week 3)

## What was actually running

- **v2**: V2 Fair Rotation Engine + Adaptive Matchmaking Engine (src/domain/v2/fre.ts, ame.ts via advisor.ts), switched on by rule rotationEngine = v2
- **legacy**: Rotation of the live app as deployed today (src/domain/decide.ts recommend, selection.ts). NOT V2.
- **rating**: ACR candidate in shadow only: fitted after each session, used to score predictions; never given to the scheduler, never an official rating.
- **comparators**: Winner-only Elo and score-aware Elo with the reference benchmark settings. Comparators, not V2.
- Matchmaking skill input: none (official rating not released): quality separates candidates by partner and opponent variety only
- Rating candidate `acr-ts-2.0-candidate.1` (sigma0 0.5, tau 0.05, sigmaMatch 0.25); Performance Index `pi-candidate-0.1`; generator `lab-generator-1.0`
- The matchmaking search budget of 300 ms is replaced by 30,000 clock readings so a run depends only on its seed. Latency figures are wall-clock on this machine and are excluded from the run digest.
- No app storage, account backup, credentials, network or real player data is read or written. Output goes only to the --out directory.

## Hard invariants (must be zero)

| Engine | Runs | Runs with a hard-invariant failure | Points = 2 x sets, recount equal | Replay rebuilds the same state |
|---|---|---|---|---|
| v2 | 100 | 0 | yes, every run | 100% of runs |
| legacy | 100 | 0 | yes, every run | 100% of runs |

Checked in every run: no double booking, attended time reconciles, only legal scores, no duplicate result, one point per finalized win (recounted from the generator's own record, after score corrections), full replay of the event log equals the live state, the V2 ledger followed every event, and (V2 arm) no protected player passed over without a stated reason.

## Failures and target misses by type

| Engine | Code | Kind | Occurrences | Runs affected | Example id |
|---|---|---|---|---|---|
| legacy | AME-SAME-GROUP | target | 226 | 93 of 100 | `AME-SAME-GROUP/2026120500000/legacy/1` |
| legacy | FRE-AVOIDABLE-IDLE | target | 81 | 61 of 100 | `FRE-AVOIDABLE-IDLE/2026120500001/legacy/9` |
| legacy | FRE-PROTECTED-BYPASS | target | 772 | 98 of 100 | `FRE-PROTECTED-BYPASS/2026120500000/legacy/5` |
| legacy | FRE-START-SPREAD | target | 174 | 94 of 100 | `FRE-START-SPREAD/2026120500000/legacy/3` |
| legacy | FRE-UTILIZATION | target | 1 | 1 of 100 | `FRE-UTILIZATION/2026120500008/legacy/7` |
| v2 | AME-SAME-GROUP | target | 211 | 97 of 100 | `AME-SAME-GROUP/2026120500000/v2/1` |
| v2 | FRE-START-SPREAD | target | 26 | 22 of 100 | `FRE-START-SPREAD/2026120500007/v2/2` |

An id is `code/seed/engine/n`; `npx tsx lab/run.ts --replay <seed> --engine <engine> --generator <generator>` reproduces the run with its full event trace.

## Fair rotation

### By engine

| Measure | v2/all | legacy/all |
|---|---|---|
| Players attending per session | 15.3 (14.3 to 16.3) | 15.3 (14.3 to 16.3) |
| Sets completed per session | 15.5 (14.3 to 16.8) | 15.5 (14.0 to 17.0) |
| Sets interrupted per session | 0.51 (0.00 to 1.25) | 2.72 (2.25 to 3.00) |
| Largest gap in sets started among full-window players (worst session) | 1.22 (1.00 to 2.00) | 2.13 (1.00 to 3.00) |
| Same gap, mean of sessions | 0.80 (0.25 to 1.25) | 1.43 (1.00 to 2.00) |
| Gap in court minutes among full-window players, mean (min) | 37.0 (23.3 to 51.4) | 56.9 (42.1 to 73.5) |
| Same gap, worst session (min) | 53.2 (36.3 to 75.2) | 81.3 (56.6 to 112.5) |
| Mean absolute time debt (min) | 14.8 (11.9 to 18.3) | 19.5 (16.2 to 23.7) |
| Largest absolute time debt (min) | 47.8 (36.6 to 66.2) | 71.8 (52.6 to 94.3) |
| Total waiting per player per session, mean (min) | 51.3 (40.9 to 61.2) | 39.9 (31.1 to 49.7) |
| Longest single wait in the run (min) | 61.1 (48.6 to 74.5) | 77.8 (58.9 to 103.8) |
| 90th percentile single wait (min) | 29.3 (23.8 to 34.1) | 24.3 (17.8 to 31.7) |
| Most sets in a row by one player | 4.9 (4.0 to 6.0) | 6.1 (5.0 to 7.0) |
| Court use, share of booked time | 87.2% (81.2% to 91.2%) | 93.0% (86.0% to 96.7%) |
| Court use, share of usable time | 97.5% (97.3% to 97.7%) | 96.9% (95.6% to 97.5%) |
| Free court while four waited and a set could start (court-min per session) | 0.0 (0.0 to 0.0) | 3.2 (0.0 to 11.1) |
| Free court inside the last-start cutoff (court-min per session) | 57.3 (41.9 to 78.6) | 8.6 (0.0 to 21.9) |
| Protected players passed over without a reason (per run) | 0.0 (0.0 to 0.0) | 9.8 (3.0 to 22.0) |

Usable time = booked time minus time a court was free with fewer than four assignable players, minus time a court was free inside the last 38 minutes of the booking (the V2 cutoff, applied to both arms for comparison). This definition is a candidate; docs/08 names the target but does not define it.

## Matchmaking as realized (no skill input)

### By engine

| Measure | v2/all | legacy/all |
|---|---|---|
| Winning pairs kept together in their next set (per run) | 0.00 (0.00 to 0.00) | 0.00 (0.00 to 0.00) |
| Partnerships repeated within a session | 5.1% (1.5% to 9.7%) | 6.1% (1.9% to 12.7%) |
| Distinct partnerships / all partnerships (season) | 80.7% (75.0% to 86.2%) | 77.1% (68.8% to 84.0%) |
| Sets where three or four players came straight from the same previous set | 44.5% (32.5% to 57.1%) | 36.6% (20.0% to 55.8%) |
| Most sets two players shared in one session (worst session) | 5.2 (5.0 to 6.0) | 5.6 (4.0 to 7.0) |
| Close sets (margin of two games or fewer) | 26.2% (17.9% to 37.9%) | 27.3% (17.1% to 40.0%) |
| Blowouts (6-0 or 6-1) | 37.6% (27.4% to 49.2%) | 35.4% (22.0% to 48.5%) |
| Mean margin (games) | 3.80 (3.41 to 4.21) | 3.73 (3.32 to 4.14) |
| Hidden imbalance: mean distance of the true win chance from 50% | 0.292 (0.257 to 0.317) | 0.291 (0.263 to 0.319) |
| Suggestions from the fallback instead of the matchmaking engine (per run) | 0.0 (0.0 to 0.0) | 0.0 (0.0 to 0.0) |
| Suggestions found by bounded search rather than exact search | 9.6% (0.0% to 16.2%) | n/a |
| Time to compute a suggestion, median (ms, this machine) | 0.33 (0.27 to 0.41) | 0.02 (0.02 to 0.04) |
| Same, 95th percentile (ms) | 80.9 (17.5 to 138.5) | 0.1 (0.1 to 0.2) |
| Same, slowest (ms) | 209.6 (110.8 to 358.0) | 0.4 (0.1 to 1.2) |

## Rating candidate in shadow (never shown, never used for scheduling)

Predictions are frozen before each session from earlier sessions only. Lower log loss is better; a coin flip scores 0.693. Week 1 is always exactly even, so the comparison uses weeks 2 to 4.

### By engine and generator

| Measure | v2/independent | v2/misspecified | legacy/independent | legacy/misspecified |
|---|---|---|---|---|
| Candidate log loss, weeks 2+ | 0.604 (0.484 to 0.770) | 0.688 (0.488 to 0.888) | 0.629 (0.465 to 0.777) | 0.683 (0.531 to 0.840) |
| Score-aware Elo (frozen per session), weeks 2+ | 0.612 (0.545 to 0.704) | 0.643 (0.553 to 0.739) | 0.627 (0.560 to 0.716) | 0.637 (0.547 to 0.709) |
| Winner-only Elo (frozen per session), weeks 2+ | 0.625 (0.568 to 0.704) | 0.648 (0.563 to 0.727) | 0.637 (0.577 to 0.715) | 0.648 (0.587 to 0.706) |
| Candidate Brier score, weeks 2+ | 0.207 (0.156 to 0.282) | 0.236 (0.163 to 0.321) | 0.217 (0.152 to 0.277) | 0.235 (0.180 to 0.291) |
| Rank agreement with hidden skill after week 1 | 0.60 (0.19 to 0.85) | 0.49 (0.12 to 0.83) | 0.53 (0.21 to 0.85) | 0.52 (0.26 to 0.76) |
| after week 2 | 0.70 (0.44 to 0.89) | 0.61 (0.36 to 0.78) | 0.66 (0.35 to 0.85) | 0.64 (0.39 to 0.82) |
| after week 3 | 0.77 (0.59 to 0.88) | 0.70 (0.52 to 0.87) | 0.71 (0.47 to 0.91) | 0.69 (0.51 to 0.86) |
| after week 4 | 0.79 (0.66 to 0.93) | 0.74 (0.60 to 0.89) | 0.78 (0.63 to 0.92) | 0.73 (0.57 to 0.88) |
| 95% interval contains hidden skill, after week 1 | 98.6% (93.8% to 100.0%) | 96.3% (87.5% to 100.0%) | 98.0% (87.5% to 100.0%) | 96.0% (87.5% to 100.0%) |
| after week 4 | 97.9% (88.9% to 100.0%) | 94.2% (83.3% to 100.0%) | 97.8% (94.4% to 100.0%) | 93.2% (77.8% to 100.0%) |
| Largest rating change after the first session (rating starts at 1.00) | 0.82 (0.53 to 1.26) | 0.94 (0.57 to 1.53) | 0.83 (0.55 to 1.58) | 1.02 (0.58 to 1.51) |
| Estimates of absent players that moved (per run) | 8.4 (4.0 to 12.0) | 7.5 (4.0 to 12.0) | 8.4 (4.0 to 12.0) | 7.6 (4.0 to 12.0) |
| Rating rose after a losing week (player-weeks per run) | 5.2 (2.0 to 8.0) | 5.4 (3.0 to 8.0) | 4.5 (1.0 to 9.0) | 4.8 (2.0 to 8.0) |
| Rating fell after a winning week (player-weeks per run) | 4.7 (1.0 to 9.0) | 4.8 (2.0 to 9.0) | 5.0 (2.0 to 8.0) | 4.9 (2.0 to 8.0) |

### Calibration of the candidate

**v2/independent**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1073 | 50.6% | 50.7% |
| 55% to 60% | 298 | 57.5% | 53.4% |
| 60% to 65% | 276 | 62.5% | 58.0% |
| 65% to 70% | 215 | 67.6% | 60.5% |
| 70% to 80% | 497 | 74.7% | 70.6% |
| 80% to 90% | 413 | 84.9% | 80.1% |
| 90% to 100% | 257 | 94.3% | 87.9% |

**legacy/independent**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1066 | 50.7% | 50.0% |
| 55% to 60% | 307 | 57.5% | 53.7% |
| 60% to 65% | 270 | 62.4% | 59.6% |
| 65% to 70% | 240 | 67.5% | 62.1% |
| 70% to 80% | 491 | 74.7% | 67.4% |
| 80% to 90% | 416 | 84.5% | 75.7% |
| 90% to 100% | 239 | 94.3% | 87.4% |

**v2/misspecified**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1094 | 50.6% | 49.7% |
| 55% to 60% | 250 | 57.7% | 56.8% |
| 60% to 65% | 268 | 62.5% | 54.9% |
| 65% to 70% | 255 | 67.3% | 54.1% |
| 70% to 80% | 507 | 75.0% | 62.3% |
| 80% to 90% | 444 | 85.1% | 72.5% |
| 90% to 100% | 354 | 94.7% | 79.4% |

**legacy/misspecified**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1063 | 50.6% | 50.3% |
| 55% to 60% | 256 | 57.5% | 53.5% |
| 60% to 65% | 284 | 62.6% | 60.9% |
| 65% to 70% | 272 | 67.4% | 62.5% |
| 70% to 80% | 471 | 75.4% | 66.5% |
| 80% to 90% | 510 | 85.1% | 68.4% |
| 90% to 100% | 321 | 94.1% | 78.5% |

Hidden skill exists only in the simulator. These figures say how the candidate behaves on synthetic players; they do not show accuracy for real people.

## Performance Index (experimental candidate, not a rule)

PI = mean of (won - predicted chance) over a player's completed sets, with the frozen prediction above. A team-result residual; it feeds nothing.

### By engine and generator

| Measure | v2/independent | v2/misspecified | legacy/independent | legacy/misspecified |
|---|---|---|---|---|
| Mean PI across players (0 = predictions unbiased) | 0.005 (-0.009 to 0.019) | 0.006 (-0.006 to 0.020) | 0.007 (-0.017 to 0.023) | 0.005 (-0.008 to 0.019) |
| Spread of PI across players (standard deviation) | 0.145 (0.119 to 0.189) | 0.130 (0.100 to 0.164) | 0.144 (0.103 to 0.184) | 0.127 (0.105 to 0.164) |
| Players flagged (PI beyond two standard errors), weeks 2+; about 5% expected if predictions were exact | 7.7% (0.0% to 16.7%) | 11.1% (5.6% to 22.2%) | 9.3% (0.0% to 17.6%) | 9.1% (0.0% to 23.5%) |
| Correlation of PI (weeks 2+) with how far the week-1 rating was below hidden skill | 0.61 (0.32 to 0.78) | 0.62 (0.38 to 0.77) | 0.60 (0.32 to 0.82) | 0.55 (0.15 to 0.83) |
| Correlation of PI (weeks 2+) with hidden skill | 0.45 (0.13 to 0.73) | 0.40 (-0.01 to 0.67) | 0.46 (0.22 to 0.72) | 0.32 (0.05 to 0.58) |
| Correlation of week-1 PI (all predictions 50%) with hidden skill | 0.58 (0.16 to 0.82) | 0.47 (0.19 to 0.74) | 0.47 (0.17 to 0.76) | 0.50 (0.20 to 0.70) |

## Competition

| Group | Sessions | Shared title | Champion's sets minus the median player's | Gap between most and fewest sets played in a session | Champion was the strongest by hidden skill |
|---|---|---|---|---|---|
| v2/independent | 200 | 2.0% | 0.36 | 2.46 | 32.0% |
| legacy/independent | 200 | 3.5% | 0.36 | 2.96 | 27.0% |
| v2/misspecified | 200 | 4.0% | 0.30 | 2.32 | 29.0% |
| legacy/misspecified | 200 | 4.5% | 0.36 | 2.90 | 25.5% |

The champion is the player with the most victories, as the rules say. The table reports unequal opportunity next to it; it does not propose a different champion.

### Score corrections

| Measure | v2/all | legacy/all |
|---|---|---|
| Mis-keyed scores corrected by revision (per run) | 1.62 (0.00 to 4.00) | 1.83 (0.00 to 4.00) |
| Sets counted (per run) | 62.0 (57.0 to 67.0) | 62.1 (56.0 to 68.0) |

### Score distribution

| Group | 6-0 | 6-1 | 6-2 | 6-3 | 6-4 | 7-5 | 7-6 |
|---|---|---|---|---|---|---|---|
| v2/independent | 12.4% | 20.4% | 20.4% | 17.9% | 16.8% | 6.6% | 5.6% |
| legacy/independent | 11.7% | 18.3% | 20.5% | 19.5% | 16.3% | 7.2% | 6.5% |
| v2/misspecified | 20.6% | 21.8% | 18.0% | 16.3% | 13.3% | 6.0% | 4.1% |
| legacy/misspecified | 19.0% | 22.1% | 17.8% | 16.8% | 13.5% | 6.4% | 4.4% |
