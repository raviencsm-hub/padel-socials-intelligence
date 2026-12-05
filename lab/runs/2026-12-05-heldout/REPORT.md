# Simulation lab report: 2026-12-05-heldout

Synthetic data only. Every figure below was produced by the command in this folder's `manifest.json`; cells show the mean across runs with the 5th to 95th percentile in brackets.

- Command: `npx tsx lab/run.ts --set heldout --runs 100 --out lab/runs/2026-12-05-heldout`
- Code: commit `b2668ee1dabcbe53363097db2e4f2fa6be42e27c` on `v2-integration`
- Seeds: 100 starting at 2027010100000 (set "heldout"); generator: even run index: independent; odd: misspecified
- Runs: v2 100, legacy 100; 78 s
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
| legacy | AME-SAME-GROUP | target | 231 | 94 of 100 | `AME-SAME-GROUP/2027010100001/legacy/3` |
| legacy | FRE-AVOIDABLE-IDLE | target | 87 | 61 of 100 | `FRE-AVOIDABLE-IDLE/2027010100000/legacy/8` |
| legacy | FRE-PROTECTED-BYPASS | target | 860 | 100 of 100 | `FRE-PROTECTED-BYPASS/2027010100000/legacy/1` |
| legacy | FRE-START-SPREAD | target | 160 | 92 of 100 | `FRE-START-SPREAD/2027010100000/legacy/2` |
| legacy | FRE-UTILIZATION | target | 1 | 1 of 100 | `FRE-UTILIZATION/2027010100025/legacy/8` |
| v2 | AME-SAME-GROUP | target | 224 | 97 of 100 | `AME-SAME-GROUP/2027010100000/v2/1` |
| v2 | FRE-START-SPREAD | target | 32 | 27 of 100 | `FRE-START-SPREAD/2027010100005/v2/2` |

An id is `code/seed/engine/n`; `npx tsx lab/run.ts --replay <seed> --engine <engine> --generator <generator>` reproduces the run with its full event trace.

## Fair rotation

### By engine

| Measure | v2/all | legacy/all |
|---|---|---|
| Players attending per session | 15.3 (14.3 to 16.3) | 15.3 (14.3 to 16.3) |
| Sets completed per session | 15.4 (14.5 to 16.8) | 15.6 (14.3 to 16.8) |
| Sets interrupted per session | 0.50 (0.00 to 1.25) | 2.70 (2.25 to 3.00) |
| Largest gap in sets started among full-window players (worst session) | 1.29 (1.00 to 2.00) | 2.08 (1.00 to 3.00) |
| Same gap, mean of sessions | 0.80 (0.25 to 1.25) | 1.38 (1.00 to 2.00) |
| Gap in court minutes among full-window players, mean (min) | 37.3 (24.6 to 51.6) | 56.6 (38.5 to 75.6) |
| Same gap, worst session (min) | 52.5 (33.6 to 75.5) | 84.3 (54.0 to 116.5) |
| Mean absolute time debt (min) | 14.8 (12.1 to 17.9) | 19.8 (15.9 to 23.5) |
| Largest absolute time debt (min) | 49.0 (38.2 to 64.4) | 69.1 (52.0 to 89.7) |
| Total waiting per player per session, mean (min) | 51.4 (43.1 to 61.9) | 40.0 (32.6 to 47.6) |
| Longest single wait in the run (min) | 61.4 (46.9 to 77.8) | 79.5 (59.1 to 104.2) |
| 90th percentile single wait (min) | 29.3 (24.6 to 34.7) | 24.4 (19.8 to 29.4) |
| Most sets in a row by one player | 5.0 (4.0 to 6.0) | 6.3 (5.0 to 7.0) |
| Court use, share of booked time | 87.1% (81.1% to 91.3%) | 92.9% (86.8% to 97.2%) |
| Court use, share of usable time | 97.5% (97.3% to 97.7%) | 96.8% (95.5% to 97.5%) |
| Free court while four waited and a set could start (court-min per session) | 0.0 (0.0 to 0.0) | 3.4 (0.0 to 12.1) |
| Free court inside the last-start cutoff (court-min per session) | 58.2 (38.1 to 75.3) | 8.9 (0.0 to 23.6) |
| Protected players passed over without a reason (per run) | 0.0 (0.0 to 0.0) | 11.1 (3.0 to 24.0) |

Usable time = booked time minus time a court was free with fewer than four assignable players, minus time a court was free inside the last 38 minutes of the booking (the V2 cutoff, applied to both arms for comparison). This definition is a candidate; docs/08 names the target but does not define it.

## Matchmaking as realized (no skill input)

### By engine

| Measure | v2/all | legacy/all |
|---|---|---|
| Winning pairs kept together in their next set (per run) | 0.00 (0.00 to 0.00) | 0.00 (0.00 to 0.00) |
| Partnerships repeated within a session | 5.3% (1.6% to 11.1%) | 6.6% (2.2% to 12.7%) |
| Distinct partnerships / all partnerships (season) | 80.0% (73.8% to 85.4%) | 76.8% (69.6% to 83.6%) |
| Sets where three or four players came straight from the same previous set | 45.7% (30.2% to 60.7%) | 38.4% (21.2% to 53.8%) |
| Most sets two players shared in one session (worst session) | 5.1 (5.0 to 6.0) | 5.6 (4.0 to 7.0) |
| Close sets (margin of two games or fewer) | 26.7% (15.6% to 37.9%) | 27.9% (19.7% to 36.7%) |
| Blowouts (6-0 or 6-1) | 35.6% (23.0% to 48.4%) | 35.5% (22.8% to 48.4%) |
| Mean margin (games) | 3.74 (3.37 to 4.15) | 3.73 (3.36 to 4.12) |
| Hidden imbalance: mean distance of the true win chance from 50% | 0.291 (0.256 to 0.325) | 0.287 (0.258 to 0.319) |
| Suggestions from the fallback instead of the matchmaking engine (per run) | 0.0 (0.0 to 0.0) | 0.0 (0.0 to 0.0) |
| Suggestions found by bounded search rather than exact search | 9.8% (4.2% to 16.7%) | n/a |
| Time to compute a suggestion, median (ms, this machine) | 0.31 (0.26 to 0.43) | 0.02 (0.02 to 0.04) |
| Same, 95th percentile (ms) | 84.5 (17.3 to 148.0) | 0.1 (0.1 to 0.2) |
| Same, slowest (ms) | 201.7 (114.6 to 307.8) | 0.4 (0.1 to 1.1) |

## Rating candidate in shadow (never shown, never used for scheduling)

Predictions are frozen before each session from earlier sessions only. Lower log loss is better; a coin flip scores 0.693. Week 1 is always exactly even, so the comparison uses weeks 2 to 4.

### By engine and generator

| Measure | v2/independent | v2/misspecified | legacy/independent | legacy/misspecified |
|---|---|---|---|---|
| Candidate log loss, weeks 2+ | 0.629 (0.514 to 0.749) | 0.694 (0.498 to 0.885) | 0.636 (0.476 to 0.764) | 0.708 (0.565 to 0.871) |
| Score-aware Elo (frozen per session), weeks 2+ | 0.621 (0.557 to 0.704) | 0.649 (0.551 to 0.725) | 0.629 (0.538 to 0.702) | 0.650 (0.586 to 0.740) |
| Winner-only Elo (frozen per session), weeks 2+ | 0.633 (0.578 to 0.695) | 0.653 (0.582 to 0.718) | 0.639 (0.574 to 0.702) | 0.655 (0.604 to 0.740) |
| Candidate Brier score, weeks 2+ | 0.218 (0.175 to 0.272) | 0.240 (0.168 to 0.289) | 0.221 (0.158 to 0.268) | 0.246 (0.193 to 0.304) |
| Rank agreement with hidden skill after week 1 | 0.55 (0.29 to 0.79) | 0.51 (0.16 to 0.76) | 0.56 (0.24 to 0.83) | 0.49 (0.12 to 0.73) |
| after week 2 | 0.64 (0.38 to 0.84) | 0.63 (0.27 to 0.81) | 0.63 (0.33 to 0.84) | 0.61 (0.40 to 0.82) |
| after week 3 | 0.71 (0.55 to 0.84) | 0.74 (0.51 to 0.89) | 0.73 (0.55 to 0.88) | 0.68 (0.44 to 0.85) |
| after week 4 | 0.74 (0.56 to 0.85) | 0.74 (0.56 to 0.90) | 0.78 (0.63 to 0.89) | 0.71 (0.55 to 0.86) |
| 95% interval contains hidden skill, after week 1 | 97.8% (93.8% to 100.0%) | 96.4% (81.3% to 100.0%) | 97.8% (87.5% to 100.0%) | 95.9% (87.5% to 100.0%) |
| after week 4 | 95.9% (88.9% to 100.0%) | 94.0% (83.3% to 100.0%) | 96.6% (88.9% to 100.0%) | 93.2% (83.3% to 100.0%) |
| Largest rating change after the first session (rating starts at 1.00) | 0.85 (0.53 to 1.35) | 0.98 (0.53 to 1.68) | 0.86 (0.49 to 1.58) | 0.96 (0.50 to 1.73) |
| Estimates of absent players that moved (per run) | 7.2 (4.0 to 12.0) | 8.6 (4.0 to 14.0) | 7.2 (4.0 to 12.0) | 8.6 (4.0 to 14.0) |
| Rating rose after a losing week (player-weeks per run) | 5.3 (2.0 to 8.0) | 4.7 (2.0 to 8.0) | 4.6 (2.0 to 8.0) | 4.3 (2.0 to 8.0) |
| Rating fell after a winning week (player-weeks per run) | 4.8 (2.0 to 7.0) | 5.4 (2.0 to 9.0) | 5.1 (1.0 to 8.0) | 4.6 (2.0 to 8.0) |

### Calibration of the candidate

**v2/independent**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1069 | 50.7% | 50.7% |
| 55% to 60% | 296 | 57.4% | 53.7% |
| 60% to 65% | 258 | 62.4% | 58.9% |
| 65% to 70% | 262 | 67.5% | 63.7% |
| 70% to 80% | 500 | 74.8% | 66.6% |
| 80% to 90% | 420 | 84.8% | 74.3% |
| 90% to 100% | 239 | 94.1% | 88.3% |

**legacy/independent**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1061 | 50.7% | 50.7% |
| 55% to 60% | 295 | 57.4% | 51.2% |
| 60% to 65% | 270 | 62.7% | 58.1% |
| 65% to 70% | 274 | 67.4% | 63.5% |
| 70% to 80% | 491 | 74.8% | 68.4% |
| 80% to 90% | 404 | 84.8% | 73.0% |
| 90% to 100% | 254 | 94.1% | 85.4% |

**v2/misspecified**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1074 | 50.6% | 50.0% |
| 55% to 60% | 268 | 57.5% | 51.1% |
| 60% to 65% | 255 | 62.5% | 49.4% |
| 65% to 70% | 254 | 67.5% | 53.9% |
| 70% to 80% | 469 | 74.9% | 62.3% |
| 80% to 90% | 461 | 85.0% | 70.5% |
| 90% to 100% | 352 | 94.3% | 79.3% |

**legacy/misspecified**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1103 | 50.6% | 49.9% |
| 55% to 60% | 304 | 57.5% | 54.6% |
| 60% to 65% | 262 | 62.5% | 56.5% |
| 65% to 70% | 281 | 67.4% | 60.1% |
| 70% to 80% | 493 | 75.1% | 60.9% |
| 80% to 90% | 432 | 84.8% | 66.0% |
| 90% to 100% | 311 | 94.5% | 77.2% |

Hidden skill exists only in the simulator. These figures say how the candidate behaves on synthetic players; they do not show accuracy for real people.

## Performance Index (experimental candidate, not a rule)

PI = mean of (won - predicted chance) over a player's completed sets, with the frozen prediction above. A team-result residual; it feeds nothing.

### By engine and generator

| Measure | v2/independent | v2/misspecified | legacy/independent | legacy/misspecified |
|---|---|---|---|---|
| Mean PI across players (0 = predictions unbiased) | 0.003 (-0.012 to 0.013) | 0.004 (-0.010 to 0.017) | 0.003 (-0.011 to 0.018) | 0.004 (-0.007 to 0.018) |
| Spread of PI across players (standard deviation) | 0.138 (0.120 to 0.176) | 0.130 (0.104 to 0.158) | 0.134 (0.106 to 0.161) | 0.132 (0.104 to 0.178) |
| Players flagged (PI beyond two standard errors), weeks 2+; about 5% expected if predictions were exact | 8.6% (0.0% to 16.7%) | 11.0% (0.0% to 27.8%) | 9.4% (0.0% to 27.8%) | 11.2% (0.0% to 27.8%) |
| Correlation of PI (weeks 2+) with how far the week-1 rating was below hidden skill | 0.60 (0.42 to 0.75) | 0.59 (0.25 to 0.86) | 0.61 (0.29 to 0.80) | 0.60 (0.39 to 0.83) |
| Correlation of PI (weeks 2+) with hidden skill | 0.44 (0.19 to 0.68) | 0.33 (0.08 to 0.58) | 0.44 (0.15 to 0.67) | 0.37 (0.07 to 0.73) |
| Correlation of week-1 PI (all predictions 50%) with hidden skill | 0.52 (0.22 to 0.73) | 0.48 (0.17 to 0.73) | 0.53 (0.25 to 0.75) | 0.47 (0.07 to 0.72) |

## Competition

| Group | Sessions | Shared title | Champion's sets minus the median player's | Gap between most and fewest sets played in a session | Champion was the strongest by hidden skill |
|---|---|---|---|---|---|
| v2/independent | 200 | 5.0% | 0.29 | 2.35 | 25.0% |
| legacy/independent | 200 | 2.5% | 0.42 | 2.92 | 24.0% |
| v2/misspecified | 200 | 2.5% | 0.34 | 2.42 | 26.0% |
| legacy/misspecified | 200 | 3.0% | 0.40 | 3.00 | 22.0% |

The champion is the player with the most victories, as the rules say. The table reports unequal opportunity next to it; it does not propose a different champion.

### Score corrections

| Measure | v2/all | legacy/all |
|---|---|---|
| Mis-keyed scores corrected by revision (per run) | 2.03 (0.00 to 5.00) | 2.04 (0.00 to 4.00) |
| Sets counted (per run) | 61.8 (58.0 to 67.0) | 62.4 (57.0 to 67.0) |

### Score distribution

| Group | 6-0 | 6-1 | 6-2 | 6-3 | 6-4 | 7-5 | 7-6 |
|---|---|---|---|---|---|---|---|
| v2/independent | 12.3% | 18.6% | 20.0% | 19.4% | 15.6% | 7.5% | 6.5% |
| legacy/independent | 11.8% | 19.1% | 20.2% | 18.7% | 16.8% | 7.5% | 6.0% |
| v2/misspecified | 19.0% | 21.6% | 19.6% | 16.2% | 12.8% | 6.4% | 4.5% |
| legacy/misspecified | 20.0% | 20.2% | 18.2% | 16.2% | 15.0% | 6.7% | 3.8% |
