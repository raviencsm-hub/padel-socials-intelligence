# Simulation lab report: 2026-12-05-dev-experiment-sigmaMatch-0.45

Synthetic data only. Every figure below was produced by the command in this folder's `manifest.json`; cells show the mean across runs with the 5th to 95th percentile in brackets.

- Command: `npx tsx lab/run.ts --set dev --runs 100 --engine v2 --trace 0 --acr {"sigmaMatch":0.45} --out lab/runs/2026-12-05-dev-experiment-sigmaMatch-0.45`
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
- Rating candidate `acr-ts-2.0-candidate.1` with EXPERIMENTAL parameters (sigma0 0.5, tau 0.05, sigmaMatch 0.45); Performance Index `pi-candidate-0.1`; generator `lab-generator-1.0`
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
| Time to compute a suggestion, median (ms, this machine) | 0.33 (0.27 to 0.44) |
| Same, 95th percentile (ms) | 81.4 (17.6 to 146.4) |
| Same, slowest (ms) | 214.5 (120.8 to 412.7) |

## Rating candidate in shadow (never shown, never used for scheduling)

Predictions are frozen before each session from earlier sessions only. Lower log loss is better; a coin flip scores 0.693. Week 1 is always exactly even, so the comparison uses weeks 2 to 4.

### By engine and generator

| Measure | v2/independent | v2/misspecified |
|---|---|---|
| Candidate log loss, weeks 2+ | 0.598 (0.492 to 0.741) | 0.666 (0.496 to 0.824) |
| Score-aware Elo (frozen per session), weeks 2+ | 0.612 (0.545 to 0.704) | 0.643 (0.553 to 0.739) |
| Winner-only Elo (frozen per session), weeks 2+ | 0.625 (0.568 to 0.704) | 0.648 (0.563 to 0.727) |
| Candidate Brier score, weeks 2+ | 0.206 (0.159 to 0.271) | 0.231 (0.164 to 0.305) |
| Rank agreement with hidden skill after week 1 | 0.60 (0.19 to 0.85) | 0.50 (0.14 to 0.82) |
| after week 2 | 0.70 (0.45 to 0.89) | 0.61 (0.35 to 0.78) |
| after week 3 | 0.77 (0.59 to 0.88) | 0.70 (0.50 to 0.86) |
| after week 4 | 0.79 (0.66 to 0.93) | 0.74 (0.60 to 0.89) |
| 95% interval contains hidden skill, after week 1 | 99.0% (93.8% to 100.0%) | 97.3% (87.5% to 100.0%) |
| after week 4 | 98.6% (94.4% to 100.0%) | 95.1% (83.3% to 100.0%) |
| Largest rating change after the first session (rating starts at 1.00) | 0.76 (0.48 to 1.15) | 0.87 (0.53 to 1.40) |
| Estimates of absent players that moved (per run) | 8.4 (4.0 to 12.0) | 7.5 (4.0 to 12.0) |
| Rating rose after a losing week (player-weeks per run) | 4.8 (2.0 to 8.0) | 4.9 (2.0 to 8.0) |
| Rating fell after a winning week (player-weeks per run) | 4.2 (1.0 to 8.0) | 4.5 (1.0 to 8.0) |

### Calibration of the candidate

**v2/independent**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1116 | 50.7% | 50.1% |
| 55% to 60% | 345 | 57.5% | 53.9% |
| 60% to 65% | 270 | 62.4% | 58.5% |
| 65% to 70% | 286 | 67.6% | 62.9% |
| 70% to 80% | 496 | 74.7% | 74.8% |
| 80% to 90% | 361 | 84.6% | 82.8% |
| 90% to 100% | 155 | 93.8% | 90.3% |

**v2/misspecified**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1131 | 50.7% | 50.2% |
| 55% to 60% | 287 | 57.6% | 55.1% |
| 60% to 65% | 325 | 62.4% | 53.5% |
| 65% to 70% | 271 | 67.5% | 60.1% |
| 70% to 80% | 513 | 74.8% | 64.5% |
| 80% to 90% | 420 | 84.9% | 74.0% |
| 90% to 100% | 225 | 94.3% | 81.8% |

Hidden skill exists only in the simulator. These figures say how the candidate behaves on synthetic players; they do not show accuracy for real people.

## Performance Index (experimental candidate, not a rule)

PI = mean of (won - predicted chance) over a player's completed sets, with the frozen prediction above. A team-result residual; it feeds nothing.

### By engine and generator

| Measure | v2/independent | v2/misspecified |
|---|---|---|
| Mean PI across players (0 = predictions unbiased) | 0.005 (-0.010 to 0.019) | 0.007 (-0.006 to 0.020) |
| Spread of PI across players (standard deviation) | 0.149 (0.123 to 0.191) | 0.133 (0.102 to 0.167) |
| Players flagged (PI beyond two standard errors), weeks 2+; about 5% expected if predictions were exact | 7.1% (0.0% to 16.7%) | 9.5% (0.0% to 22.2%) |
| Correlation of PI (weeks 2+) with how far the week-1 rating was below hidden skill | 0.61 (0.32 to 0.78) | 0.62 (0.38 to 0.77) |
| Correlation of PI (weeks 2+) with hidden skill | 0.49 (0.18 to 0.74) | 0.44 (0.05 to 0.69) |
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
