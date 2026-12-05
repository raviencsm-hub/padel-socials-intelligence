# Performance Index (experimental candidate)

Status: **experimental, not a locked rule, shown nowhere**. Version `pi-candidate-0.1`. Source: strategic roadmap section 04.

## Definition

For a player over `n` completed sets that had a frozen pre-match prediction:

`PI = (1/n) × Σ (y − q)`

- `y` is 1 if the player's team won the set, 0 if it lost.
- `q` is the predicted probability that the player's team wins the set, frozen before the set.
- Also reported: wins, expected wins `Σ q`, actual minus expected, `n`, the number of sets left out for lack of a prediction, each set's residual, and a standard error `sqrt(Σ q(1−q)) / n` (the spread PI would have if the predictions were exactly right).

Rules:

- A set without a frozen prediction is left out and counted as missing. A probability is never invented.
- With no eligible set PI is unavailable (null), not zero.
- Only completed sets with a winner count. A corrected score uses the corrected result.
- PI is a team-result residual credited to each player on the team. It does not measure individual technique.
- PI never changes the rating, competition points, the champion or who plays next.

Code: `src/domain/v2/performance.ts` and the reference `reference-engine/v2/mmc_ref/performance.py`. Tests: `tests/domain/v2-performance.test.ts` (10, including five parity scenarios and both worked examples from the roadmap) and `reference-engine/v2/tests/test_performance.py` (4).

## Where predictions come from

In the app today there is no usable `q`: matchmaking is given no skill estimate, so the frozen prediction of every set is 50%. In the lab, `q` comes from the rating candidate fitted on earlier sessions only (shadow). Week 1 predictions are exactly 50% because everyone starts equal, so week-1 PI is simply win rate minus one half.

## Benchmark (lab, synthetic players)

Held-out set, V2 arm, 100 runs; development set in brackets. Source: `lab/runs/2026-12-05-heldout/REPORT.md`.

| Measure | Result |
|---|---|
| Mean PI across players | 0.003 (0.006): predictions are unbiased on average |
| Players flagged as beyond two standard errors, weeks 2 to 4 | 9.8% (9.4%); about 5% would be expected if the predictions were exact |
| Correlation of PI (weeks 2 to 4) with how far the week-1 rating sat below hidden skill | 0.60 (0.62) |
| Correlation of PI (weeks 2 to 4) with hidden skill itself | 0.38 (0.43) |

Reading: in the first four weeks PI mostly shows where the rating has not caught up yet. A high early PI means "under-rated so far" more than "playing above their level". That will stay true until the rating's calibration problem (failure F01) is fixed, so PI should not be displayed before then.

## Open points

- A score-aware version (using games, not only the result), with evidence quality and uncertainty: not started.
- Minimum sample size before PI is shown, and whether it is shown at all: owner decision (D40).
