# ACR validation, 2026-12-02 (synthetic data)

Command: `python -m mmc_ref.validate --weeks 52 --out runs/validate-2026-12-02` (numpy 2.3.5, one thread per process). Per-seed numbers: `per_seed.json`. Tuning record: `tuning.json`. Aggregates: `summary.json`.

**What this is not.** Hidden skills exist only in simulation. Nothing here is evidence of accuracy on real play, and no production claim follows from it (docs/08, docs/17).

## Protocol

- Five scenarios, none equal to the fitted model: `dense` (4.7 sets per player per session), `realistic` (about 2.8), `chemistry` (partner-pair effects), `sticky_partners` (the same partner 80% of the time), `two_groups` (two disconnected halves for 8 weeks, then mixed). Match shock in the generator is 0.45; the model assumes 0.25.
- Each model predicts a week's sets from earlier weeks only.
- **Tuning used training seeds 101–104 only** (20 weeks, `realistic`): Elo step sizes, and a 27-point grid of the candidate's own sigma_match, tau and sigma0. Selected: sigma_match 0.25, tau 0.08, sigma0 0.35.
- **Test seeds 201–208 were evaluated once**, with both the registry defaults and the train-tuned configuration fixed beforehand. No parameter was chosen from test results. These eight seeds have now been looked at; any confirmatory run must use new seeds.
- Values are mean ± standard deviation across the eight test seeds.


## Scenario: dense (1092 sets per 52-week season)


**4 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.563 ± 0.109 | 0.193 ± 0.042 | 0.107 ± 0.049 | 0.868 ± 0.058 | 0.193 ± 0.039 | 0.98 ± 0.04 | 0.217 ± 0.004 |
| ACR (train-tuned) | 0.564 ± 0.085 | 0.193 ± 0.035 | 0.102 ± 0.023 | 0.870 ± 0.048 | 0.191 ± 0.039 | 0.96 ± 0.04 | 0.203 ± 0.003 |
| Static network | 0.563 ± 0.109 | 0.193 ± 0.042 | 0.104 ± 0.050 | 0.870 ± 0.057 | 0.192 ± 0.038 | 0.97 ± 0.05 | 0.210 ± 0.004 |
| Legacy V1 | 0.565 ± 0.102 | 0.194 ± 0.040 | 0.110 ± 0.036 | 0.869 ± 0.046 | 0.195 ± 0.040 | 1.00 ± 0.00 | 0.280 ± 0.004 |
| Score Elo (tuned) | 0.578 ± 0.074 | 0.198 ± 0.032 | 0.087 ± 0.030 | 0.812 ± 0.052 | – | – | – |
| Winner Elo (tuned) | 0.590 ± 0.077 | 0.203 ± 0.033 | 0.091 ± 0.030 | 0.730 ± 0.050 | – | – | – |

**12 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.547 ± 0.060 | 0.185 ± 0.023 | 0.049 ± 0.020 | 0.916 ± 0.026 | 0.154 ± 0.031 | 0.97 ± 0.03 | 0.180 ± 0.002 |
| ACR (train-tuned) | 0.547 ± 0.054 | 0.185 ± 0.021 | 0.049 ± 0.019 | 0.914 ± 0.026 | 0.157 ± 0.037 | 0.98 ± 0.03 | 0.193 ± 0.003 |
| Static network | 0.547 ± 0.059 | 0.185 ± 0.023 | 0.050 ± 0.024 | 0.908 ± 0.020 | 0.158 ± 0.025 | 0.94 ± 0.04 | 0.152 ± 0.001 |
| Legacy V1 | 0.550 ± 0.058 | 0.186 ± 0.022 | 0.050 ± 0.025 | 0.910 ± 0.023 | 0.160 ± 0.030 | 0.99 ± 0.02 | 0.220 ± 0.003 |
| Score Elo (tuned) | 0.566 ± 0.053 | 0.191 ± 0.021 | 0.051 ± 0.011 | 0.896 ± 0.032 | – | – | – |
| Winner Elo (tuned) | 0.587 ± 0.046 | 0.200 ± 0.017 | 0.060 ± 0.012 | 0.825 ± 0.039 | – | – | – |

**52 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.480 ± 0.039 | 0.159 ± 0.015 | 0.026 ± 0.005 | 0.958 ± 0.025 | 0.141 ± 0.021 | 0.98 ± 0.02 | 0.190 ± 0.001 |
| ACR (train-tuned) | 0.483 ± 0.038 | 0.160 ± 0.015 | 0.025 ± 0.011 | 0.948 ± 0.026 | 0.147 ± 0.020 | 0.99 ± 0.02 | 0.224 ± 0.002 |
| Static network | 0.496 ± 0.042 | 0.164 ± 0.016 | 0.031 ± 0.010 | 0.896 ± 0.046 | 0.240 ± 0.039 | 0.73 ± 0.08 | 0.119 ± 0.000 |
| Legacy V1 | 0.486 ± 0.039 | 0.160 ± 0.015 | 0.033 ± 0.010 | 0.955 ± 0.023 | 0.161 ± 0.029 | 0.97 ± 0.03 | 0.217 ± 0.002 |
| Score Elo (tuned) | 0.505 ± 0.042 | 0.165 ± 0.016 | 0.048 ± 0.015 | 0.936 ± 0.041 | – | – | – |
| Winner Elo (tuned) | 0.518 ± 0.040 | 0.172 ± 0.015 | 0.050 ± 0.014 | 0.926 ± 0.040 | – | – | – |

Classes under registry defaults (mean players): 4 wk: 0.2 provisional, 19.8 developing, 0.0 established (median 18 sets); 12 wk: 0.0 provisional, 0.1 developing, 21.9 established (median 47 sets); 52 wk: 0.0 provisional, 0.0 developing, 22.0 established (median 199 sets). All fits converged with a valid covariance.

| Rating movement (public scale) | Active, mean per week | Active, 95th pct | Active, max | Absent, mean | Absent, max | First session: median | 95th pct | max | Direction right |
|---|---|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.059 | 0.179 | 0.62 | 0.010 | 0.13 | 0.22 | 0.53 | 0.73 | 74% |
| ACR (train-tuned) | 0.081 | 0.229 | 0.60 | 0.013 | 0.09 | 0.16 | 0.37 | 0.47 | 74% |
| Static network | 0.029 | 0.109 | 0.61 | 0.006 | 0.13 | 0.22 | 0.53 | 0.73 | 74% |
| Legacy V1 | 0.039 | 0.119 | 0.39 | 0.006 | 0.06 | 0.14 | 0.32 | 0.40 | 72% |
| Score Elo (tuned) | 0.089 | 0.254 | 0.55 | 0.000 | 0.00 | 0.09 | 0.21 | 0.25 | 68% |
| Winner Elo (tuned) | 0.219 | 0.694 | 2.25 | 0.000 | 0.00 | 0.19 | 0.42 | 0.63 | 70% |

## Scenario: realistic (624 sets per 52-week season)


**4 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.600 ± 0.094 | 0.206 ± 0.034 | 0.135 ± 0.065 | 0.850 ± 0.077 | 0.245 ± 0.047 | 0.98 ± 0.03 | 0.274 ± 0.005 |
| ACR (train-tuned) | 0.592 ± 0.079 | 0.204 ± 0.031 | 0.121 ± 0.031 | 0.852 ± 0.071 | 0.259 ± 0.059 | 0.93 ± 0.05 | 0.245 ± 0.003 |
| Static network | 0.600 ± 0.095 | 0.207 ± 0.034 | 0.136 ± 0.065 | 0.849 ± 0.081 | 0.246 ± 0.047 | 0.98 ± 0.03 | 0.267 ± 0.005 |
| Legacy V1 | 0.602 ± 0.099 | 0.207 ± 0.034 | 0.132 ± 0.030 | 0.849 ± 0.074 | 0.276 ± 0.064 | 0.98 ± 0.03 | 0.340 ± 0.004 |
| Score Elo (tuned) | 0.597 ± 0.070 | 0.206 ± 0.028 | 0.131 ± 0.036 | 0.814 ± 0.062 | – | – | – |
| Winner Elo (tuned) | 0.605 ± 0.047 | 0.209 ± 0.018 | 0.138 ± 0.048 | 0.802 ± 0.094 | – | – | – |

**12 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.514 ± 0.037 | 0.173 ± 0.016 | 0.065 ± 0.025 | 0.903 ± 0.051 | 0.177 ± 0.031 | 0.98 ± 0.03 | 0.210 ± 0.004 |
| ACR (train-tuned) | 0.513 ± 0.033 | 0.172 ± 0.014 | 0.074 ± 0.020 | 0.903 ± 0.047 | 0.183 ± 0.034 | 0.98 ± 0.03 | 0.225 ± 0.003 |
| Static network | 0.514 ± 0.037 | 0.173 ± 0.016 | 0.060 ± 0.022 | 0.904 ± 0.048 | 0.179 ± 0.030 | 0.97 ± 0.04 | 0.182 ± 0.002 |
| Legacy V1 | 0.515 ± 0.039 | 0.173 ± 0.016 | 0.074 ± 0.020 | 0.907 ± 0.046 | 0.197 ± 0.034 | 0.99 ± 0.02 | 0.265 ± 0.003 |
| Score Elo (tuned) | 0.522 ± 0.034 | 0.176 ± 0.014 | 0.061 ± 0.025 | 0.884 ± 0.061 | – | – | – |
| Winner Elo (tuned) | 0.546 ± 0.034 | 0.184 ± 0.014 | 0.059 ± 0.019 | 0.858 ± 0.081 | – | – | – |

**52 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.440 ± 0.040 | 0.144 ± 0.015 | 0.022 ± 0.010 | 0.950 ± 0.024 | 0.161 ± 0.030 | 0.99 ± 0.02 | 0.207 ± 0.003 |
| ACR (train-tuned) | 0.443 ± 0.040 | 0.145 ± 0.015 | 0.025 ± 0.006 | 0.942 ± 0.018 | 0.158 ± 0.026 | 0.99 ± 0.02 | 0.249 ± 0.004 |
| Static network | 0.449 ± 0.042 | 0.147 ± 0.015 | 0.028 ± 0.009 | 0.908 ± 0.046 | 0.255 ± 0.050 | 0.72 ± 0.10 | 0.128 ± 0.001 |
| Legacy V1 | 0.443 ± 0.042 | 0.145 ± 0.016 | 0.033 ± 0.009 | 0.944 ± 0.029 | 0.194 ± 0.035 | 0.97 ± 0.05 | 0.240 ± 0.003 |
| Score Elo (tuned) | 0.452 ± 0.043 | 0.147 ± 0.016 | 0.032 ± 0.011 | 0.941 ± 0.020 | – | – | – |
| Winner Elo (tuned) | 0.466 ± 0.045 | 0.153 ± 0.016 | 0.033 ± 0.011 | 0.920 ± 0.022 | – | – | – |

Classes under registry defaults (mean players): 4 wk: 8.8 provisional, 11.2 developing, 0.0 established (median 10 sets); 12 wk: 0.0 provisional, 8.4 developing, 13.6 established (median 26 sets); 52 wk: 0.0 provisional, 0.0 developing, 22.0 established (median 113 sets). All fits converged with a valid covariance.

| Rating movement (public scale) | Active, mean per week | Active, 95th pct | Active, max | Absent, mean | Absent, max | First session: median | 95th pct | max | Direction right |
|---|---|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.064 | 0.197 | 0.63 | 0.014 | 0.19 | 0.19 | 0.52 | 0.89 | 69% |
| ACR (train-tuned) | 0.083 | 0.244 | 0.68 | 0.017 | 0.13 | 0.14 | 0.36 | 0.53 | 70% |
| Static network | 0.036 | 0.137 | 0.63 | 0.010 | 0.19 | 0.19 | 0.52 | 0.89 | 69% |
| Legacy V1 | 0.042 | 0.126 | 0.33 | 0.007 | 0.08 | 0.12 | 0.31 | 0.43 | 69% |
| Score Elo (tuned) | 0.069 | 0.192 | 0.45 | 0.000 | 0.00 | 0.08 | 0.18 | 0.21 | 68% |
| Winner Elo (tuned) | 0.159 | 0.507 | 1.79 | 0.000 | 0.00 | 0.15 | 0.38 | 0.44 | 66% |

## Scenario: chemistry (624 sets per 52-week season)


**4 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.611 ± 0.095 | 0.209 ± 0.036 | 0.130 ± 0.058 | 0.746 ± 0.133 | 0.283 ± 0.068 | 0.90 ± 0.08 | 0.272 ± 0.008 |
| ACR (train-tuned) | 0.599 ± 0.077 | 0.206 ± 0.031 | 0.147 ± 0.057 | 0.775 ± 0.118 | 0.268 ± 0.065 | 0.90 ± 0.09 | 0.244 ± 0.006 |
| Static network | 0.611 ± 0.096 | 0.209 ± 0.036 | 0.137 ± 0.051 | 0.743 ± 0.134 | 0.283 ± 0.068 | 0.89 ± 0.08 | 0.266 ± 0.008 |
| Legacy V1 | 0.602 ± 0.094 | 0.206 ± 0.035 | 0.140 ± 0.085 | 0.763 ± 0.113 | 0.274 ± 0.065 | 0.97 ± 0.05 | 0.339 ± 0.008 |
| Score Elo (tuned) | 0.602 ± 0.065 | 0.208 ± 0.028 | 0.122 ± 0.051 | 0.749 ± 0.098 | – | – | – |
| Winner Elo (tuned) | 0.630 ± 0.086 | 0.220 ± 0.039 | 0.114 ± 0.052 | 0.689 ± 0.107 | – | – | – |

**12 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.594 ± 0.076 | 0.202 ± 0.030 | 0.090 ± 0.031 | 0.890 ± 0.047 | 0.192 ± 0.038 | 0.97 ± 0.04 | 0.208 ± 0.003 |
| ACR (train-tuned) | 0.583 ± 0.065 | 0.199 ± 0.027 | 0.067 ± 0.033 | 0.868 ± 0.053 | 0.203 ± 0.035 | 0.99 ± 0.02 | 0.223 ± 0.003 |
| Static network | 0.596 ± 0.078 | 0.203 ± 0.031 | 0.104 ± 0.031 | 0.894 ± 0.051 | 0.190 ± 0.039 | 0.93 ± 0.08 | 0.182 ± 0.003 |
| Legacy V1 | 0.595 ± 0.076 | 0.202 ± 0.030 | 0.095 ± 0.044 | 0.895 ± 0.049 | 0.206 ± 0.037 | 0.99 ± 0.02 | 0.262 ± 0.004 |
| Score Elo (tuned) | 0.592 ± 0.064 | 0.202 ± 0.026 | 0.065 ± 0.019 | 0.876 ± 0.046 | – | – | – |
| Winner Elo (tuned) | 0.604 ± 0.061 | 0.209 ± 0.026 | 0.070 ± 0.028 | 0.832 ± 0.051 | – | – | – |

**52 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.489 ± 0.036 | 0.163 ± 0.014 | 0.043 ± 0.010 | 0.944 ± 0.051 | 0.190 ± 0.029 | 0.96 ± 0.04 | 0.208 ± 0.002 |
| ACR (train-tuned) | 0.490 ± 0.035 | 0.164 ± 0.013 | 0.035 ± 0.012 | 0.932 ± 0.062 | 0.196 ± 0.029 | 0.99 ± 0.02 | 0.250 ± 0.004 |
| Static network | 0.493 ± 0.034 | 0.165 ± 0.013 | 0.043 ± 0.015 | 0.936 ± 0.027 | 0.257 ± 0.040 | 0.74 ± 0.09 | 0.129 ± 0.001 |
| Legacy V1 | 0.492 ± 0.036 | 0.164 ± 0.014 | 0.056 ± 0.014 | 0.952 ± 0.029 | 0.216 ± 0.034 | 0.95 ± 0.04 | 0.241 ± 0.003 |
| Score Elo (tuned) | 0.504 ± 0.040 | 0.167 ± 0.015 | 0.055 ± 0.013 | 0.930 ± 0.058 | – | – | – |
| Winner Elo (tuned) | 0.510 ± 0.039 | 0.171 ± 0.015 | 0.041 ± 0.013 | 0.897 ± 0.083 | – | – | – |

Classes under registry defaults (mean players): 4 wk: 8.6 provisional, 11.4 developing, 0.0 established (median 10 sets); 12 wk: 0.0 provisional, 8.1 developing, 13.9 established (median 26 sets); 52 wk: 0.0 provisional, 0.0 developing, 22.0 established (median 113 sets). All fits converged with a valid covariance.

| Rating movement (public scale) | Active, mean per week | Active, 95th pct | Active, max | Absent, mean | Absent, max | First session: median | 95th pct | max | Direction right |
|---|---|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.067 | 0.207 | 0.69 | 0.015 | 0.27 | 0.22 | 0.56 | 0.78 | 66% |
| ACR (train-tuned) | 0.087 | 0.254 | 0.70 | 0.018 | 0.14 | 0.15 | 0.36 | 0.45 | 66% |
| Static network | 0.039 | 0.154 | 0.68 | 0.012 | 0.27 | 0.22 | 0.56 | 0.78 | 66% |
| Legacy V1 | 0.044 | 0.134 | 0.36 | 0.008 | 0.10 | 0.13 | 0.31 | 0.37 | 67% |
| Score Elo (tuned) | 0.073 | 0.198 | 0.53 | 0.000 | 0.00 | 0.08 | 0.17 | 0.21 | 68% |
| Winner Elo (tuned) | 0.165 | 0.503 | 1.68 | 0.000 | 0.00 | 0.14 | 0.34 | 0.42 | 62% |

## Scenario: sticky_partners (624 sets per 52-week season)


**4 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.583 ± 0.072 | 0.201 ± 0.030 | 0.127 ± 0.033 | 0.795 ± 0.095 | 0.249 ± 0.057 | 0.96 ± 0.07 | 0.271 ± 0.004 |
| ACR (train-tuned) | 0.583 ± 0.054 | 0.201 ± 0.024 | 0.097 ± 0.040 | 0.792 ± 0.097 | 0.249 ± 0.048 | 0.94 ± 0.07 | 0.244 ± 0.003 |
| Static network | 0.583 ± 0.073 | 0.201 ± 0.030 | 0.133 ± 0.035 | 0.793 ± 0.097 | 0.249 ± 0.057 | 0.96 ± 0.07 | 0.264 ± 0.004 |
| Legacy V1 | 0.584 ± 0.069 | 0.202 ± 0.028 | 0.136 ± 0.024 | 0.793 ± 0.097 | 0.258 ± 0.044 | 0.99 ± 0.02 | 0.338 ± 0.004 |
| Score Elo (tuned) | 0.595 ± 0.042 | 0.205 ± 0.019 | 0.107 ± 0.051 | 0.763 ± 0.115 | – | – | – |
| Winner Elo (tuned) | 0.614 ± 0.054 | 0.214 ± 0.024 | 0.093 ± 0.048 | 0.717 ± 0.110 | – | – | – |

**12 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.559 ± 0.055 | 0.190 ± 0.020 | 0.075 ± 0.029 | 0.872 ± 0.057 | 0.174 ± 0.029 | 0.98 ± 0.02 | 0.207 ± 0.002 |
| ACR (train-tuned) | 0.556 ± 0.046 | 0.189 ± 0.017 | 0.066 ± 0.015 | 0.868 ± 0.045 | 0.179 ± 0.031 | 0.99 ± 0.02 | 0.223 ± 0.002 |
| Static network | 0.560 ± 0.056 | 0.190 ± 0.020 | 0.076 ± 0.023 | 0.879 ± 0.052 | 0.175 ± 0.026 | 0.95 ± 0.02 | 0.180 ± 0.002 |
| Legacy V1 | 0.562 ± 0.054 | 0.191 ± 0.019 | 0.071 ± 0.020 | 0.880 ± 0.048 | 0.185 ± 0.027 | 0.99 ± 0.02 | 0.261 ± 0.002 |
| Score Elo (tuned) | 0.568 ± 0.047 | 0.193 ± 0.017 | 0.057 ± 0.016 | 0.850 ± 0.038 | – | – | – |
| Winner Elo (tuned) | 0.577 ± 0.049 | 0.197 ± 0.021 | 0.071 ± 0.015 | 0.784 ± 0.059 | – | – | – |

**52 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.468 ± 0.033 | 0.155 ± 0.013 | 0.033 ± 0.008 | 0.934 ± 0.030 | 0.178 ± 0.022 | 0.97 ± 0.02 | 0.207 ± 0.002 |
| ACR (train-tuned) | 0.471 ± 0.032 | 0.156 ± 0.013 | 0.028 ± 0.011 | 0.924 ± 0.034 | 0.180 ± 0.024 | 0.99 ± 0.02 | 0.249 ± 0.003 |
| Static network | 0.481 ± 0.030 | 0.159 ± 0.012 | 0.033 ± 0.012 | 0.904 ± 0.040 | 0.259 ± 0.030 | 0.74 ± 0.06 | 0.128 ± 0.001 |
| Legacy V1 | 0.472 ± 0.033 | 0.156 ± 0.013 | 0.037 ± 0.012 | 0.928 ± 0.032 | 0.203 ± 0.027 | 0.96 ± 0.04 | 0.239 ± 0.001 |
| Score Elo (tuned) | 0.480 ± 0.035 | 0.158 ± 0.013 | 0.042 ± 0.007 | 0.926 ± 0.027 | – | – | – |
| Winner Elo (tuned) | 0.490 ± 0.031 | 0.163 ± 0.012 | 0.042 ± 0.008 | 0.883 ± 0.051 | – | – | – |

Classes under registry defaults (mean players): 4 wk: 9.0 provisional, 11.0 developing, 0.0 established (median 10 sets); 12 wk: 0.0 provisional, 6.8 developing, 15.2 established (median 26 sets); 52 wk: 0.0 provisional, 0.0 developing, 22.0 established (median 114 sets). All fits converged with a valid covariance.

| Rating movement (public scale) | Active, mean per week | Active, 95th pct | Active, max | Absent, mean | Absent, max | First session: median | 95th pct | max | Direction right |
|---|---|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.062 | 0.190 | 0.59 | 0.013 | 0.16 | 0.19 | 0.48 | 0.66 | 64% |
| ACR (train-tuned) | 0.081 | 0.233 | 0.66 | 0.016 | 0.11 | 0.13 | 0.31 | 0.42 | 65% |
| Static network | 0.036 | 0.140 | 0.59 | 0.010 | 0.16 | 0.19 | 0.48 | 0.66 | 64% |
| Legacy V1 | 0.041 | 0.124 | 0.31 | 0.008 | 0.07 | 0.12 | 0.26 | 0.35 | 65% |
| Score Elo (tuned) | 0.069 | 0.186 | 0.43 | 0.000 | 0.00 | 0.07 | 0.16 | 0.20 | 63% |
| Winner Elo (tuned) | 0.159 | 0.512 | 1.54 | 0.000 | 0.00 | 0.14 | 0.38 | 0.44 | 59% |

## Scenario: two_groups (624 sets per 52-week season)


**4 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.591 ± 0.061 | 0.204 ± 0.025 | 0.102 ± 0.022 | 0.737 ± 0.079 | 0.271 ± 0.028 | 0.99 ± 0.02 | 0.290 ± 0.013 |
| ACR (train-tuned) | 0.597 ± 0.051 | 0.206 ± 0.022 | 0.095 ± 0.037 | 0.748 ± 0.073 | 0.267 ± 0.025 | 0.95 ± 0.03 | 0.256 ± 0.008 |
| Static network | 0.591 ± 0.061 | 0.204 ± 0.025 | 0.102 ± 0.028 | 0.738 ± 0.082 | 0.272 ± 0.028 | 0.99 ± 0.02 | 0.283 ± 0.013 |
| Legacy V1 | 0.596 ± 0.058 | 0.207 ± 0.023 | 0.093 ± 0.028 | 0.752 ± 0.071 | 0.275 ± 0.026 | 1.00 ± 0.00 | 0.351 ± 0.011 |
| Score Elo (tuned) | 0.612 ± 0.050 | 0.213 ± 0.022 | 0.124 ± 0.076 | 0.739 ± 0.058 | – | – | – |
| Winner Elo (tuned) | 0.629 ± 0.042 | 0.220 ± 0.019 | 0.119 ± 0.031 | 0.693 ± 0.032 | – | – | – |

**12 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.576 ± 0.055 | 0.194 ± 0.021 | 0.068 ± 0.025 | 0.869 ± 0.063 | 0.197 ± 0.020 | 0.97 ± 0.05 | 0.214 ± 0.006 |
| ACR (train-tuned) | 0.573 ± 0.049 | 0.195 ± 0.019 | 0.053 ± 0.016 | 0.861 ± 0.074 | 0.199 ± 0.023 | 0.98 ± 0.03 | 0.228 ± 0.005 |
| Static network | 0.577 ± 0.056 | 0.194 ± 0.021 | 0.071 ± 0.024 | 0.866 ± 0.062 | 0.198 ± 0.019 | 0.95 ± 0.05 | 0.190 ± 0.005 |
| Legacy V1 | 0.580 ± 0.053 | 0.195 ± 0.020 | 0.067 ± 0.018 | 0.869 ± 0.062 | 0.205 ± 0.028 | 0.99 ± 0.02 | 0.272 ± 0.006 |
| Score Elo (tuned) | 0.585 ± 0.046 | 0.199 ± 0.018 | 0.064 ± 0.016 | 0.850 ± 0.080 | – | – | – |
| Winner Elo (tuned) | 0.592 ± 0.040 | 0.204 ± 0.017 | 0.067 ± 0.021 | 0.805 ± 0.049 | – | – | – |

**52 weeks**

| Model | Log loss | Brier | Calibration error | Rank corr. | Skill RMSE | 95% coverage | Median sigma |
|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.466 ± 0.036 | 0.153 ± 0.014 | 0.034 ± 0.012 | 0.958 ± 0.014 | 0.164 ± 0.024 | 0.98 ± 0.04 | 0.207 ± 0.001 |
| ACR (train-tuned) | 0.466 ± 0.034 | 0.154 ± 0.014 | 0.030 ± 0.010 | 0.958 ± 0.018 | 0.170 ± 0.021 | 1.00 ± 0.00 | 0.250 ± 0.002 |
| Static network | 0.482 ± 0.040 | 0.159 ± 0.016 | 0.036 ± 0.013 | 0.925 ± 0.031 | 0.252 ± 0.036 | 0.74 ± 0.08 | 0.126 ± 0.001 |
| Legacy V1 | 0.471 ± 0.038 | 0.155 ± 0.015 | 0.037 ± 0.009 | 0.954 ± 0.015 | 0.190 ± 0.025 | 0.97 ± 0.04 | 0.241 ± 0.002 |
| Score Elo (tuned) | 0.475 ± 0.038 | 0.157 ± 0.014 | 0.036 ± 0.010 | 0.950 ± 0.020 | – | – | – |
| Winner Elo (tuned) | 0.493 ± 0.034 | 0.165 ± 0.013 | 0.036 ± 0.013 | 0.929 ± 0.022 | – | – | – |

Classes under registry defaults (mean players): 4 wk: 12.8 provisional, 9.0 developing, 0.0 established (median 9 sets); 12 wk: 0.0 provisional, 13.1 developing, 10.9 established (median 23 sets); 52 wk: 0.0 provisional, 0.0 developing, 24.0 established (median 105 sets). All fits converged with a valid covariance.

| Rating movement (public scale) | Active, mean per week | Active, 95th pct | Active, max | Absent, mean | Absent, max | First session: median | 95th pct | max | Direction right |
|---|---|---|---|---|---|---|---|---|---|
| ACR (registry defaults) | 0.065 | 0.199 | 0.69 | 0.015 | 0.20 | 0.18 | 0.44 | 0.71 | 64% |
| ACR (train-tuned) | 0.084 | 0.241 | 0.60 | 0.017 | 0.11 | 0.12 | 0.30 | 0.43 | 64% |
| Static network | 0.039 | 0.148 | 0.68 | 0.012 | 0.20 | 0.18 | 0.44 | 0.71 | 64% |
| Legacy V1 | 0.043 | 0.128 | 0.36 | 0.008 | 0.08 | 0.11 | 0.25 | 0.36 | 64% |
| Score Elo (tuned) | 0.068 | 0.186 | 0.40 | 0.000 | 0.00 | 0.07 | 0.15 | 0.19 | 62% |
| Winner Elo (tuned) | 0.161 | 0.495 | 1.45 | 0.000 | 0.00 | 0.13 | 0.34 | 0.46 | 58% |

## Paired comparison with the tuned score-aware Elo (same seeds; negative means the ACR is better)

| Scenario | 4 weeks | 12 weeks | 52 weeks |
|---|---|---|---|
| dense | −0.015 (6 of 8 seeds) | −0.019 (7 of 8) | −0.025 (8 of 8) |
| realistic | +0.003 (4 of 8) | −0.009 (7 of 8) | −0.012 (8 of 8) |
| chemistry | +0.009 (4 of 8) | +0.002 (4 of 8) | −0.015 (7 of 8) |
| sticky_partners | −0.012 (5 of 8) | −0.008 (5 of 8) | −0.012 (8 of 8) |
| two_groups | −0.021 (5 of 8) | −0.008 (5 of 8) | −0.010 (8 of 8) |

## Findings

1. **Prediction.** With registry defaults the ACR had the lowest log loss at 52 weeks in all five scenarios and beat the tuned score-aware Elo on 39 of 40 seed-scenario pairs. Over the first 4 to 12 weeks there is no consistent advantage, and in `chemistry` it was slightly worse on average at 4 weeks.
2. **Ranking players.** At 52 weeks rank correlation is about the same as score-aware Elo (0.93–0.96). At 4 and 12 weeks it is somewhat higher (for example 0.85 vs 0.81 and 0.90 vs 0.88 in `realistic`).
3. **Against the static network.** No difference early; clearly better once skills drift (52-week RMSE 0.16 vs 0.26, coverage 0.99 vs 0.72 in `realistic`).
4. **Tuning did not transfer.** The train-selected configuration was not better on the test seeds at 52 weeks (it lost to the defaults on 32 of 40 pairs) and only marginally better at 4 weeks in two scenarios. The registry defaults stand; nothing is changed on this evidence.
5. **Calibration.** Good at 52 weeks (pooled `realistic`: 0.96 predicted, 0.95 observed; error 0.02–0.04). Poor in the first four weeks for every model (error 0.10–0.14; ACR 0.94 predicted, 0.87 observed in the top band).
6. **Coverage.** 0.96–0.99 against a nominal 0.95: conservative. One exception: 0.90 at 4 weeks in `chemistry`.
7. **Are first movements too aggressive? On this evidence, yes for display purposes.** With sigma0 = 0.50, after one session (about 2.6–3 sets) the median player has moved 0.19–0.22 on the public scale, one in twenty has moved more than 0.44–0.56, and the largest moves were 0.66–0.89. The direction of that first move was right only 64–74% of the time. The train-tuned prior (sigma0 = 0.35) cut those moves by roughly a third (median 0.12–0.16, max 0.42–0.53) with the same direction accuracy and no loss at 4 weeks. This is a property of an honest wide prior on very little data, not a defect in the solver. Options are listed under open decisions; no value has been changed.
8. **Absent players.** Mean weekly movement 0.014; the largest single-week indirect move seen was 0.27 (`chemistry`). Rare, but large enough to need the "network reassessment" explanation the blueprint requires.
9. **Confidence classes.** At realistic volume about 14 of 22 players are established by week 12 and all by week 52 under the defaults. The uncertainty limit (0.25) is close to the steady-state value (about 0.21), so the class is sensitive to tau: with tau 0.08 half the players stay "developing" indefinitely.
10. **Identifiability.** The weak-contrast flag never fired in these scenarios, including `sticky_partners` (partners still split 20% of the time). It fires in the constructed unit tests where partners never split. `two_groups` was correctly reported as two components at week 4 and one from week 12.

## Computation (separate run, one thread, nothing else running): `runs/scaling-2026-12-02/`

| Players | Weeks | Sets | States | Seconds | Peak memory |
|---|---|---|---|---|---|
| 16 | 12 | 96 | 143 | 0.058 | 1.7 MB |
| 32 | 12 | 192 | 302 | 0.101 | 3.8 MB |
| 64 | 12 | 384 | 618 | 0.334 | 15.5 MB |
| 128 | 12 | 816 | 1238 | 1.428 | 61.6 MB |
| 256 | 12 | 1632 | 2478 | 7.45 | 246.2 MB |
| 16 | 52 | 416 | 614 | 0.235 | 15.2 MB |
| 32 | 52 | 832 | 1285 | 1.093 | 66.3 MB |
| 64 | 52 | 1664 | 2618 | 6.143 | 274.6 MB |
| 128 | 52 | 3536 | 5257 | 42.993 | 1106.4 MB |
| 256 | 52 | 7072 | 10486 | not run | about 0.9 GB per matrix copy |

The dense reference is comfortable to about 32 players over a year (1 second) and usable to 64 (6 seconds, 275 MB). At 128 players over a year it needs 43 seconds and 1.1 GB, and 256 is out of range. A production fit needs sparse factorisation; the blueprint's load target (64 players, 100,000 matches) is not met by this reference.

**Correction to `runs/benchmark-2026-12-02/RESULTS.md`:** the "about 12 s per fit" reported there was wrong. It was measured with four processes each using several threads on four cores. A single 52-week fit of 22 players takes about 0.5 s.

## Legacy V1 reproduction: `runs/legacy-v1-repro-2026-12-02/`

`checks.py`: 9 of 9, identical to the archived `validation/checks.json`. `simulate.py --seeds 4 --weeks 52`: `raw_results.json` and `summary.json` are byte-identical to the archive (42 s). The legacy comparator inside the reference engine also reproduces the archived single-match and three-match values to five decimals.

## Gate status (docs/08, docs/20)

"Out-of-sample improvement vs tuned simple baseline, uncertainty coverage and reliability": **partly met on synthetic data, not passed.** Met: consistent improvement at 52 weeks, valid and conservative coverage, convergence. Not met: no reliable advantage in the first 12 weeks, poor early calibration, first-session movements that are large relative to their reliability, and no real data. The candidate stays shadow-only.
