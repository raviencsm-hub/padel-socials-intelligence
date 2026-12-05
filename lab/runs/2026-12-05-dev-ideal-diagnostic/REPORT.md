# Simulation lab report: 2026-12-05-dev-ideal-diagnostic

Synthetic data only. Every figure below was produced by the command in this folder's `manifest.json`; cells show the mean across runs with the 5th to 95th percentile in brackets.

- Command: `npx tsx lab/run.ts --set dev --runs 60 --engine v2 --generator ideal --trace 0 --out lab/runs/2026-12-05-dev-ideal-diagnostic`
- Code: commit `b2668ee1dabcbe53363097db2e4f2fa6be42e27c` on `v2-integration`
- Seeds: 60 starting at 2026120500000 (set "dev"); generator: ideal
- Runs: v2 60; 43 s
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
| v2 | 60 | 0 | yes, every run | 100% of runs |

Checked in every run: no double booking, attended time reconciles, only legal scores, no duplicate result, one point per finalized win (recounted from the generator's own record, after score corrections), full replay of the event log equals the live state, the V2 ledger followed every event, and (V2 arm) no protected player passed over without a stated reason.

## Failures and target misses by type

| Engine | Code | Kind | Occurrences | Runs affected | Example id |
|---|---|---|---|---|---|
| v2 | AME-SAME-GROUP | target | 101 | 56 of 60 | `AME-SAME-GROUP/2026120500000/v2/2` |
| v2 | FRE-START-SPREAD | target | 15 | 13 of 60 | `FRE-START-SPREAD/2026120500000/v2/1` |

An id is `code/seed/engine/n`; `npx tsx lab/run.ts --replay <seed> --engine <engine> --generator <generator>` reproduces the run with its full event trace.

## Fair rotation

### By engine

| Measure | v2/all |
|---|---|
| Players attending per session | 15.2 (14.3 to 16.3) |
| Sets completed per session | 14.8 (13.8 to 16.5) |
| Sets interrupted per session | 0.55 (0.00 to 1.00) |
| Largest gap in sets started among full-window players (worst session) | 1.18 (1.00 to 2.00) |
| Same gap, mean of sessions | 0.77 (0.25 to 1.25) |
| Gap in court minutes among full-window players, mean (min) | 37.1 (22.4 to 51.5) |
| Same gap, worst session (min) | 53.5 (40.5 to 73.3) |
| Mean absolute time debt (min) | 15.2 (12.2 to 18.7) |
| Largest absolute time debt (min) | 50.1 (39.1 to 64.4) |
| Total waiting per player per session, mean (min) | 51.1 (42.5 to 62.7) |
| Longest single wait in the run (min) | 64.8 (51.4 to 79.5) |
| 90th percentile single wait (min) | 29.6 (24.4 to 34.5) |
| Most sets in a row by one player | 4.8 (4.0 to 6.0) |
| Court use, share of booked time | 86.9% (81.2% to 91.2%) |
| Court use, share of usable time | 97.6% (97.5% to 97.7%) |
| Free court while four waited and a set could start (court-min per session) | 0.0 (0.0 to 0.0) |
| Free court inside the last-start cutoff (court-min per session) | 57.2 (37.8 to 77.1) |
| Protected players passed over without a reason (per run) | 0.0 (0.0 to 0.0) |

Usable time = booked time minus time a court was free with fewer than four assignable players, minus time a court was free inside the last 38 minutes of the booking (the V2 cutoff, applied to both arms for comparison). This definition is a candidate; docs/08 names the target but does not define it.

## Matchmaking as realized (no skill input)

### By engine

| Measure | v2/all |
|---|---|
| Winning pairs kept together in their next set (per run) | 0.00 (0.00 to 0.00) |
| Partnerships repeated within a session | 4.8% (0.8% to 9.2%) |
| Distinct partnerships / all partnerships (season) | 80.6% (75.0% to 87.3%) |
| Sets where three or four players came straight from the same previous set | 44.3% (31.0% to 58.4%) |
| Most sets two players shared in one session (worst session) | 5.1 (4.0 to 6.0) |
| Close sets (margin of two games or fewer) | 31.9% (23.6% to 40.0%) |
| Blowouts (6-0 or 6-1) | 28.6% (22.4% to 38.2%) |
| Mean margin (games) | 3.49 (3.26 to 3.78) |
| Hidden imbalance: mean distance of the true win chance from 50% | 0.285 (0.249 to 0.321) |
| Suggestions from the fallback instead of the matchmaking engine (per run) | 0.0 (0.0 to 0.0) |
| Suggestions found by bounded search rather than exact search | 9.0% (0.0% to 13.8%) |
| Time to compute a suggestion, median (ms, this machine) | 0.33 (0.26 to 0.44) |
| Same, 95th percentile (ms) | 83.2 (20.6 to 127.6) |
| Same, slowest (ms) | 220.8 (130.7 to 398.4) |

## Rating candidate in shadow (never shown, never used for scheduling)

Predictions are frozen before each session from earlier sessions only. Lower log loss is better; a coin flip scores 0.693. Week 1 is always exactly even, so the comparison uses weeks 2 to 4.

### By engine and generator

| Measure | v2/ideal |
|---|---|
| Candidate log loss, weeks 2+ | 0.571 (0.466 to 0.690) |
| Score-aware Elo (frozen per session), weeks 2+ | 0.599 (0.532 to 0.669) |
| Winner-only Elo (frozen per session), weeks 2+ | 0.613 (0.557 to 0.681) |
| Candidate Brier score, weeks 2+ | 0.195 (0.147 to 0.242) |
| Rank agreement with hidden skill after week 1 | 0.60 (0.27 to 0.84) |
| after week 2 | 0.73 (0.49 to 0.88) |
| after week 3 | 0.80 (0.63 to 0.93) |
| after week 4 | 0.84 (0.75 to 0.93) |
| 95% interval contains hidden skill, after week 1 | 99.1% (93.8% to 100.0%) |
| after week 4 | 98.9% (94.4% to 100.0%) |
| Largest rating change after the first session (rating starts at 1.00) | 0.77 (0.44 to 1.35) |
| Estimates of absent players that moved (per run) | 8.3 (5.0 to 12.0) |
| Rating rose after a losing week (player-weeks per run) | 5.2 (2.0 to 8.0) |
| Rating fell after a winning week (player-weeks per run) | 5.2 (2.0 to 10.0) |

### Calibration of the candidate

**v2/ideal**

| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |
|---|---|---|---|
| 50% to 55% | 1255 | 50.7% | 51.0% |
| 55% to 60% | 300 | 57.6% | 57.7% |
| 60% to 65% | 329 | 62.5% | 60.5% |
| 65% to 70% | 313 | 67.4% | 62.3% |
| 70% to 80% | 591 | 74.8% | 73.9% |
| 80% to 90% | 496 | 84.8% | 80.6% |
| 90% to 100% | 279 | 93.9% | 94.3% |

Hidden skill exists only in the simulator. These figures say how the candidate behaves on synthetic players; they do not show accuracy for real people.

## Performance Index (experimental candidate, not a rule)

PI = mean of (won - predicted chance) over a player's completed sets, with the frozen prediction above. A team-result residual; it feeds nothing.

### By engine and generator

| Measure | v2/ideal |
|---|---|
| Mean PI across players (0 = predictions unbiased) | 0.004 (-0.010 to 0.018) |
| Spread of PI across players (standard deviation) | 0.144 (0.115 to 0.169) |
| Players flagged (PI beyond two standard errors), weeks 2+; about 5% expected if predictions were exact | 8.1% (0.0% to 16.7%) |
| Correlation of PI (weeks 2+) with how far the week-1 rating was below hidden skill | 0.62 (0.44 to 0.85) |
| Correlation of PI (weeks 2+) with hidden skill | 0.50 (0.28 to 0.72) |
| Correlation of week-1 PI (all predictions 50%) with hidden skill | 0.56 (0.29 to 0.76) |

## Competition

| Group | Sessions | Shared title | Champion's sets minus the median player's | Gap between most and fewest sets played in a session | Champion was the strongest by hidden skill |
|---|---|---|---|---|---|
| v2/ideal | 240 | 5.8% | 0.28 | 2.33 | 34.6% |

The champion is the player with the most victories, as the rules say. The table reports unequal opportunity next to it; it does not propose a different champion.

### Score corrections

| Measure | v2/all |
|---|---|
| Mis-keyed scores corrected by revision (per run) | 1.60 (0.00 to 4.00) |
| Sets counted (per run) | 59.4 (55.0 to 66.0) |

### Score distribution

| Group | 6-0 | 6-1 | 6-2 | 6-3 | 6-4 | 7-5 | 7-6 |
|---|---|---|---|---|---|---|---|
| v2/ideal | 10.8% | 17.8% | 19.5% | 20.1% | 17.0% | 8.4% | 6.3% |
