# Integrated system validation, 2026-12-03 (synthetic)

Command: `python -m mmc_ref.integrated --weeks 12 --seeds 1,2,3,4,5,6 --out runs/integrated-2026-12-03/12w` and the same with `--weeks 4 --seeds 11..16`. Raw output: `12w/summary.json`, `12w/per_run.json`, `4w/…`.

**What ran together.** The V2 Fair Rotation Engine, the Adaptive Matchmaking Engine, the ACR (official fit at every session close, live refit after every finished set, Session Challenge Index), the publication pipeline and the competition engine, inside a discrete-event simulation of a session: asynchronous courts, an organizer approval delay of 30–90 seconds, late arrivals (20%), planned early departures (10%), voluntary rest (8% after a set), a walk-in in half the sessions, interrupted sets (2% plus any set the booking cuts off), courts with shorter bookings (20%), and one score correction made after the season on a week-1 result.

**What it is not.** Hidden abilities exist only in simulation. Internet loss and concurrent devices are not simulated here; they are covered by tests of the application and of `ame.approve` and `pipeline` (stale proposal refused, stale rating run refused). The engines ran in Python; the TypeScript port of the fairness engine is proven identical separately, the matchmaking and rating ports are not built yet.

Each cell is 72 sessions (12 weeks × 6 seeds) unless marked 4 weeks (24 sessions).

## Fairness and court use, 12 weeks


### 12 on 3

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 84.3% | 1.90 | 62 / 127 | 1.3 / 5 | 68.1% (504) | 25.6% |
| Winner stays | 84.8% | 1.81 | 55 / 124 | 1.1 / 3 | 99.5% (741) | 18.5% |
| V2 fairness, random pairs | 84.6% | 1.26 | 53 / 113 | 1.0 / 2 | 66.1% (557) | 27.6% |
| V2 fairness, fallback pairs (M01) | 85.2% | 1.35 | 54 / 85 | 1.0 / 2 | 100.0% (562) | 25.9% |
| Full V2: fairness + matchmaking + rating | 85.2% | 1.11 | 54 / 118 | 1.2 / 2 | 100.0% (585) | 20.4% |

### 13 on 3

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 91.6% | 2.26 | 61 / 116 | 1.2 / 4 | 69.0% (478) | 21.6% |
| Winner stays | 91.7% | 1.94 | 53 / 110 | 1.0 / 3 | 99.9% (773) | 12.3% |
| V2 fairness, random pairs | 91.7% | 1.50 | 54 / 112 | 1.1 / 2 | 65.8% (497) | 24.5% |
| V2 fairness, fallback pairs (M01) | 92.0% | 1.32 | 53 / 90 | 0.9 / 2 | 100.0% (478) | 18.9% |
| Full V2: fairness + matchmaking + rating | 92.2% | 1.25 | 54 / 108 | 1.1 / 2 | 100.0% (555) | 12.3% |

### 18 on 3

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 96.8% | 2.90 | 118 / 195 | 5.2 / 12 | 69.0% (158) | 8.4% |
| Winner stays | 96.8% | 2.79 | 87 / 140 | 3.3 / 5 | 99.8% (831) | 4.1% |
| V2 fairness, random pairs | 96.8% | 1.12 | 68 / 119 | 2.1 / 3 | 70.7% (328) | 13.6% |
| V2 fairness, fallback pairs (M01) | 96.7% | 1.15 | 66 / 117 | 2.0 / 3 | 100.0% (354) | 9.3% |
| Full V2: fairness + matchmaking + rating | 96.9% | 1.17 | 67 / 119 | 2.0 / 3 | 100.0% (339) | 4.8% |

### 20 on 3

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 96.9% | 3.22 | 133 / 201 | 6.2 / 12 | 65.2% (141) | 7.5% |
| Winner stays | 96.9% | 3.04 | 92 / 135 | 4.0 / 6 | 100.0% (834) | 2.9% |
| V2 fairness, random pairs | 97.0% | 1.18 | 71 / 117 | 2.3 / 4 | 64.3% (530) | 19.9% |
| V2 fairness, fallback pairs (M01) | 96.9% | 1.18 | 72 / 123 | 2.4 / 4 | 100.0% (515) | 11.8% |
| Full V2: fairness + matchmaking + rating | 97.0% | 1.11 | 70 / 103 | 2.2 / 4 | 100.0% (518) | 6.8% |

### 24 on 4

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 96.9% | 2.94 | 121 / 192 | 7.0 / 16 | 70.1% (177) | 6.9% |
| Winner stays | 96.9% | 2.71 | 80 / 133 | 3.8 / 6 | 100.0% (1058) | 3.3% |
| V2 fairness, random pairs | 96.9% | 1.31 | 65 / 111 | 2.3 / 3 | 63.1% (647) | 18.2% |
| V2 fairness, fallback pairs (M01) | 96.9% | 1.39 | 64 / 101 | 2.3 / 3 | 100.0% (696) | 14.3% |
| Full V2: fairness + matchmaking + rating | 97.0% | 1.28 | 66 / 111 | 2.4 / 4 | 100.0% (652) | 7.7% |

### 30 on 5

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 96.8% | 3.26 | 121 / 191 | 8.8 / 18 | 64.0% (178) | 5.7% |
| Winner stays | 96.7% | 3.17 | 82 / 135 | 5.1 / 7 | 99.9% (1382) | 2.4% |
| V2 fairness, random pairs | 96.8% | 1.47 | 64 / 102 | 2.9 / 5 | 66.2% (600) | 13.4% |
| V2 fairness, fallback pairs (M01) | 96.8% | 1.49 | 65 / 94 | 3.0 / 5 | 100.0% (630) | 7.8% |
| Full V2: fairness + matchmaking + rating | 96.8% | 1.36 | 64 / 99 | 2.9 / 5 | 100.0% (620) | 4.7% |

### mixed

| Policy | Usable court use | Start spread (max − min) | Longest wait, mean / worst (min) | Most missed turns, mean / worst | Winning pairs split | Same-day partner repeats |
|---|---|---|---|---|---|---|
| Random | 93.2% | 2.78 | 103 / 240 | 4.0 / 13 | 60.4% (323) | 16.1% |
| Winner stays | 93.5% | 2.62 | 78 / 186 | 2.6 / 6 | 99.7% (772) | 8.5% |
| V2 fairness, random pairs | 93.3% | 1.18 | 66 / 121 | 1.7 / 3 | 69.7% (455) | 19.5% |
| V2 fairness, fallback pairs (M01) | 93.4% | 1.17 | 64 / 113 | 1.6 / 4 | 100.0% (461) | 14.3% |
| Full V2: fairness + matchmaking + rating | 93.5% | 1.15 | 66 / 115 | 1.7 / 3 | 100.0% (458) | 9.7% |

## Competitiveness and rating, full V2 against the fairness-only policy

| Scenario | Weeks | Sets truly balanced (35–65%): fairness only | Full V2 | Sets predicted balanced by V2 | Close sets (loser ≥ 4 games): fairness only | Full V2 | Rating rank correlation with hidden skill |
|---|---|---|---|---|---|---|---|
| 12 on 3 | 4 | 21% | 21% | 70% | 29% | 29% | 0.76 |
| 13 on 3 | 4 | 21% | 23% | 73% | 29% | 29% | 0.74 |
| 18 on 3 | 4 | 16% | 25% | 79% | 29% | 27% | 0.77 |
| 20 on 3 | 4 | 15% | 21% | 75% | 27% | 28% | 0.77 |
| 24 on 4 | 4 | 17% | 22% | 75% | 25% | 31% | 0.78 |
| 30 on 5 | 4 | 16% | 24% | 80% | 28% | 31% | 0.87 |
| mixed | 4 | 18% | 19% | 72% | 26% | 29% | 0.79 |
| 12 on 3 | 12 | 19% | 24% | 55% | 25% | 27% | 0.84 |
| 13 on 3 | 12 | 17% | 27% | 63% | 30% | 33% | 0.88 |
| 18 on 3 | 12 | 19% | 23% | 63% | 25% | 30% | 0.87 |
| 20 on 3 | 12 | 18% | 25% | 63% | 26% | 29% | 0.88 |
| 24 on 4 | 12 | 21% | 29% | 67% | 29% | 33% | 0.90 |
| 30 on 5 | 12 | 18% | 31% | 66% | 28% | 32% | 0.93 |
| mixed | 12 | 19% | 24% | 63% | 25% | 28% | 0.91 |

## Recommendation latency and search mode (full V2, Python reference, budget set to 400 ms for the simulation)

| Scenario | Weeks | Median | 95th percentile | Maximum | Solved exhaustively |
|---|---|---|---|---|---|
| 12 on 3 | 4 | 1 ms | 4 ms | 300 ms | 100% |
| 13 on 3 | 4 | 1 ms | 2 ms | 38 ms | 100% |
| 18 on 3 | 4 | 1 ms | 20 ms | 409 ms | 98% |
| 20 on 3 | 4 | 1 ms | 116 ms | 423 ms | 96% |
| 24 on 4 | 4 | 1 ms | 137 ms | 417 ms | 96% |
| 30 on 5 | 4 | 1 ms | 16 ms | 412 ms | 96% |
| mixed | 4 | 1 ms | 7 ms | 411 ms | 98% |
| 12 on 3 | 12 | 1 ms | 4 ms | 316 ms | 100% |
| 13 on 3 | 12 | 1 ms | 4 ms | 42 ms | 100% |
| 18 on 3 | 12 | 1 ms | 43 ms | 410 ms | 99% |
| 20 on 3 | 12 | 1 ms | 215 ms | 420 ms | 96% |
| 24 on 4 | 12 | 1 ms | 310 ms | 415 ms | 95% |
| 30 on 5 | 12 | 2 ms | 19 ms | 405 ms | 96% |
| mixed | 12 | 1 ms | 12 ms | 418 ms | 98% |

## Integrity across all runs (3360 simulated sessions)

| Check | Result |
|---|---|
| Assignments refused by the fairness engine (double booking, unavailable player, illegal court) | 0 |
| Ranked sets started inside the booking cutoff | 0 |
| Session points equal two per counted set | all sessions |
| Official rating runs published at session close | 672 of 672 |
| Score correction after the season (full V2): standings republished as a revision, original kept, stale rating run refused, rerun published, earlier snapshots kept | 84 of 84 seasons |

## Reading against the Gate 3 targets (docs/20)

| Target | Result | Status |
|---|---|---|
| Usable court use ≥ 90% | 92–97% with 13 or more players; **85% with exactly 12 on 3 courts** (nobody spare: every approval delay and the cutoff tail leave a court empty) | Met except 12 on 3 |
| Start spread ≤ 1 when feasible | Mean 1.1–1.4 under V2 (1.8–3.3 under random or winner-stays) | **Not met as a mean**; about half what the unfair policies give |
| Zero avoidable protected bypass | Mean most-missed turns 1.0–2.8; worst 4–5 with 24–30 players, where one free court has four places and more than four players are already protected | **Not met at 18+ players.** docs/04 allows this when capacity is the cause; whether these are "avoidable" needs a per-case check that is not built |
| ≥ 95% immediate winning-partner split | 100% under V2 (60–70% under random pairing) | Met |
| ≥ 70% of sets predicted 35–65% | 55–68% at 12 weeks; 69–80% at 4 weeks, when everyone is still near 1.00 and almost any set is predicted even | **Not met at 12 weeks** |
| P95 recommendation under 2 s | P95 4–310 ms, maximum 420 ms with a 400 ms budget | Met in the Python reference |
| No more than 2 consecutive sets when others wait | Not measured in this run | **Unmeasured** |

## Findings

1. **Fairness is the clear gain.** V2 fairness cuts the start spread from about 3 to about 1.2 and the longest wait by 40–50% at 18 or more players, at the same court use. Random and winner-stays leave some players waiting three hours in the worst sessions.
2. **Matchmaking adds a modest, real improvement in balance**: truly balanced sets rise from 17–21% to 23–32% at 12 weeks, close sets from about 26% to 27–35%, and same-day partner repeats fall by half or more. It does not come close to 70%. The blueprint's own V1 research found the same ceiling (27%); with fairness deciding who plays, there is little freedom left to balance teams.
3. **Fairness is not paid for by quality.** Full V2 has the same start spread as the fairness-only policy within noise (1.11–1.43 vs 1.15–1.49).
4. **Full V2 completes slightly fewer sets** (for example 15.7 vs 16.4 per session at 18 on 3), because closer sets run longer.
5. **The rating keeps up while steering its own schedule**: rank correlation with hidden skill 0.84–0.92 after 12 weeks, every official run published, every correction handled as specified.
6. **Twelve players on three courts** is the weak case for court use, as the worked example in docs/04 anticipates.

## Limits

Six seeds per cell. Rest, lateness and approval delay are assumed rates, not measured ones. The "truly balanced" figure uses hidden skill and cannot be observed in real play. Consecutive-set limits, the synchronisation window and unranked sets are not exercised. No real data.
