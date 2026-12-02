# 08 | Validation report and release criteria

## Executed research prototype — 28 November 2026
This is an actual synthetic test, not a live product test. The Python scripts and machine-readable results are included. Four seeds × two scenarios × five policies × 52 weeks = 2,080 session runs, with 47,574 ranked starts and 47,523 completed sets. The 4- and 12-week numbers are prefixes of the same simulations, not additional independent trials. Four seeds are a limited sample. All players begin at visible 1.00; 26 underlying hidden abilities drift over time with two systematic trends. Two entrants withheld until week 5; actual attendance randomized weekly. Typical 18 players / 3 courts / 240 minutes. Mixed cycles (18/3,13/3,20/3,12/3,8/2,24/4,16/2,19/3), random late arrivals/departures, some shortened court windows. Set generation uses a logistic game probability with random match-level shock (SD .45), legal terminating set, duration based on game count and noise. All policies use same attendance and hidden ability per seed, but different match assignments and consequently different random match draws. A conservative 38-minute start cutoff is shared. No real club data. No organizer approval latency, voluntary rest or actual service-side effects simulated; those must be tested later.

Policies: random selection and pairing; winner-first continuation; fair selection with random groups and partner split; adaptive (fair selection, sorting by frozen rating + bounded form, best of three pairings, simple calibration swaps); adaptive-joint variant (local swaps across simultaneously assigned courts, different quality weights, stronger protected-skip ordering). Both adaptive versions fit dynamic MAP at session end; no actual posterior variance or posterior-integrated prediction in prototype. The simulator models new players' states from week zero, even if they enter later; production requires identical entry priors. It models time debt using booked capacity and counts starts, not the complete production eligibility/cutoff and completed-opportunity logic. Do not use the simulator as a finished engine.

## Rotation and matchmaking results: 52 weeks
Average per session unless noted. Typical scenario, 208 sessions per policy.

| Policy | Booked utilization | Full-window start spread | Abs time debt | Close sets | Hidden skill balance |
|---|---:|---:|---:|---:|---:|
| Random | 90.1% | 4.02 | 26.6 min | 25.0% | 15.9% |
| Winner-first | 90.2% | 4.01 | 27.9 min | 24.8% | 14.1% |
| Fair + random groups | 90.3% | 1.17 | 17.0 min | 26.8% | 15.8% |
| Adaptive | 90.3% | 1.21 | 17.1 min | 33.4% | 27.3% |
| Adaptive-joint | 90.1% | 1.12 | 17.1 min | 25.6% | 14.8% |

Mixed scenario, 208 sessions per policy.

| Policy | Booked utilization | Full-window start spread | Abs time debt | Close sets | Hidden skill balance |
|---|---:|---:|---:|---:|---:|
| Random | 86.1% | 3.19 | 25.3 min | 24.5% | 16.0% |
| Winner-first | 85.3% | 3.17 | 27.0 min | 26.0% | 15.5% |
| Fair + random groups | 85.9% | 1.06 | 19.4 min | 25.1% | 16.4% |
| Adaptive | 86.3% | 1.16 | 18.4 min | 33.4% | 26.8% |
| Adaptive-joint | 85.7% | 1.07 | 19.4 min | 26.6% | 16.2% |

Definitions: utilization = occupied physical court minutes / booked minutes; start spread = max−min number of starts among full-window attendees; absolute time debt = mean absolute actual minus theoretical booked-capacity entitlement (includes idle cutoff tail); close sets = loser >=4 games / completed sets; hidden skill balance = starts with true latent set-win probability 35–65% under independent-game DP, excluding random match shock. Hidden balance is unavailable in real sessions and is not the same as the system's predicted probability or observed close-score rate. Do not compare them as identical. More than 90% typical utilization but not mixed; actual mixed usable capacity needs a separate metric. All tested policies had zero duplicate-player-at-assignment violations under single-threaded simulation, not proof of database concurrency safety. Adaptive typical worst bypass 2, mixed 5 (joint variant 3); worst observed continuous wait including final no-start tail typical 73.0 min, mixed 104.2 min (joint mixed 93.2 min); random typical 170.9, mixed 196.4. No attendee had zero starts in adaptive policies, while random mixed had 3 such attendee instances. Winning-partner split rate rounded 100% in adaptive (per previous winner's next start). Average completed sets per typical adaptive session 23.16, mixed 21.07.

**Decision:** keep basic adaptive as experimental matchmaking baseline; stronger fair rotation is supported directionally, but fixed selected quartets and the tested joint-swap variant are not sufficient for competitiveness. Joint swap variant improves some fairness metrics but sacrifices match quality. Do not promote it simply for sophistication. Implement full constrained optimization among same-priority candidates, protect oldest underserved and test multiple cutoffs and objective weights. Measure the best feasible balance given eligible pool (oracle on small cohorts) to determine realistic targets. Consider voluntary short synchronization only where no protected player waits. Report completed opportunity as well as start spread. Do not chase 70% balance at cost of fairness. Do not lower the target post hoc just to claim pass.

## Rating accuracy (same adaptive match logs, chronological prediction)
All models predict each week's matches using only prior weeks. Then fit/update on that week. Log loss lower is better, Spearman rank correlation higher is better. Rank correlation compares current estimated skills to hidden true skills among players with >=3 completed matches. Data generation favors additive skill assumptions; results not evidence of real padel performance. Baselines use fixed unoptimized learning rates, no separate parameter tuning set; comparison preliminary. Dynamic fits converged in all 2,496 fits reported across both adaptive policies and their evaluation models (includes duplicate research fits).

| Model | Typical log loss | Typical rank corr. | Mixed log loss | Mixed rank corr. |
|---|---:|---:|---:|---:|
| Win-only Elo | .608 | .941 | .603 | .939 |
| Score-aware Elo | .598 | .949 | .594 | .964 |
| Static score network | .597 | .938 | .586 | .938 |
| Dynamic score network | .585 | .950 | .579 | .962 |

| Horizon | Typical dynamic rho | Mixed dynamic rho |
|---|---:|---:|
| 4 weeks | .898 | .874 |
| 12 weeks | .944 | .946 |
| 52 weeks | .950 | .962 |

Dynamic network had lowest cumulative loss on the basic adaptive logs over 52 weeks; marginal rank gain vs score Elo in typical, slightly lower rank correlation in mixed. No evidence of unequivocal superiority; in early weeks static was comparable. Joint variant uses different games, so its log loss is not a controlled model comparison against the basic adaptive logs. Keep static and score Elo as shadow challengers; tune on training seeds then test independent unseen seeds, real data and alternate generators (partnership chemistry, side, inconsistent player, deliberate drift and sparse/dense components). Validate uncertainty coverage and predicted probability calibration. No official accuracy claims until real pilot.

## Focused prototype checks (executed: 9/9 pass)
Equal baseline; stronger margin 6–0 versus 6–4 (winner ratings 1.1906 vs 1.0478 in isolated one-match case); rotating three partner combinations identifies Player A (1.3691); indirect movement when A absent, 1.3691 → 1.4455 after historical opponent's new wins; inactivity with no new evidence keeps mean; deterministic replay; corrected score changes estimate; unconnected unplayed players remain 1.00; set probability symmetry. These are tests of the research model, not all production invariants. Details checks.json. The indirect change is substantial in sparse data; validate magnitude, confidence and temporal sensitivity before public use.

## Remaining tests and gates (not yet passed)
| Gate | Initial target / required evidence | Status |
|---|---|---|
| Fair rotation | near 1 start spread, avoid repeated feasible skips, measure completed wins opportunity, no skill-based priority | directional pass; mixed skip and spread require refinement |
| Utilization | >=90% usable capacity; also disclose booked utilization | typical booked meets, mixed booked misses; usable metric not implemented |
| Match balance | >=70% predicted 35–65% target subject to feasible oracle; validate actual score and feedback | NOT met by hidden skill diagnostic; predicted rate not yet measured |
| Split | >=95% eligible immediate winning partner split | research pass; production constraint tests pending |
| Rating accuracy | out-of-sample improvement vs tuned simple baseline, uncertainty coverage and reliability | promising MAP only; full posterior not validated |
| Integrity | zero double reservations, invalid scores, unauthorized writes, duplicate count, cutoff violation | simulator partial checks only; database/E2E pending |
| Runtime/reliability | benchmark optimizer and job latency at 8/24/100+ attendees, stable fallback; reproduce with versioned inputs | pending |
| Real operation | <30s organizer interaction/turnover, no silent data loss, real session feedback | pending |

Required expanded scenarios: 8/2,12/3,13/3,18/3,20/3,24/4; many protected >slots; voluntary rest, no-show, decline, late and early, surprise closure mid-match, insufficient four, simultaneous release, scorekeeper concurrency, stale proposals, admin overrides, abandoned ranked sets, warm-up/coaching, duplicate player merge, score reversal after 3 weeks, input ordering, repeated partners/collinear designs, separate historical components with bridge, uncertainty during inactivity, strong/weak newcomers and rapid skill shifts; 4/12/52 weeks. Use exact optimization for small cohort reference and randomized property tests on hard invariants. Calculate fairness with both ranked starts and completions, feasible wait separately from end tail, model uncertainty and rank/score calibration. Add adversarial and independent scenario seeds. Compare equal-resource settings; no rating-based selection advantage. Store logs and test manifests. Release intelligence only after acceptance review; operation may pilot with assisted/manual/fair fallback and provisional/shadow rating, explicitly marked. No production deployment solely on this report.

## V2 update (29 November 2026)
New mathematical contract in 11 (random-effect likelihood, covariance-aware prediction, SCI and exact optimization) is NOT the model tested in the V1 simulation above. Do not carry over its numerical metrics as evidence of V2 superiority. New lightweight reference checks cover independent-game likelihood, score legality and arithmetic only; see reference-engine/ and tests/. Expanded simulations and real pilot are pending.
