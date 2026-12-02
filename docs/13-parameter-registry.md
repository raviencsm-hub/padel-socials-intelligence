# 13 | Parameter registry and calibration policy

Machine-readable defaults in `reference-engine/parameters.json`. This file records units, classification and ownership; update both under version control. LOCKED values are constitutional. DEFAULT policies can be changed by authorized owner/organizer only within constitution and frozen per session. EXP parameters are candidate values, not production-approved. Use validated configuration releases; no editing mid-session. Parameter ranges below are search bounds, not guarantees of optimality.

| Key | Value | Units / allowed range | Class |
|---|---:|---|---|
| initial_skill | 0 | latent, exactly 0 | LOCKED |
| initial_acr | 1 | displayed, exactly 1 | LOCKED |
| points_per_win | 1 | integer, exactly 1 | LOCKED |
| assignment_mode | assisted | no autopilot V1 | LOCKED |
| sigma0 | .50 | latent SD, .1–1.5 | EXP |
| tau | .05 | latent SD/sqrt(week), .005–.2 | EXP |
| sigma_match | .25 | latent SD, 0–1 | EXP |
| quadrature_order | 24 | nodes, 12–64 | EXP |
| gradient_tol | .00001 | infinity norm, 1e-7–1e-4 | EXP |
| legacy_lambda | .35 | legacy only, .1–1 | EXP |
| sci_alpha | .50 | fraction, 0–1 | EXP |
| sci_cap | .30 | latent absolute, .05–.8 | EXP |
| compatibility_scale | .50 | latent, .1–2 | EXP |
| challenge_scale | .40 | latent, .1–2 | EXP |
| partner_half_life_days | 28 | days, 7–90 | EXP |
| partner_scale | 2 | effective repeats, .5–5 | EXP |
| opponent_scale | 4 | effective repeats, 1–10 | EXP |
| info_ref | .25 | nats, .05–1 | EXP |
| quality_weights | .30/.25/.20/.10/.10/.05 | B/S/K/P/I/V, nonnegative sum=1 | EXP |
| calibration_share | .10–.15 | fraction feasible matches, 0–.25 | EXP |
| protected_bypasses | 2 | dispatches, 1–3 | EXP |
| match_bucket | .25 | starts, .1–.5 | EXP |
| time_bucket_min | 5 | minutes, 1–10 | EXP |
| wait_bucket_min | 5 | minutes, 1–10 | EXP |
| max_consecutive_preferred | 2 | sets, 1–3 | DEFAULT |
| opening_history_sessions | 4 | attended sessions, 1–8 | EXP |
| sync_window_min | 3 | optional minutes, 0–3 | DEFAULT |
| assignment_grace_min | 2 | minutes, 1–5 | DEFAULT |
| proposal_ttl_sec | 30 | seconds, 10–120 | DEFAULT |
| duration_quantile | .90 | quantile, .75–.95 | EXP |
| initial_cutoff_min | 38 | minutes, 25–55 | EXP |
| min_duration_samples | 30 | comparable sets, 10–100 | EXP |
| min_established_matches | 25 | sets | EXP |
| min_established_partners | 5 | distinct people | EXP |
| min_established_opponents | 8 | distinct people | EXP |
| established_sigma_max | .25 | latent SD, .1–.5 | EXP |
| form_window | 10 | completed ranked sets | DEFAULT |
| performance_min_matches | 12 | monthly sets | DEFAULT |
| performance_min_sessions | 3 | monthly sessions | DEFAULT |
| dispute_window_hours | 48 | hours, late verified correction allowed | DEFAULT |
| timezone | Asia/Manila | IANA timezone | DEFAULT |
| prediction_balance | .35–.65 | set probability, evaluation goal | EXP |
| solver_budget_ms | 1500 | milliseconds, bounded | EXP |

Calibrate on multiple train seeds, temporal validation and locked test seeds; compare with tuned simple baselines. Tune general parameters on pilot data only, never transfer individual pilot skill estimates to launch. Avoid optimizer target leakage; report failed runs and sensitivity. Require owner approval of a versioned config/model promotion, source commit and test evidence. Preserve old versions for reproducibility; switching models may produce distinct version-change movements and requires a publication note. Do not fit hyperparameters on future holdout. Config file hash recorded per session and rating run. Parameters not explicitly specified (e.g. solver max iterations, precision, limits, privacy retention) require ADR and validation before release.
