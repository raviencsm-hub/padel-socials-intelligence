# ProSmash Monday Morning Crew: corrected simulation stress test

## Decision

The scheduling concept works, with conditions. Confirmed court windows and a live queue can distribute opportunities well. A small, explicit fairness tolerance substantially improves progression and partner rotation without reducing capacity. The proposed system still needs a booking-boundary rule, a forecast that includes players as well as courts, and an honest definition of what the season title rewards.

I would pilot the **flexible fairness scheduler**, keep court holding optional, and show achievement and performance separately in the standings. I would not promise strict winner/loser progression, equal match counts and equal court minutes simultaneously.

These results **supersede the earlier simulation**. The earlier model counted results at assignment, looked ahead at set duration, and used an incorrect availability denominator. Those defects made its numerical conclusions too confident. This replacement counts results only at completion, samples duration after dispatch, and audits elapsed availability.

## What was actually run

- **21,000 four-week seasons**, 500 for each of 42 scenarios, seed **20261110**.
- Five physical courts maximum. The guaranteed planning floor is three courts when at least 12 players attend. An exploratory below-guarantee case explicitly assumes two courts for 10 players; it is not a ProSmash promise.
- Four Mondays, 240 minutes each. Extra courts can open late, close early, reopen after private bookings, or disappear unexpectedly.
- Constant-attendance capacity benchmarks use 12, 15, 20, 25 and 30 players at three, four and five courts. These benchmark players arrive on time, stay all session and take no voluntary rests. The live scenarios include late arrivals and rests.
- The mixed season has 15 / 20 / 25 / 18 attendees and 3 / 4 / 5 / 3 courts, selected from a persistent 30-player roster. Attendance propensity is independent of simulated ability.
- A full set is one indivisible result. Its duration is lognormal: median 42 minutes, log-scale standard deviation 0.32, mean about 44.2 minutes. No artificial maximum truncates the duration distribution. The model does not simulate individual rallies or games. These are explicit assumptions, not measured ProSmash set lengths.
- Baseline live availability: 20% arrive 10–55 minutes late; 10% leave 15–45 minutes early; 15% take a 10–30 minute voluntary rest after a match. The forecaster is given the stated arrival and departure plans. Unannounced arrival errors would require another uncertainty model.
- A ranked start needs four ready league players. A standby coach may play an unranked set with exactly three ready players. There is one shared coach, who cannot be double-booked. A separate stress case reserves an entire court for development.
- Baseline starts require at least 65 minutes before both the court boundary and every selected player's planned departure. Actual duration is unknown at that decision. If a set overruns a hard booking/departure boundary, it is interrupted and earns no ranked result. This is a tested fallback, not an assertion that the league has approved that rule.
- Results are sampled from rotating doubles teams' latent ability. Matchmaking never reads that latent ability. It uses completed results and partner/opponent history.

## 1. Extra courts meaningfully improve the experience

These are the live scenarios, with arrival, rest and departure variation. All values are simulation means. The season range is the 5th–95th percentile across seasons, not a confidence interval for the mean.

| Players | Courts | Completed ranked sets / 4 weeks | Average sets / full-season attendance | Wait p90, minutes | Season sets, p05–p95 |
| --- | --- | --- | --- | --- | --- |
| 20 | 3 | 53.8 | 10.8 | 64.1 | 50–58 |
| 20 | 4 | 68.3 | 13.7 | 47.3 | 63–73 |
| 20 | 5 | 66.5 | 13.3 | 43.7 | 62–72 |
| 25 | 3 | 53.9 | 8.6 | 82.5 | 50–58 |
| 25 | 4 | 71.7 | 11.5 | 58.8 | 67–76 |
| 25 | 5 | 86.5 | 13.8 | 47.1 | 81–92 |

“Average sets / full-season attendance” is the sum of each week's completed player appearances divided by its attendance. It is a capacity benchmark, not a guarantee to someone arriving late or resting. “Wait p90” averages each season's 90th percentile of eligible waiting spells, including the final wait before departure. It excludes play and voluntary rest. It includes time spent waiting near the no-start cutoff, so it is not only a between-set estimate.

For 25 players, moving from three to five courts raises the benchmark from **8.6 to 13.8 ranked sets per season** and reduces the p90 wait from **82.5 to 47.1 minutes**. Four courts are a substantial improvement even when the fifth is privately booked.

Extra courts have diminishing value when players, rather than courts, are the limit. With 12 continuously available players, three and five courts both produce **53.9 ranked sets per season**. Only three ranked doubles matches can run at once. At 15 players, the fourth court can host a coach set, but that set does not add ranked capacity.

There is also a real policy failure at 20 players: with automatic standby coaching, four courts complete **68.3 sets** while five complete **66.5**. More courts lower waiting but do not always increase ranked throughput under this rule. The matched coach-off tests complete **70.5 sets on four courts** and **74.2 on five**. This isolates the cost of automatically using a scarce ready group for a coach set. Keep standby coaching opt-in and forecast its effect on the next ranked assignment before starting it.

## 2. The best tested scheduler uses bounded flexibility

At 25 players and four courts, these policies share the same external player plans and random streams. Schedules can consume court-specific streams differently; paired inputs do not make match results identical.

| Policy | Ranked sets | Daily comparable-player gap | Opportunity-rate Gini | Same-result groups | Repeat partnerships | Wait p90 |
| --- | --- | --- | --- | --- | --- | --- |
| Strict opportunity order | 71.7 | 1.02 | 0.021 | 2.4% | 10.1% | 58.8 |
| Progression before fairness | 71.7 | 2.15 | 0.078 | 3.5% | 8.5% | 60.1 |
| Fairness with bounded flexibility | 71.7 | 1.45 | 0.025 | 49.2% | 1.3% | 58.8 |
| Flexibility + fixed 8-minute hold | 68.7 | 1.44 | 0.026 | 50.3% | 1.2% | 60.8 |

The strict rule picks the four most owed players in exact order. It protects opportunity counts but can keep sending similar groups back together. The flexible rule always includes the most owed player, then considers up to nine alternatives whose opportunity balance is within one estimated match credit. It prefers a same-result group, then partner diversity and waiting time. The tolerance is an input the organizer should see.

Credits accrue each eligible minute at `4 × usable ranked courts / (44.2 × eligible players)`. Priority uses completed matches minus accumulated credits; the lowest balance is most owed. Usable supply excludes coach-occupied courts and idle closing-buffer periods and is capped at the number of available doubles groups. Ranked playing time accrues eligibility; voluntary rest and coach play do not. This uses elapsed information only. One credit is an estimated opportunity allowance, not a guaranteed one-match final gap.

The flexible rule raises same-result groups from **2.4% to 49.2%** and reduces repeated partnerships from **10.1% to 1.3%**. Throughput stays about **71.7 sets**, and typical waits barely change. The daily comparable-player gap rises from **1.02 to 1.45**. That is a useful, measurable tradeoff.

The gap measures maximum minus minimum completed ranked sets among same-day players who attend the entire session without resting or coach play. It is averaged across qualifying sessions within a season, then across seasons. It is not a universal one-match guarantee. Gini is computed on completed ranked matches per eligible hour, where lower is more equal. It does not prove that quiet and crowded Mondays offer the same opportunities.

Giving progression first priority increases Gini to **0.078**, compared with **0.021** under strict opportunity order, while achieving only **3.5%** same-result groups. I would reject progression-first dispatch.

“Same-result group” means all four players enter a ranked match with the same prior result that Monday. Initial matches cannot qualify, so 100% is impossible. Teams split immediate former partners when feasible, then minimize season repeat partners and opponents. Recent result-based team balance is only the final tiebreak. Strict winner-versus-winner progression remains a preference, not a guarantee.

In the variable-court season, the flexible rule still completes **64.6 sets** (season p05–p95 **59–70**), with **49.8 minutes** p90 wait, **23.9%** same-result groups and **2.7%** repeat partnerships.

## 3. Holding a court is an optional tradeoff

At 25 players/four courts, a fixed eight-minute hold increases same-result groups only from **49.2% to 50.3%**, while reducing completed sets from **71.7 to 68.7**. That is poor value as a default.

With exactly 12 players and three courts, the issue is structural: when the first court finishes, often only its own four players are ready. Immediate dispatch gives **0%** same-result cross-court groups. The eight-minute hold lifts that to **26.2%**, but reduces completed sets from **53.9 to 49.2**. Its partner-repeat rate also improves. The organizer must choose whether mixing or uninterrupted play matters more in that situation.

This experiment holds for a fixed eight minutes, without knowledge of when another set will finish. A product version could release early once a suitable group exists. The forecast tested here does not include the holding policy; it must be extended if holding becomes routine.

## 4. Known court windows work; surprise loss is costly

| Stress case | Ranked sets / season | Interrupted starts | Wait p90, min | Weekly forecast absolute error, sets |
| --- | --- | --- | --- | --- |
| Known partial court windows | 68.1 | 0.8% | 72.7 | 1.1 |
| Two extra courts withdrawn mid-session | 67.7 | 10.7% | 72.7 | 4.7 |
| 65% late arrivals | 60.0 | 0.7% | 60.5 | 1.1 |
| 55% rest probability | 68.7 | 0.6% | 52.7 | 1.2 |
| Longer, more variable sets; old forecast | 50.9 | 7.2% | 75.3 | 5.2 |
| Long sets; calibrated forecast and 110-min buffer | 42.4 | 2.6% | 115.0 | 1.4 |
| One court reserved for coach development | 53.9 | 0.6% | 63.4 | 1.0 |

The known-window case makes courts 1–3 available 0–240, court 4 available 60–180, and court 5 available 0–120 plus 180–240. Although that totals 17 court-hours each Monday, short fragments cannot all fit a full set plus the start buffer. A single “number of courts” field or court-minutes divided by average set length misses this loss.

The surprise-loss case begins with five courts, then withdraws courts 4 and 5 at an unannounced time between minute 80 and 140 each Monday. The three core courts remain. Interruptions rise to **10.7%** and the forecast misses by about **4.7 sets per Monday**. No scheduler can undo that lost capacity or guarantee completion of an interrupted set.

The app needs confirmed availability windows, an organizer control to stop new starts, immediate queue recalculation, and a visible explanation of lost opportunity. ProSmash and the organizer need an advance-warning or finish/relocation agreement for ongoing sets. A provisional fifth court must never appear as guaranteed capacity.

Reserving one of four courts for coach development reduces ranked capacity from **71.7 to 53.9 sets per season**, roughly one quarter. Standby coach matches with exactly three ready players are a different policy and should be labeled separately.

## 5. Full sets need a closing policy

For the ordinary 25-player/four-court live scenario:

| Required time remaining to start | Ranked sets / season | Interrupted starts | Wait p90, min |
| --- | --- | --- | --- |
| 45 minutes | 76.7 | 3.3% | 47.1 |
| 65 minutes | 71.7 | 0.6% | 58.8 |
| 75 minutes | 68.5 | 0.3% | 68.1 |

A longer buffer lowers interruption risk but sacrifices ranked sets and increases closing waits. An unbounded full-set duration distribution means **no finite start buffer guarantees that a set ends before a hard private booking**.

The long-set stress changes duration to median 54.6 minutes with log-scale standard deviation 0.55, mean about 63.5 minutes. Keeping the old forecast and 65-minute buffer produces **7.2% interruptions** and severe forecast error. Calibrating duration and using a 110-minute buffer reduces interruptions to **2.6%**, but throughput falls to **42.4 sets**. Merely adding a very large buffer is not a satisfying operational fix.

Before a real pilot, publish what happens to a set that cannot finish: permission to finish, relocation to a free court, or an agreed incomplete-set/closing format. The simulation used no-result interruption so this conflict stays visible. It did not silently award a win on partial play.

## 6. Forecast players and courts together

A naive court-only estimate overpredicts 12-player/five-court capacity by about **9.0 sets per Monday**. The attendance-aware forecast reduces absolute error to **1.0**.

The improved forecaster samples 16 independent future trajectories using stated arrival/departure windows, resting probabilities, one coach, court windows, duration assumptions and the start buffer. Actual future outcomes and durations never enter its prediction. At 25 players/four courts its mean absolute error is **1.2 sets per Monday**. The empirical 5th–95th percentile forecast interval covers actual results about **86.1%** of the time, below its nominal 90%; it needs more forecast draws and calibration before displaying confidence-like promises.

Court loss and wrong duration assumptions sharply reduce coverage. Show a range, label provisional capacity, and update forecasts from observed set lengths. Predictions also need an uncertainty model for RSVP plans that differ from actual arrival/departure.

## 7. Rankings still require a deliberate choice

On the variable-court season using the preferred flexible scheduler:

| Model | Skill correlation | Attendance correlation | Extra loss worsens own rank | Extra win improves own rank |
| --- | --- | --- | --- | --- |
| Total wins, then raw rate | 0.476 | 0.522 | 51.8% | 92.5% |
| Total wins, shared ties | 0.434 | 0.614 | 0.0% | 96.6% |
| Adjusted rate; k = 25% of opportunity benchmark | 0.584 | 0.004 | 86.6% | 86.4% |
| Adjusted rate; fixed k = 4 | 0.586 | 0.004 | 88.6% | 88.8% |
| Weekly capacity-normalized wins | 0.423 | 0.620 | 0.0% | 92.5% |
| Wins in first 3 sets per Monday | 0.423 | 0.606 | 0.0% | 18.5% |
| Smoothed weekly rate; missed week = 0 | 0.372 | 0.729 | 72.8% | 72.6% |
| 85% adjusted rate + 15% attendance | 0.561 | 0.255 | 83.8% | 85.1% |

Correlations are Spearman correlations against simulated latent ability and prescribed Mondays attended. They describe this model and cannot establish retention or real-world motivation. The extra-set diagnostic changes one player's record while holding other players' records and the ranking parameter fixed. It isolates the formula's own-record effect; it is not a literal extra doubles match in which opponents also gain results.

Adjusted rate is `(wins + 0.5k)/(matches + k)`, with the common `k` set to 25% of the sum of weekly completed appearances per attendee. The fixed-k alternative uses 4. Raw rate is also in the data. Weekly capacity-normalized wins divides each week's wins by its pre-session predicted appearances per attendee, then adds the weeks. Weekly smoothed rate averages `(W+0.5)/(M+1)` over four Mondays, with missed weeks zero. First-three counts wins only from the first three completed ranked sets each Monday. The hybrid uses 85% adjusted rate plus 15% of Mondays attended.

Adjusted rates better track latent skill, but every additional loss lowers the score. Total wins with raw-rate tiebreaking is also **not fully immune to stopping**: the extra-loss diagnostic worsens tied ranking in **51.8%** of player records here. Wins stay unchanged, but the rate drops. Shared ties on total wins remove that own-record penalty, while leaving rivals free to overtake a player who stops.

First-three scoring makes many additional wins irrelevant. Weekly rate and the hybrid retain rate-based downside. Capacity-normalized wins moderates court abundance, but adds forecast dependence and does not solve partner/opponent difficulty.

My recommendation is to keep **total wins as an achievement championship**, display raw and adjusted performance separately, and use shared ties if “a loss never hurts my own points/ranking” is the stronger priority. If a strict order is desired, a raw-rate tiebreak is understandable, but its stopping incentive must be acknowledged.

There is a remaining fairness limit: players attending different court-supply Mondays cannot always receive equal opportunities. In a separate 30,000-trial equal-strength experiment for each row, the player with more matches outranks the other this often (ties get half weight):

| Match opportunities | Wins + raw-rate tiebreak | Adjusted rate, k=3 |
| --- | --- | --- |
| 8 vs 8 | 50.6% | 50.6% |
| 8 vs 9 | 50.0% | 50.0% |
| 8 vs 12 | 74.7% | 50.4% |
| 8 vs 14 | 85.7% | 49.9% |

An 8-versus-14 opportunity difference gives the more-played player an **85.7%** chance to finish higher on wins plus rate despite equal strength. Adjusted rate removes much of that quantity advantage but weakens attendance incentives. Court scaling and fair scheduling reduce this conflict; they do not eliminate it.

## 8. What to build or resolve before the pilot

1. **Court setup:** confirmed and provisional windows for each of courts 1–5, private-booking boundaries, and actual open/closed state. Three courts are the conditional floor at 12+ attendees. Validate court count and overlapping windows.
2. **Player state:** checked in, ready, playing, resting and left; planned versus actual availability; separate ranked, coach and waiting minutes.
3. **Dispatch:** mandatory most-owed player, a visible bounded fairness tolerance for the other three, partner/opponent history, and observed-result balancing. Allow an explained organizer override. Do not promise a one-match season gap universally.
4. **Court boundaries:** agree the full-set completion/relocation/incomplete-set rule with ProSmash. A buffer is a risk control, not a guarantee.
5. **Forecasting:** simulate simultaneous player/court availability, show ranges and cutoff losses, learn actual set durations, and include any holding/development policy.
6. **Rankings:** make achievement versus performance explicit. Choose the tie rule and freeze all scoring rules before play. Show opportunity counts alongside standings.
7. **Production integrity:** persist completed results once; prevent simultaneous player/court reservations; reconcile edits and cancellations; log overrides. The simulation checks logical scheduling, not a deployed app's database transactions, offline recovery, or UI.
8. **Pilot review:** inspect comparable-player gaps, long waits, repeat partners, unfinished sets and forecast misses each Monday. These runs do not prove increased return attendance or enjoyment; measure those in the pilot.

## Verification and reproducibility

All 21,000 simulated seasons passed assertions for player/court/coach overlap, no assignment during voluntary rest, start-buffer/departure checks, hard boundary compliance, and standings reconciliation: total wins equal twice completed ranked sets; appearances equal four times completed ranked sets. One independent event-log replay reconciled all 25 sample players' results, partners and minutes and all four weekly totals. Each player's play + ready waiting + voluntary rest equals attended time.

The sample booking-window season has 334 events and 67 completed ranked sets. The independent validator is included. Missing comparable cohorts remain null, with valid sample counts; the strict season-long no-rest/no-coach cohort is often small, so daily comparable gaps are more informative in live scenarios.

Run with Node.js 18+ (no third-party dependencies):

```sh
node simulate.mjs --seed 20261110 --runs 500 --out results
node validate_eventlog.mjs results
```

The generator writes scenario definitions, summary means/season percentiles/Monte Carlo standard errors, ranking comparisons, all season metrics, a sample event log, sample individual standings and weekly counts. Most uncertainty here comes from uncalibrated model assumptions, not Monte Carlo sampling noise. The v2 bundle and its report replace the earlier outputs for decision-making.

## Appendix: all 42 scenarios

The constant Nxx_Cx benchmarks are ideal attendance, not live forecasts. LIVE cases contain arrival/rest/departure variation. A strict season-full cohort must contain at least two four-Monday players with no rest/coach time and at least 960 eligible minutes. The final column counts seasons with a valid such cohort; low counts are not evidence of perfect fairness.

| Scenario | Ranked sets | Capacity benchmark / season | Wait p90 | Daily gap | Same-result groups | Valid strict season cohorts / 500 |
| --- | --- | --- | --- | --- | --- | --- |
| N12_C3 | 53.9 | 18.0 | 40.3 | 1.10 | 0.0% | 500 |
| N12_C4 | 53.9 | 18.0 | 40.3 | 1.10 | 0.0% | 500 |
| N12_C5 | 53.9 | 18.0 | 40.3 | 1.10 | 0.0% | 500 |
| N15_C3 | 53.9 | 14.4 | 50.7 | 1.34 | 0.6% | 500 |
| N15_C4 | 53.9 | 14.4 | 40.1 | 1.10 | 0.0% | 500 |
| N15_C5 | 53.9 | 14.4 | 40.1 | 1.10 | 0.0% | 500 |
| N20_C3 | 53.9 | 10.8 | 69.2 | 0.99 | 0.0% | 500 |
| N20_C4 | 71.9 | 14.4 | 50.0 | 1.15 | 0.0% | 500 |
| N20_C5 | 90.0 | 18.0 | 40.1 | 1.51 | 0.0% | 500 |
| N25_C3 | 53.9 | 8.6 | 85.7 | 1.21 | 0.3% | 500 |
| N25_C4 | 71.9 | 11.5 | 62.4 | 1.36 | 0.5% | 500 |
| N25_C5 | 90.0 | 14.4 | 50.2 | 1.44 | 0.5% | 500 |
| N30_C3 | 53.9 | 7.2 | 102.4 | 1.04 | 6.1% | 500 |
| N30_C4 | 71.9 | 9.6 | 76.9 | 1.08 | 4.0% | 500 |
| N30_C5 | 90.0 | 12.0 | 59.8 | 1.41 | 3.1% | 500 |
| LIVE_N20_C3 | 53.8 | 10.8 | 64.1 | 0.89 | 2.3% | 108 |
| LIVE_N20_C4 | 68.3 | 13.7 | 47.3 | 1.04 | 2.3% | 16 |
| LIVE_N20_C5 | 66.5 | 13.3 | 43.7 | 0.99 | 0.9% | 2 |
| LIVE_N25_C3 | 53.9 | 8.6 | 82.5 | 0.98 | 1.7% | 242 |
| LIVE_N25_C4 | 71.7 | 11.5 | 58.8 | 1.02 | 2.4% | 129 |
| LIVE_N25_C5 | 86.5 | 13.8 | 47.1 | 1.16 | 2.2% | 34 |
| MIXED_COURTS | 64.6 | 13.2 | 50.3 | 1.08 | 2.5% | 2 |
| BOOKING_WINDOWS | 68.1 | 10.9 | 72.7 | 0.92 | 2.3% | 141 |
| SURPRISE_LOSS | 67.7 | 10.8 | 72.7 | 0.99 | 2.3% | 103 |
| LATE_CLUSTER | 60.0 | 9.6 | 60.5 | 0.60 | 2.0% | 0 |
| HIGH_REST | 68.7 | 11.0 | 52.7 | 0.49 | 4.0% | 0 |
| LONG_SETS | 50.9 | 8.2 | 75.3 | 1.53 | 1.7% | 256 |
| LONG_SETS_CALIBRATED | 42.4 | 6.8 | 115.0 | 1.22 | 1.1% | 306 |
| DEVELOPMENT_COURT | 53.9 | 8.6 | 63.4 | 0.67 | 2.4% | 0 |
| BUFFER45 | 76.7 | 12.3 | 47.1 | 1.20 | 2.6% | 88 |
| BUFFER75 | 68.5 | 11.0 | 68.1 | 0.97 | 2.5% | 139 |
| PROGRESSION_FIRST | 71.7 | 11.5 | 60.1 | 2.15 | 3.5% | 127 |
| ELAPSED_TIME_FAIRNESS | 71.7 | 11.5 | 59.0 | 1.03 | 2.5% | 133 |
| FLEXIBLE_FAIRNESS | 71.7 | 11.5 | 58.8 | 1.45 | 49.2% | 123 |
| FLEXIBLE_HOLD8 | 68.7 | 11.0 | 60.8 | 1.44 | 50.3% | 141 |
| FLEX_N12_C3 | 53.9 | 18.0 | 40.3 | 1.10 | 0.0% | 500 |
| FLEX_HOLD8_N12_C3 | 49.2 | 16.4 | 39.3 | 0.99 | 26.2% | 500 |
| COACH_OFF | 53.9 | 14.4 | 50.7 | 1.34 | 0.6% | 500 |
| BELOW_GUARANTEE | 36.1 | 14.4 | 51.7 | 1.02 | 2.0% | 500 |
| MIXED_FLEX | 64.6 | 13.2 | 49.8 | 1.23 | 23.9% | 1 |
| LIVE_N20_C5_NO_COACH | 74.2 | 14.8 | 45.4 | 1.28 | 1.7% | 24 |
| LIVE_N20_C4_NO_COACH | 70.5 | 14.1 | 47.6 | 1.16 | 2.4% | 43 |

