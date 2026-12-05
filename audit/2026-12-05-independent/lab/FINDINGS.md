# Independent audit of the simulation lab

Date: 5 December 2026. Auditor output only; nothing in `src/`, `lab/`, `docs/`, tests or fixtures was edited, nothing was committed. All data is synthetic.

Status words used below: **verified** (I ran it; command given), **inferred** (from reading code or file times), **not tested** (with the reason).

## 1. Verdict

1. The lab is deterministic and its committed numbers reproduce exactly: 460 of 460 run digests match.
2. Every headline failure in `LAB_FAILURE_REGISTER.md` reproduces from my own recount of the raw event traces.
3. Three reported figures are flattered or mislabelled by the harness: "shared title 2 to 4%", "avoidable idle 0.0 on V2", and "court use 93% for the live rotation".
4. The rating candidate's deficit against Elo is entirely overconfidence. Two parameters explain it; with them changed the candidate is calibrated and level with Elo. I changed nothing in the product.
5. The 58 free court-minutes at the end of a V2 session cannot be turned into finished sets by shortening the cutoff.
6. V2's group repetition is not only "too few players": it persists with 20 players attending, where the live rotation's repetition almost disappears.
7. Over eight sessions nothing gets worse except season-long partner repetition, which is arithmetic.

## 2. Environment and configuration (task 1)

| Item | Value | Status |
|---|---|---|
| Commit | `5018136` on `v2-integration`; `git status` showed only my `audit/` folder as untracked | verified: `git log --oneline`, `git status --short` |
| Committed runs were made at | `b2668ee`, `codeHasUncommittedChanges: false` | verified: manifests; digests equal at `5018136` |
| Node / npm | v22.23.4 / 10.9.9 | verified: `node -v`, `npm -v` |
| Versions | generator `lab-generator-1.0`; rating `acr-ts-2.0-candidate.1`; Performance Index `pi-candidate-0.1`; matchmaking `ame-ts-2.0-candidate.1` | verified: manifests, source constants |
| Rating config | sigma0 0.5, tau 0.05, sigmaMatch 0.25, quadrature 24 | verified: manifest |
| Lab config | 4 sessions, 3 courts, 240 min, 16 aliases + N01 (week 2) + N02 (week 3), late 18%, planned early leave 12%, rest 10% after a set, mis-keyed 3%, 1-minute call time | verified: manifest, `lab/season.ts:39` |
| Rules, V2 arm | cutoff 38 min, blocking; reservation 2 min | verified: manifest |
| Rules, legacy arm | buffer 65 min, warning only; no reservation expiry | verified: manifest |
| Seed sets | dev 2026120500000 + i; held-out 2027010100000 + i; smoke 2026120400000 + i; 100 runs; even index independent generator, odd misspecified | verified: `lab/run.ts:26` |
| Python | venv as given, plus pandas 3.1.2, matplotlib 3.11.2, scipy 1.17.0, numpy 2.3.5 | verified |

## 3. Reproduction (task 2)

Commands (run from `/home/user`, `A=audit/2026-12-05-independent/lab/raw`):

```bash
npx tsx lab/run.ts --set dev --runs 100 --trace 100 --out $A/repro-dev
npx tsx lab/run.ts --set heldout --runs 100 --trace 100 --out $A/repro-heldout
npx tsx lab/run.ts --set dev --runs 60 --engine v2 --generator ideal --trace 0 --out $A/repro-dev-ideal
```

| Run set | Runs | Digests equal to committed | Non-latency columns of `metrics.csv` that differ |
|---|---|---|---|
| dev (v2 + legacy, mixed generators) | 200 | 200 | none |
| held-out | 200 | 200 | none |
| dev ideal diagnostic (v2) | 60 | 60 | none |

Status: verified. `--trace 100` does not change a digest. The two `sigmaMatch` experiment folders were not rerun through the lab CLI; I reran the same question with my own script (section 7.1).

### Were the held-out seeds untouched?

- **No evidence of tuning against them (inferred).** Nothing was tuned at all: the rating parameters are the registry defaults, the `sigmaMatch` experiments were dev-only and not adopted, and `src/domain/v2/acr.ts`, `fre.ts`, `ame.ts` were last modified on 2 December.
- **"Run once" is not accurate (inferred from file times).** `lab/runs/2026-12-05-heldout/traces` was created at 10:08; the files now in the folder were written at 10:25 to 10:26. The held-out set was therefore executed at least twice. `lab/season.ts` was last modified at 10:04, before the first held-out run; between the two runs only a manifest field and one report line changed (`git diff 324952e b2668ee`). The output is deterministic, so the second run could not have produced different numbers.
- **Git cannot show more.** All lab code arrived in one commit (`324952e`, 10:12), after the first held-out run. Harness fixes C1 and C2 predate it and cannot be dated.
- **What "held-out" protects against here is limited.** Same generator, same parameters, different seeds: it is a replicate, not an out-of-distribution test. Dev and held-out agree closely throughout.

## 4. Independent recount (task 3)

### Method

- `scripts/recount.py` (mine) rebuilds everything from the event log of each session in `traces/*.json`: check-ins, departures, rests, reservations, starts, completions, interruptions, cancellations and score corrections. It uses the trace's `sets` list only for the generator's planned set length and hidden difference.
- `scripts/compare_sessions.py` compares my per-session numbers with those the lab wrote to `runs.jsonl`.
- `scripts/acr_dump.ts` runs the unmodified rating candidate on my recounted sets of earlier sessions and writes its frozen probability per set. `scripts/acr_eval.py` scores them and implements the Elo baselines, the set-win function, an oracle, calibration, bootstrap intervals and the Performance Index independently.
- **Limit of independence:** `runs.jsonl` and `trajectories.csv` hold no per-set predictions, so the candidate's probabilities had to be regenerated by calling `fit()`. My per-run log loss equals the lab's to 5e-7 in all 400 runs, so the regenerated predictions are the lab's.

```bash
PY=/tmp/claude-0/-home-user/6af8db2a-cda4-5ff8-8f68-6ae6c95693ba/scratchpad/venv/bin/python
cd audit/2026-12-05-independent/lab
$PY scripts/recount.py raw/repro-dev raw/recount-dev          # same for heldout
$PY scripts/compare_sessions.py raw/repro-dev raw/recount-dev  # same for heldout
(cd /home/user && npx tsx audit/2026-12-05-independent/lab/scripts/acr_dump.ts audit/2026-12-05-independent/lab/raw/recount-dev audit/2026-12-05-independent/lab/raw/acr-dev)
OMP_NUM_THREADS=1 $PY scripts/acr_eval.py dev heldout
$PY scripts/summarize.py; $PY scripts/acr_w8.py; $PY scripts/charts.py
```

### Agreement with the lab's own per-session figures (800 sessions per seed set)

Exact agreement (zero sessions differing): attendance, late arrivals, planned early leavers, sets finalized, sets interrupted, start gap and court-minute gap among full-window players, same-group share, most sets shared by two players, booked utilization, idle inside the cutoff, called-not-started time, and V2 avoidable idle under the lab's definition. Run totals of sets, points, corrections and winners kept together: zero mismatches in 400 runs.

Differences, all explained:

| Lab figure | Mine | Reason |
|---|---|---|
| Waiting per player 51.4 (V2) / 40.0 (legacy) | 56.4 / 45.5 | Lab excludes the minute between being called and starting. Definition, not error. |
| Legacy avoidable idle 3.4 court-min | 2.7 (38-min rule) or 9.3 (anyone present and ready) | See 5.2. |
| Champion count per session | differs in 370 of 800 sessions | See 5.1. |

### Competition

| Check (held-out; dev in brackets) | Result | Status |
|---|---|---|
| Finalized sets / points | 12,412 / 24,824 (12,407 / 24,814); points = 2 x sets in every run | verified |
| Duplicate results, sets completed twice, started but never ended, illegal scores | 0 | verified |
| Court or player in two sets at once; time not reconciling | 0 | verified |
| Final score differs from the generator's truth after corrections | 0; 407 (345) corrections applied, 225 (197) of them flipped the winner | verified |
| Sessions where two or more players tie on most victories | 44% legacy, 51% V2 (46%, 48%) | verified, **new** |

### Fair rotation and court use (held-out, per session; dev within 1 unit)

| Measure | V2 | Legacy | Lab report |
|---|---|---|---|
| Sets finalized | 15.4 | 15.6 | 15.4 / 15.6 |
| Sets interrupted | 0.50 | 2.70 | 0.50 / 2.70 |
| Court-minutes spent on sets that were cut off | 22.9 | 57.6 | not reported |
| Court use, any play | 87.1% | 92.9% | 87.1% / 92.9% |
| Court use, finished sets only | 83.9% | 84.9% | not reported |
| Start gap, full-window players who never rested | 0.80 | 1.38 | 0.80 / 1.38 |
| Sessions with that gap at 2 or more | 32 of 400 (dev 26) | 160 (dev 174) | 32 (26) |
| Same gap including players who took a rest | 1.29; 121 sessions at 2+ | 1.79; 274 | not reported |
| Court-minute gap, full-window | 37.3 min | 56.6 min | 37.3 / 56.6 |
| Waiting per player, including call time | 56.4 min | 45.5 min | 51.4 / 40.0 |
| of which after the last-start cutoff | 17.3 min | 1.5 min | not reported |
| Longest single wait before a start (session max, mean) | 37.5 min | 45.5 min | different statistic |
| Dispatches leaving out a waiter with fewer starts and a longer wait than someone chosen | 6.2% | 19.2% | not reported |
| Idle before cutoff, fewer than 4 present and ready | 14.4 | 14.5 | 18.8 / 20.4 (different split) |
| Idle before cutoff, 4+ ready, all able to stay 38 min | 0.0 | 2.7 | 0.0 / 3.4 |
| Idle before cutoff, 4+ ready, some leaving within 38 min | 4.4 | 6.6 | counted as "no players" |
| Idle in the last 38 min | 58.2 | 8.9 | 58.2 / 8.9 |
| of which with 4+ present and ready | 49.7 | 0.2 | not reported |

Queue-priority sanity: the 6.2% on V2 is not proof of a violation. V2 ranks by expected-minus-actual starts, not raw starts, so a late arrival can legitimately rank below someone with more starts. I did not rebuild the V2 ledger independently (not tested: it would duplicate `fre.ts`).

### Repetition and winner splitting (held-out; dev in brackets)

| Measure | V2 | Legacy | Lab |
|---|---|---|---|
| Sets where 3 or 4 of the four shared their previous set | 45.7% (44.5%) | 38.4% (36.6%) | same |
| of which the group came straight back on within 3 minutes | 26.7% | 29.8% | not reported |
| Identical four as the previous set | 12.9% | 12.1% | not reported |
| Sessions where two players shared 5 or more sets | 56% | 58% | reported per run: 97 of 100 |
| Partner repeats within a session | 5.3% | 6.6% | 5.1% / 6.1% (dev) |
| Opponent pairs repeated within a session | 34% | 33% | not reported |
| Prior winning pair kept as partners in next set | 0 | 0 | 0 / 0 |
| Prior winning pair both in the next set, opposed | 2,358 | 3,097 | not reported |

The "split prior winning partners" rule holds in every one of 27,390 started sets (verified).

### Rating candidate (weeks 2 to 4, log loss per set, pooled over both rotations)

| Model | Dev | Held-out | Calibration slope (held-out; 1 = calibrated) |
|---|---|---|---|
| Candidate | 0.651 | 0.668 | 0.52 |
| Score-aware Elo, lab settings (K 0.02) | 0.630 | 0.638 | 1.02 |
| Score-aware Elo, K tuned on dev | 0.630 (K 0.02 is the grid optimum) | 0.638 | 1.02 |
| Winner-only Elo, lab settings | 0.639 | 0.645 | 1.16 |
| Score-aware Elo updated within the session | 0.611 | 0.619 | 1.17 |
| Candidate with one temperature (0.56) fitted on dev | 0.625 | 0.635 | 0.93 |
| Oracle from the hidden skill of the day | 0.422 | 0.437 | 0.99 |
| Coin | 0.693 | 0.693 | |

- Candidate minus score-aware Elo, held-out: +0.030 (95% interval over seeds +0.021 to +0.039). Independent generator +0.007 (-0.001 to +0.015); misspecified +0.052 (+0.039 to +0.069).
- V2 arm alone, held-out: 0.662 against 0.635. The register's 0.661 against 0.635 is this figure.
- Accuracy of picking the winner is the same: 63.3% candidate, 63.7% Elo. The candidate ranks matches as well as Elo and states its confidence badly.
- Calibration, held-out, 90 to 100% bin: favourite won 86.8% (independent) and 78.3% (misspecified). Register: 88% and 79%.
- Rank agreement with hidden skill after weeks 1 to 4 (dev): 0.57, 0.68, 0.74, 0.79 independent; 0.51, 0.62, 0.69, 0.74 misspecified. Matches the report.
- First session, held-out: largest move per run averages 0.913, maximum 2.314 (register: 0.92 and 2.3). Median move per player 0.23; one in ten moves 0.56 or more. Hidden skill regressed on the estimate has slope 0.56, so estimates are about 1.75 times too spread. 31% of first moves have the wrong sign. 23% are at least half undone by week 4.

### Performance Index (weeks 2 to 4, held-out; dev in brackets)

- Mean 0.003, standard deviation 0.17 across 3,576 players.
- Flagged beyond two standard errors: 10.0% (9.3%). With oracle predictions the same test flags 4.1% (3.9%), so the fair reference is about 4%, not 5%.
- Correlation with week-1 under-rating: 0.60 (0.60). Correlation with hidden skill: 0.39 (0.41).
- By archetype (dev): strong newcomers mean +0.195 and 18.5% flagged; developing players -0.085. The index mostly detects rating lag.

### Classification of reported findings

| Reported finding | Reported | Mine | Class |
|---|---|---|---|
| F01 candidate worse than Elo and overconfident | 0.661 v 0.635; 88% / 79% in top bin | 0.662 v 0.635; 86.8% / 78.3% | **Reproduced**. Qualification: on the independent generator the gap is not distinguishable from zero. |
| F01 root cause "day-to-day variation is not in the model" | ideal: 0.571 v 0.599 | digests of the ideal run reproduced; not recounted | **Partly reproduced**. Section 7.1 shows a second cause the register omits: the entry prior is wider than the population. |
| F02 excessive first-session movement | mean of run maxima 0.92, max 2.3 | 0.913, 2.314; 1.75 times too spread | **Reproduced**, and now quantified against truth. |
| F03 two-set gap on V2 | 32 of 400 held-out, 26 dev; 37 min | 32, 26; 37.3 min | **Reproduced**. Cause as stated not confirmed: see 7.3. |
| F04 same group returns | 45.7% V2, 38.4% legacy; 97 of 100 runs | 45.7%, 38.4%; 97 runs | **Reproduced**; the description "goes straight back on" fits only 27 of the 46 points on V2. Cause as stated **not reproduced**: see 7.2. |
| F05 unused end-of-session court time | 58 court-min; 87% v 93%; wait 51 v 40 | 58.2; 87.1% v 92.9%; wait 56 v 45 with call time | **Reproduced**. "By design" confirmed by experiment 7.4. |
| F06 unbalanced sets | 36% blowouts | 35.8% V2, 35.6% legacy | Reproduced |
| F07 Performance Index flags | 9.8%, correlation 0.60 | 10.0%, 0.60 | Reproduced; reference rate is 4%, not 5% |
| F08 bounded search share and slowest suggestion | about 10% of suggestions; 537 ms | 3.6% of started sets carried an approximate proposal; my slowest 667 ms | Partly reproduced: different unit (proposals against started sets); latency is machine-dependent |
| O1 shared title | 2 to 4.5% | 2.8 to 3.8% only after two tie-breaks; 44 to 51% on victories | Reproduced as computed; **misleading as worded** (5.1) |
| Hard invariants all zero | 0 | 0 in my recount | Reproduced |

## 5. New findings and defects

Severity uses the register's scale (S1 integrity to S5 experience).

### 5.1 Session champion: half of all titles are decided by tie-breaks that the lab does not report (S2, spec contradiction)

- `lab/season.ts:492-499` takes the champion from `pointsBoard` rank 1. `src/domain/competition.ts:126` ranks by wins, then win rate, then average game difference.
- On victories alone, 44 to 51% of sessions have two or more players level at the top. After win rate, 23 to 32%. After game difference, 3 to 4%: the lab's "shared title".
- Win rate breaks a tie in favour of the player who played **fewer** sets. In 28% of all sessions the title went to a tied player with fewer sets than another tied player.
- The locked rule says "Session champion = total victories" and docs/05 says "Do not force unique winner"; docs/11 gives the tie order for "session/period ordering". These read differently. The report's sentence "The champion is the player with the most victories, as the rules say" hides the difference.
- Proposed resolution: raise an ADR. Do not change code silently.

### 5.2 "Avoidable idle = 0.0 on V2" is circular (S4, harness)

- `lab/season.ts:228-233` counts as "waiting" only players the V2 ledger itself calls assignable, and applies that to both arms (the legacy engine also carries a V2 shadow ledger, `src/domain/engine.ts:319`).
- Counting anyone present and ready, V2 leaves 4.4 court-minutes per session free before the cutoff while four or more wait (124 of 400 sessions, up to 68 minutes). All of it is players within 38 minutes of a planned departure (`src/domain/v2/fre.ts:380-382`).
- The lab files these minutes under "fewer than four players", which also removes them from "usable time". V2's "97.5% of usable time" is therefore partly true by definition.
- With 40% early leavers the figure is 23 court-minutes per session (section 8).

### 5.3 "Court use 93%" for the live rotation counts sets that produced no result (S4, metric)

- The live rotation spends 57.6 court-minutes per session on sets cut off at the end; V2 spends 22.9.
- Counting finished sets only: 84.9% legacy, 83.9% V2. The 6-point advantage in the report is 1 point.

### 5.4 Calibration tables include session 1 (S5, harness)

- `lab/season.ts:617-628` adds session-1 sets, where the prediction is exactly 50% and "observed" is set to 0.5.
- 3,185 of the 4,307 held-out sets in the first bin are such sets. They make the 50 to 55% bin look perfectly calibrated. Without them the bin is still acceptable (52.5% predicted; 52.7% and 49.7% observed), on a quarter of the sample.

### 5.5 Fairness gap excludes anyone who rested (S5, metric)

- `lab/season.ts:369` keeps only players with zero rest: 6.8 of 15.3 attendees.
- Including full-window players who rested, V2 has a gap of two or more starts in 121 of 400 sessions, not 32. A rest legitimately costs time, so this is context, not a defect of V2. The report should state the group size.

### 5.6 V2 ledger cutoff is not wired to the rule (S4, latent, inferred)

- `src/domain/engine.ts:319` builds the ledger with `new FreSession({ seed })`; its cutoff is the constant at `src/domain/v2/fre.ts:43`. The decider reads `rules.startBufferMinutes` (`src/domain/decide.ts:115`, `:556`).
- They agree today only because both are 38. A rule version with another value would make proposals and acceptance disagree. To run experiment 7.4 I had to change both in memory.
- `conservativeDurationMin` (`fre.ts:48`, the 90th-percentile cutoff) is called nowhere else in `src/`.

### 5.7 The harness swallows refused commands (S4, harness)

- `src/domain/runner.ts:102-110`: any exception from `decide` returns null and the proposal is skipped. A refused reservation leaves no trace.
- Visible side effect: 0.10 reservations per session cancelled as "Could not start". Count of silently refused reservations: not tested (needs an instrumented runner).

### 5.8 Search budget in the lab is not the app's budget (S4, inferred)

- `lab/season.ts:153` makes every clock reading worth 0.01 ms. `src/domain/v2/ame.ts:407` reads the clock once per 256 assignments in exact search and once per move in exchange search (`:422-430`).
- In 12,782 V2 started sets no proposal ever reported hitting the budget (verified). Yet on this machine the slowest suggestion exceeded 300 ms of real time in 11% (held-out) and 16% (dev) of V2 runs, up to 667 ms.
- In the app those searches would stop at 300 ms with fewer restarts. On a phone several times slower, more would. The lab therefore shows the search at its best, not as deployed. Size of the effect on who plays: not tested (needs a driver that replaces `runSeason`).

## 6. Challenge to the lab (task 4)

| Question | Finding | Status |
|---|---|---|
| Score distribution | 6-0 or 6-1 in 31% (independent) and 41% (misspecified) of sets; 7-5 or 7-6 in 12%. Driven by random teams with hidden differences averaging 0.69 latent units. No club data exists to compare. | verified; realism not testable |
| Set length | Mean 39.6 min; 10th/50th/90th percentile 28/38/53; 49% of sets take 38 min or less. The app's own model (median 42, log-SD 0.32) implies 38%. Length correlates -0.74 with margin. The lab's sets are shorter and less variable (log-SD 0.24) than the app assumes, which favours any cutoff rule. | verified |
| Arrivals | 18% late by 5 to 50 min. Nobody arrives after minute 50. | verified |
| Departures | 12% leave 30 to 90 min early, and the engine knows the time at check-in (`lab/season.ts:181-182`, `runner.ts:249`). No unannounced departure, no no-show after check-in. This flatters V2, whose eligibility depends on planned departure. | verified by reading; effect not tested |
| Rests | 10% after each set, 10 to 25 min; 0.40 per player-session. A "rest" is also drawn at the final whistle after an interruption (zero length). | verified |
| Attendance | Topped up to at least 12 (`lab/season.ts:177`); observed 12 to 18. The default lab never has fewer players than court places. | verified |
| Organizer | Approves everything at once; never overrides, never declines. | stated in README |
| Baselines fair? | Yes. K 0.02 is the optimum of my dev grid for score-aware Elo; winner-only Elo gains nothing from tuning (0.647 held-out tuned, 0.645 lab). | verified |
| Stronger baseline omitted | Elo updated within the session scores 0.619, well below both frozen models. Same-day results carry information that neither weekly model uses. The lab reports the online figure only pooled with session 1. | verified |
| Leakage into pre-match predictions | None found. Evidence for session w is sessions before w only (`lab/season.ts:563-652`); corrections are applied before the next session; Elo comparators are frozen the same way. My regenerated predictions equal the lab's. | verified |
| Metric soundness | See 5.1 to 5.5. Also: waiting excludes call time. | verified |
| Harness producing or hiding failures | Hides: 5.2, 5.7. Produces: none found; C1 and C2 in the register are consistent with the code. | verified / inferred |

## 7. Root causes and targeted experiments (task 6)

### 7.1 Rating overconfidence and large early moves: parameter defect

Mechanism: `src/domain/v2/acr.ts:37-39`. The entry prior (sigma0 0.5) is wider than the population it meets (hidden-skill SD 0.35), and the match-noise parameter (sigmaMatch 0.25) is below the noise actually present (set shock 0.25 or 0.45 plus a form of the day shared by every set a player plays that day). The fit treats one day's sets as independent evidence.

Experiment: identical recounted sets, parameters passed to `fit()` by my script, chosen on dev, checked on held-out.

| Config | Log loss dev | Log loss held-out | Slope (held-out) | Largest first move (held-out) | Truth-on-estimate slope, week 1 |
|---|---|---|---|---|---|
| Registry default | 0.651 | 0.668 | 0.52 | 0.91 | 0.56 |
| sigma0 0.35 | 0.632 | 0.645 | 0.66 | 0.58 | 0.81 |
| sigmaMatch 0.6 | 0.629 | 0.641 | 0.72 | 0.79 | 0.63 |
| sigma0 0.35 and sigmaMatch 0.6 | 0.624 | 0.634 | 0.95 | 0.47 | 0.95 |
| tau 0.15 | 0.645 | 0.661 | 0.56 | 0.91 | 0.56 |
| sigma0 0.3 and sigmaMatch 0.8 | 0.632 | 0.639 | 1.41 | 0.32 | 1.33 |
| Score-aware Elo | 0.630 | 0.638 | 1.02 | | |

- With both parameters changed the candidate is calibrated, level with or slightly better than Elo, and its first-session moves halve. Rank agreement after week 4 is unchanged (0.745 against 0.744).
- The register's experiment changed sigmaMatch alone and concluded it "treats a symptom". The prior width is the missing half.
- These values fit this generator. They are not a recommendation for real players; the parameters are in the registry and need an owner decision and real data.
- Even calibrated, the candidate is 0.20 log loss from the oracle. With four sets per player per week neither model learns much.

### 7.2 Group repetition: partly operational, partly algorithmic

- With 12 to 14 attending for 12 places, both engines repeat groups 40 to 70% of the time. That is operational: at most two wait.
- With 16 or more, the live rotation falls to 20 to 30% and, at 20 attending, to 6%. V2 stays at 36 to 46% (`charts/03`, `tables/eight_session_halves.csv`).
- On V2 at 16 attending, 44% of sets are "same group" but only 19% are groups going straight back on. The rest are players who came off together, waited together and return together.
- Mechanism: players who leave a court together have identical fairness tiers (`src/domain/v2/fre.ts:407-427`, buckets of a quarter match, 5 minutes of debt, 5 minutes of wait). The matchmaker may only swap players inside the boundary tier (`src/domain/v2/ame.ts:329-331`) and ranks variety fourth, after winner continuation (`ame.ts:374`). The queue therefore moves in blocks.
- This follows from the locked rule that fairness precedes quality. Classification: algorithmic consequence of a locked rule, not a bug. Any remedy (wider tiers, variety across equal-wait cohorts) is an owner decision.
- The register's suspected cause ("about 15 attend for 12 places") is not sufficient: the 22-roster run contradicts it.

### 7.3 Two-set gap on V2: cause not established

- Sessions with a gap of two or more among 400: cutoff 20 min 31; 25 min 32; 30 min 32; 34 min 28; 38 min 26; 45 min 14 (`tables/cutoff_experiment.csv`).
- A shorter cutoff does not remove the gap, so the cutoff "stopping a player whose court finishes just after it" is not the main driver. A longer cutoff reduces it by ending everyone earlier.
- Variable set length (28 to 53 min) remains the likely cause (inferred). An oracle comparison is still needed, as the register says. Not tested: I did not build an oracle scheduler.

### 7.4 End-of-session idle court time on V2: operational constraint

- Mechanism: `src/domain/v2/fre.ts:194-197` refuses a start with less than 38 minutes of booking left; courts finish at different times.
- 81% of court tails begin with four or more players ready, but the tail averages 21 minutes. From the lab's own set lengths, a new set would finish in 9.5% of them.
- Experiment (`season_driver.ts`, cutoff changed in memory, dev seeds, 400 sessions each):

| Cutoff (min) | Sets finished | Sets cut off | Court use, any play | Court use, finished sets | Waiting (min) |
|---|---|---|---|---|---|
| 20 | 15.38 | 1.98 | 92.0% | 83.1% | 47.1 |
| 25 | 15.44 | 1.55 | 91.0% | 83.3% | 49.0 |
| 30 | 15.53 | 1.04 | 89.6% | 83.9% | 51.7 |
| 34 | 15.55 | 0.75 | 88.4% | 84.0% | 53.8 |
| 38 (current) | 15.50 | 0.51 | 87.2% | 83.9% | 56.2 |
| 45 | 15.14 | 0.23 | 84.5% | 82.9% | 61.3 |

- Finished sets are flat from 20 to 38 minutes. Shortening the cutoff only converts idle time into unfinished sets. The time is usable only by something other than a full ranked set (a short format, unranked play). That is the choice decision D36 already frames.
- Caveat: the lab's sets are shorter than the app's own duration model. With the app's model the current cutoff would cut off more sets than the 0.5 per session seen here (inferred).

### 7.5 Live rotation fairness and cut-off sets: algorithmic, known

- Legacy starts sets it cannot finish: of sets started with 30 to 38 minutes left, 34% finish; with 20 to 30, 5%; with under 20, none (562 such starts on dev).
- Legacy leaves out a dominated waiter in 19% of dispatches against 6% for V2. Consistent with the register's O3.

## 8. Eight-session stress (task 5)

The lab CLI cannot change the number of sessions, courts or behaviour rates. `runSeason` can. `scripts/season_driver.ts` (mine) calls it unmodified; for six dev seeds at four sessions it reproduces the CLI digests 12 of 12. Scenarios: 40 dev seeds, both engines, eight sessions each, 640 sessions per scenario. My recount found zero integrity problems in any scenario.

```bash
npx tsx audit/2026-12-05-independent/lab/scripts/season_driver.ts '{"out":"audit/2026-12-05-independent/lab/raw/stress/w8-baseline","weeks":8,"count":40}'
# others add one of: "rosterSize":10 | 13 | 22, "lateRate":0.5, "earlyRate":0.4, "restRate":0.3, "courts":2
```

Sessions 1 to 4 against 5 to 8, V2 arm (full table: `tables/eight_session_halves.csv`):

| Scenario | Same-group share | Start gap | Sessions with gap 2+ | Idle in last 38 min | Waiting (min) | Trend |
|---|---|---|---|---|---|---|
| Baseline (15 attend) | 44.6% to 44.9% | 0.80 to 0.79 | 5.6% to 6.2% | 56 to 60 | 55 to 57 | flat |
| Roster 10 (11 to 12 attend) | 48.6% to 60.7% | 0.64 to 0.82 | 4.4% to 11.9% | 77 to 72 | 55 to 48 | worse as the group fills to exactly 12 |
| Roster 13 | 60.3% to 58.1% | 0.80 to 0.76 | 10.6% to 6.2% | 69 to 70 | 45 to 46 | flat |
| Roster 22 (20 attend) | 36.1% to 39.6% | 0.88 to 0.93 | 6.9% to 8.1% | 56 to 53 | 95 to 95 | flat |
| 50% late | 43.9% to 44.3% | 0.53 to 0.44 | 2.5% to 3.1% | 63 to 63 | 56 to 56 | flat |
| 40% leave early | 42.1% to 43.0% | 0.68 to 0.68 | 6.2% to 3.1% | 80 to 79 | 54 to 54 | flat; 23 court-min idle while 4+ present |
| 30% rest | 32.7% to 34.2% | 0.32 to 0.32 | 0.6% to 1.9% | 61 to 65 | 49 to 51 | flat |
| Two courts all session | 39.3% to 39.5% | 0.69 to 0.66 | 2.5% to 0.6% | 38 to 38 | 108 to 109 | flat |

- **Repetition within a session:** flat, except small rosters where it grows.
- **Repetition across the season:** the share of partnerships already seen rises from about 9% in session 2 to 79% (V2) and 88% (legacy) in session 8. With 18 players there are 153 possible pairs and about 32 partnerships per session, so this is arithmetic. V2 stays 7 to 11 points below legacy from session 4 on.
- **Fairness tail:** flat on V2. On legacy it drifts up (start gap 1.34 to 1.51; sessions with gap 2+ from 40% to 51%).
- **Idle time:** flat.
- **Rating overconfidence:** stays. Calibration slope 0.56 to 0.73 in sessions 2 to 8; candidate minus Elo +0.006 to +0.029 every session. Coverage of the 95% interval slips from 97.7% to 93.1% by session 8. Rank agreement keeps improving (0.53 to 0.84).
- **Small roster:** 159 court-minutes per session idle for lack of players in sessions 1 to 4 (10 or 11 attend; one court cannot be filled). Operational, and both engines behave the same.

Could not simulate: a court lost mid-session (`runTrajectory` supports `surpriseLoss`, `runSeason` does not pass it); more than two new entrants or entrants after week 3 (fixed in `lab/model.ts:78-79`); unannounced departures; no-shows; an organizer who overrides or declines; two devices and lost connectivity. Each needs a replacement for `runSeason`, which I did not write.

## 9. Tests not performed

| Test | Reason |
|---|---|
| Wall-clock search budget against tick budget, as an experiment | `runSeason` sets the clock itself (`lab/season.ts:153`); needs a replacement driver. Conclusion in 5.8 is inferred. |
| Mid-session court loss | Same reason. |
| Count of commands silently refused by the runner | Needs an instrumented copy of `runner.ts`. |
| Independent rebuild of the V2 fairness ledger and protected-priority check | Would re-implement `fre.ts`; I checked dispatch order by raw starts and waits only. |
| Oracle scheduler for the two-set gap | Not built. |
| Recount of the ideal-generator run | Digests reproduced; traces were not kept for it. |
| Rerun of the two committed `sigmaMatch` folders through the lab CLI | Replaced by 7.1 on the same sets. |
| `npm run test:lab`, `lab:smoke` | Not run; `lab:smoke` writes into `lab/runs/smoke`, outside my folder. |
| Realism against club data | No measured club data exists in the repository. |
| Phone latency | No device. |

## 10. Proposed regression scenarios

1. **Champion tie report:** a fixed session where two players tie on victories with different sets played; assert the report states how the title was decided and how many sets each played.
2. **Idle with present players:** four waiting players each 30 minutes from a planned departure and a free court; assert the minutes are reported in their own category, not as "no players".
3. **Finished-set utilization:** report court use from finalized sets next to raw court use for both arms; assert the two differ by the interrupted minutes.
4. **Calibration on sessions 2+ only:** assert no prediction of exactly 50% from an empty fit enters a calibration bin.
5. **Rating calibration gate:** on held-out seeds, calibration slope between 0.85 and 1.15 and log loss no worse than score-aware Elo, for both generators.
6. **First-session movement gate:** slope of hidden skill on the week-1 estimate at least 0.85.
7. **Cutoff wiring:** a rule version with `startBufferMinutes` 30 on the V2 arm; assert the ledger's cutoff equals the rule.
8. **Crowded-session variety:** 22-player roster; assert V2's same-group share against a stated target, so the block-queue effect is tracked.
9. **Departure stress:** 40% early leavers and unannounced departures; assert idle-with-players stays under a stated bound.
10. **Refused commands:** the runner counts refused reservations and the run fails if the count is non-zero without a stated reason.
11. **Eight-session season:** the baseline at eight sessions as a standing run, with rating coverage and calibration by session.
12. **Real-clock search:** one run per release with the wall-clock budget, comparing chosen quartets with the tick-budget run.

## 11. Files

- `FINDINGS.md`: this report.
- `scripts/`: `recount.py`, `compare_sessions.py`, `acr_dump.ts`, `acr_eval.py`, `acr_w8.py`, `summarize.py`, `season_driver.ts`, `charts.py`.
- `charts/`: `01_engine_comparison`, `02_idle_over_session`, `03_repetition_by_attendance`, `04_logloss_by_week`, `05_calibration`, `06_first_session_moves`, `07_eight_session_trends`, `08_cutoff_experiment` (PNG), each with its plotted data as CSV.
- `tables/`: engine comparison (dev, held-out), champions, repetition by attendance, court tails, cutoff experiment, eight-session trends, halves, partner novelty and rating, rating parameter diagnostics, miscellaneous checks, and the text output of each script.
- `raw/repro-*`: reruns with full traces. `raw/recount-*`: my per-session, per-player, per-set, per-dispatch tables. `raw/acr-*`, `raw/acr-eval`, `raw/acr-exp`: predictions, estimates and scoring. `raw/stress`, `raw/stress-recount`, `raw/stress-acr`: eight-session and cutoff runs.

Charts use the dataviz reference palette (slots 1 to 3, validated with `validate_palette.js --pairs all`). Orange and aqua fall below 3:1 contrast on white; every series is directly labelled and the data is saved as CSV.
