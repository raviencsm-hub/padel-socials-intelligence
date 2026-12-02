# Benchmark 2026-12-02: ACR candidate vs comparators (synthetic)

Command: `python -m mmc_ref.benchmark --weeks 52 --out runs/benchmark-2026-12-02` (numpy 2.3.5, 4 processes, 46 min wall). Raw output: `summary.json`.

Setup: 22-player roster, 16–20 attend each week, 3 courts, 21 sets per session (1,092 sets per 52-week season, about 4.7 sets per player per session, which is more than a real three-court session delivers). Hidden skills drift weekly; two players trend. Two generators, neither equal to the fitted model: "additive" (match shock SD 0.45 vs the model's 0.25) and "chemistry" (adds partner-pair effects). Every model predicts a week's sets from earlier weeks only. Elo step sizes were tuned on seeds 101–102; all numbers below are means over held-out seeds 201–204. ACR parameters are the untuned registry defaults.

## Log loss on the set winner (lower is better)

| Model | Additive 4 wk | 12 wk | 52 wk | Chemistry 4 wk | 12 wk | 52 wk |
|---|---:|---:|---:|---:|---:|---:|
| Dynamic ACR candidate | 0.606 | 0.567 | **0.491** | 0.585 | **0.515** | **0.482** |
| Static score network | 0.606 | 0.569 | 0.508 | 0.586 | 0.517 | 0.490 |
| Legacy tempered (V1) | 0.609 | 0.574 | 0.498 | **0.583** | 0.520 | 0.488 |
| Score-aware Elo (tuned) | 0.620 | 0.570 | 0.496 | 0.605 | 0.537 | 0.490 |
| Winner-only Elo (tuned) | 0.632 | 0.580 | 0.510 | 0.602 | 0.542 | 0.498 |

By seed at 52 weeks, ACR vs score Elo: additive 0.496/0.501, 0.426/0.428, 0.461/0.475, 0.579/0.579; chemistry 0.482/0.492, 0.438/0.450, 0.482/0.488, 0.525/0.532. At 12 weeks on the additive generator the ACR was better on two seeds and worse on two.

## Rank correlation with hidden skill (players with ≥3 sets)

| Model | Additive 4 / 12 / 52 wk | Chemistry 4 / 12 / 52 wk |
|---|---|---|
| Dynamic ACR candidate | 0.80 / 0.89 / 0.956 | 0.82 / 0.87 / 0.953 |
| Score-aware Elo | 0.81 / 0.90 / 0.957 | 0.76 / 0.88 / 0.955 |
| Static score network | 0.80 / 0.89 / 0.901 | 0.81 / 0.86 / 0.903 |
| Winner-only Elo | 0.79 / 0.82 / 0.934 | 0.75 / 0.86 / 0.926 |

## Uncertainty (ACR candidate)

| | 4 wk | 12 wk | 52 wk |
|---|---:|---:|---:|
| 95% interval coverage of hidden skill, additive | 0.96 | 0.97 | 0.99 |
| Same, chemistry | 0.99 | 0.96 | 0.99 |
| Median sigma (latent) | 0.22 | 0.18 | 0.19 |
| Players classed established (of about 22) | 0 | 21.5 | 22 |

The static network's coverage falls to 0.72–0.75 at 52 weeks: it becomes confidently wrong as skills drift.

## Calibration of predicted set-win probability (ACR, 52 weeks, additive, per seed)

| Predicted confidence | Observed (four seeds) |
|---|---|
| about 0.55 | 0.56, 0.52, 0.48, 0.53 |
| about 0.65 | 0.69, 0.63, 0.61, 0.66 |
| about 0.75 | 0.67, 0.77, 0.68, 0.68 |
| about 0.85 | 0.81, 0.82, 0.81, 0.80 |
| about 0.96 | 0.93, 0.96, 0.95, 0.89 |

## Solver

Every fit converged with a valid covariance and no damping (up to 961 states). **Timing correction (see `runs/validate-2026-12-02/RESULTS.md`):** the per-fit time first reported here was wrong; it was measured under processor oversubscription. A 52-week fit of 22 players takes about 0.5 s on one thread.

## Reading

- The ACR candidate had the lowest mean log loss at 52 weeks on both generators, by about 1% over a tuned score-aware Elo. It was ahead on 7 of 8 seed-generator pairs and level on one. At 4 and 12 weeks the networks beat Elo on average but not on every seed.
- It does **not** rank players better than a tuned score-aware Elo: rank correlation is the same.
- Its distinctive gains are over the static network once skills drift (log loss and coverage), and the valid uncertainty that Elo does not provide.
- Intervals are conservative at 52 weeks (0.99 against a nominal 0.95).
- Predictions are overconfident above about 0.75 (for example 0.85 predicted, 0.81 observed). The model's match shock (0.25) is smaller than the generator's (0.45); the parameters were not tuned.
- Four test seeds is a small sample. This is synthetic data and says nothing about real play.

## Gate status (docs/08, docs/20)

"Out-of-sample improvement vs tuned simple baseline, uncertainty coverage and reliability": **not passed.** Improvement is small and only consistent at 52 weeks; calibration misses at high confidence; coverage is conservative. The candidate stays shadow-only.

## Next

1. Tune sigma_match, tau and sigma0 on training seeds, then re-test on locked seeds, with more seeds.
2. Reproduce the legacy V1 simulation in a separate run folder and run the candidate on its logs.
3. Use realistic volume (about 3 sets per player per session) and sparse or collinear schedules.
4. Replace dense linear algebra with a sparse solver for communities above about 64 players (see the scaling run).
