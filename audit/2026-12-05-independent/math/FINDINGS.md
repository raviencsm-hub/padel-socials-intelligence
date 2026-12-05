# Independent audit: mathematical and operational integrity of the engines

Repo `/home/user`, branch `v2-integration`, commit `5018136`. Audit date 5 December 2026.
Scope: rating candidate (ACR), competition, fair rotation (FRE), matchmaking (AME), Performance Index, parity and test quality, document contradictions. Not in scope (other auditors): the large simulation, the browser app.

Evidence labels: **verified** (I ran it; command and output file named), **inferred** (from reading code, not executed), **not tested** (with reason).

## 1. Summary

- No defect was found in point counting, the rating arithmetic, or the fairness ordering used by the optimiser. Three independent implementations of the rating agree to about 1e-9, and 400 brute-force comparisons of the optimiser gave the same optimum every time.
- The defects found are where the engines meet the app: organizer override, same-instant starts, winner continuation timing, joint proposals, search degradation, and what the organizer is told.
- The rating candidate's overconfidence and large first-session moves follow from the configured prior width and from day-to-day variation the model has no term for. A worked example is in section 5.

## 2. Method and exact commands

All scripts are in this folder and import the repo read-only. `PY` = `/tmp/claude-0/-home-user/6af8db2a-cda4-5ff8-8f68-6ae6c95693ba/scratchpad/venv/bin/python`, run with `OMP_NUM_THREADS=1`. Commands were run from this folder unless stated.

| Step | Command | Output file |
|---|---|---|
| Existing domain tests | `npx vitest run tests/domain` (repo root) | `vitest_domain_output.txt` (262 of 262 passed) |
| Own rating implementation, written from `docs/11` before reading `acr.ts` or `mmc_ref` | `$PY my_acr.py` | stdout |
| Rating: 28 hand-made scenarios in three implementations | `$PY acr_scenarios.py && $PY run_my.py && $PY run_ref.py && npx tsx run_ts.ts && $PY compare_acr.py` | `acr_compare_output.txt`, `out_*.json` |
| Rating extras, shadow evaluation, Performance Index | `npx tsx acr_pi_extra.ts` | `acr_pi_extra_output.txt` |
| Parameter analysis (worked example and Monte Carlo) | `$PY acr_param_analysis.py` | `acr_param_analysis_output.txt`, `.json` |
| Competition: adversarial sequences, three generated seasons recounted from raw events, tie-breaks | `npx tsx competition_probe.ts` | `competition_probe_output.txt` (0 failed checks) |
| FRE and AME constructed states, brute-force oracle | `npx tsx fre_ame_probe.ts` | `fre_ame_probe_output.txt` |
| Engine-level probes with V2 on (decide + engine + advisor) | `npx tsx engine_v2_probe.ts` | `engine_v2_probe_output.txt` |
| Wall-clock non-determinism | `npx tsx nondeterminism_probe.ts` | `nondeterminism_probe_output.txt` |
| Mutation checks on a copy (`mut/base`, `mut/full`) | `python3 mutation_run.py`, `python3 mutation_run2.py` | `mutation_output.txt`, `mutation_output_personal.txt` |
| Regenerate Python parity fixtures in a scratch copy, compare byte for byte | `make_*_vectors.py` inside a copy under the scratchpad | section 8 |

## 3. Locked rules and spec clauses: evidence and verdict

| Rule or clause | Evidence | Verdict |
|---|---|---|
| Everyone starts latent 0, displayed 1.00, identical prior | `acr_pi_extra` X5: unplayed entrant x=0, rating 1, sigma 0.5; scenario `empty_prior` | Pass (verified) |
| Ratings may fall below 1; no ceiling | One 6-0 gives 1.371 / 0.730; 60 straight 6-0 wins gives 14.83 | Pass (verified) |
| No manual skill edits | No function in `acr.ts` takes a skill as input except the warm start `x0`, which only seeds the solver | Pass (inferred) |
| Score likelihood: 14 outcomes sum to 1, doc constants | X10: sum 1.000000000000, P(6-0)=1/64, P(7-6)=252/4096 | Pass (verified) |
| Uncertainty shrinks with evidence, grows with inactivity | X6: mean sigma 0.460, 0.416, 0.361, 0.290, 0.246, 0.227 after 1, 4, 8, 16, 32, 64 sets. Inactivity: sigma 0.369, 0.401, 0.516, 0.798 at 0, 10, 52, 200 weeks, point estimate unchanged | Pass (verified) |
| Invalid covariance must not produce confidence | X4: sigma and interval null, `publish` refuses. But `predictSetWin` still returns a number with variance silently set to 0 | Partial: D9 |
| Indirect changes only through evidence; disconnected groups independent | Group 1 identical to 1e-15 when group 2's results change. `inactive_indirect_*`: A moves 1.120 to 1.265 only through C's later results | Pass (verified) |
| Corrections replace evidence, replay deterministically | `correction_after` equals `correction_fresh_equiv` to 1e-15; shuffled input gives same checksum and bit-identical output (X1) | Pass (verified) |
| No duplicate result | Same match id twice throws (X3); board with repeated id throws (C6); duplicated `match.completed` or `result.recorded` event rejected on replay (A9b, A9c) | Pass (verified). The same set under a second id is counted twice by the rating fit (X3), so uniqueness rests on the event log |
| No future leakage in a fit | X2: fit as of week 1 identical with or without week-2 sets | Pass (verified) |
| Pre-match predictions frozen | Shadow evaluation recomputes them from current, corrected history (X8) | Fail for the shadow report: D6. In the app no skill prediction exists yet (always 50%) |
| One point per winning player of a finalized ranked set, nothing else | A1 to A12 and three seasons: app points equal my recount from raw events for every player, session and season | Pass (verified) |
| Abandoned, interrupted, unranked, overrun sets give none | A2, A10, A11 | Pass (verified) |
| Corrections, flips, voids, reopen/close cycles never double count | A5, A5b, A6, A8, seasons with injected flips, voids, un-voids | Pass (verified) |
| Session points reset; season accumulates | Season total equals sum of session totals for every player; a session's board is unchanged by other sessions | Pass (verified) |
| Tie-breaks per `docs/05`, `docs/11.9` | C1 to C3b, C5, C7 | Pass (verified); see D12 |
| Deleted session leaves no residue | Replay without session 1: none of its sets, totals match recount | Pass at engine level (verified). `deleteSession` in the phone backend was read, not run (inferred) |
| Eligibility and protected fairness precede quality | 400 random states: selected fairness-tier vector equals the brute-force optimum every time | Pass for engine proposals (verified) |
| Manual override must respect eligibility and protected fairness | E2: override leaving two protected players out is accepted with a generic warning | **Fail: D1** |
| Winners continue only at equivalent fairness, immediate turnover only | Continuation never displaces a higher tier (A3, oracle). It fires only when the proposal is computed in the same millisecond as the release (A2, A3) | Fairness part passes; simulation and live use differ: D3 |
| Split prior winning partners; if together next, oppose | A1, E3, oracle: zero winning-pair repeats in all 400 states. A split inside a quartet is always possible (a pair partners in only one of three pairings) | Pass for engine proposals (verified). Override path: D5 |
| Asynchronous courts, no permanent elite court | Court order is a seeded hash per dispatch (read in `ame.ts`); F2 shows courts 2,1 | Pass (inferred plus one observation) |
| Deterministic engines | Exact search and everything else identical on repeat. Time-limited search: 2 distinct proposals in 15 identical calls at 20 players / 4 courts and at 24 / 5 | **Fail under the time limit: D4** (recorded in ADR-005 no. 5) |
| Last-38-minutes cutoff | F5, E5: allowed with exactly 38:00.000 left, refused at 37:59.999; refused for override and at start | Pass (verified); edge case D8 |
| Reservation expiry (2 minutes under V2) | E4, F7: start at exactly 2:00 refused; sweep cancels; no start, skip or debit; wait continues | Pass (verified) |
| Simultaneous starts count one bypass (`docs/12.1`) | F6, E1: one in a batch call, two when the app applies starts one at a time at one timestamp | **Fail in the app path: D2** |
| Never partly commit a joint batch (`docs/12.1`) | E1: after approving one court, the other half is refused and re-solved differently | Fail: D7 |
| Disclose approximate solutions (`docs/11.8`, `12.4`) | E6: stored on the reservation only; organizer text says nothing | Fail: D4 |
| Performance Index matches its document, shown nowhere | X9 matches hand calculation; `grep` finds it only in `lab/` | Pass (verified) |

## 4. Defects, by severity

Severity reflects conflict with a locked rule first, then practical effect. None affects points or published ratings.

### D1 (high): an organizer override can bypass protected players, with no block and no mention of protection
- Rule: `CLAUDE.md` "Manual override must respect eligibility and protected fairness".
- Reproduction (`engine_v2_probe.ts` E2): V2 rules, 6 players, 1 court. Play set 1 with the suggested four. At minute 30 reserve the same four with `override: { reason: 'they asked' }`: accepted. At minute 60 the two waiting players each have 2 skips and are protected. Reserve the same four again with an override: accepted. Result: two protected players at 3 skips, 60 minutes waited, 0 sets; the other four on their third set.
- Organizer sees: "Fairness effect: skips p01 (owed 0.9), p06 (owed 0.9) in favour of ...". This uses the legacy balance, not V2 protection.
- Cause: `decideReserve` in `src/domain/decide.ts` checks court, readiness and departure for an override, then only describes the effect. `protectedWaiting` is consulted only in `swapPlayers`, where it only warns.
- ADR-005 no. 12 records an owner decision that *swaps* warn and do not refuse. No decision is recorded for the reserve override.

### D2 (medium): starts at the same instant count as separate dispatches in the app
- Rule: `docs/12.1` "With simultaneous starts count one bypass event, not k".
- Reproduction (E1, F6): 9 players, 2 courts, both sets started at the same timestamp. The one waiting player ends with skips=2, protected=true after a single round. `FreSession.start(['a1','a2'])` gives skips=1.
- Cause: `SessionEngine.mirror` calls `v.start([e.matchId], t, true)` once per `match.started` event. The domain runner also starts courts one at a time at the same `t`, so simulations are affected.
- Effect: protection arrives after one multi-court round instead of two. It favours the waiting player, but does not match the rule and inflates the protected tier.

### D3 (medium): winner continuation needs the proposal to be computed in the exact millisecond of release
- Code: `ame.ts`, `justReleasedWinner` requires `releasedAt === t`.
- Reproduction (A2, A3): 6 players, 1 court, set 1 just finished. Proposed at the release instant, the two free places go to the winners in 200 of 200 cases over 100 seeds. Proposed one second later: 95 of 200 (chance).
- Effect: the domain runner dispatches at the finish instant, so simulations apply continuation. A live organizer always asks later, so the live app does not. Lab results on the same group going straight back on (F04) therefore do not describe live behaviour.

### D4 (medium): search degradation is silent to the organizer; the first proposal after start-up evaluates one candidate
- Reproduction (E6): 16 players, 3 courts. Stored record: `exact=false`, "10510500 candidate assignments exceed the exhaustive limit of 20000; bounded exchange search used". Organizer text: "p03, p05, p07 and p13 have not played yet today. None of these pairs has played together recently." `snapshot.fallback` is `false`. `grep approximate` in `src/web`, `src/server`, `src/shared` finds nothing.
- Thresholds (A5): 12 players / 3 courts exact (5,775 assignments); 13 / 3 already bounded (75,075 > 20,000); 16 / 3, 16 / 4, 20 / 4, 20 / 5 bounded and stopped at 300 ms.
- Cold start (`nondeterminism_probe`): the 300 ms budget starts before the likelihood tables are built, so the first call evaluated exactly 1 assignment.
- Non-determinism: 2 distinct proposals in 15 identical calls at 20 / 4 and at 24 / 5.
- If the exhaustive search times out it returns the best of the enumeration prefix (lowest ids first) and does not fall back to the exchange search (A5c).
- Quality cost measured once (E7): 3.1999 against 3.2022 from a much longer search. Small.
- Fairness is unaffected in every mode: mandatory players and the boundary tier are fixed before the search.
- Inferred, not triggered: if the engine throws, `recommendV2` uses `selectFair` and still writes `fallback: false`. If the V2 ledger cannot follow an event (`v2Error`), `recommend` silently uses the legacy engine; a code comment says the reason is reported in the notes, but no code does so.

### D5 (medium): the generic override keeps a winning pair together without recording it
- Reproduction (E3): after p01+p02 beat p03+p04, choosing the same teams is refused without a reason. The same teams with `override: { reason: 'x' }` are accepted; warning "Same players as the suggestion."; stored summary "Organizer override: x".

### D6 (medium, shadow only): "frozen" shadow predictions are recomputed from corrected history
- Rule: `docs/12.2` "Do not reconstruct predictions with future data"; `docs/16`.
- Reproduction (X8): correct one session-1 score after session 2. Session-2 mean log loss in the report changes from 1.05564 to 1.66706.
- Cause: `shadowEvaluation` refits from `competitionMatches(data)`, which holds current results. Nothing is stored at match start.
- Also: the week index is `floor(days since first session / 7)`, not the Monday week of `docs/11.3`. Sessions on Thursday 12 and Monday 16 November share one weekly state.

### D7 (low to medium): a joint multi-court proposal is not approved as one batch
- Reproduction (E1): 9 players, 2 courts. Proposal: court 2 p01,p03,p07,p09 and court 1 p02,p05,p06,p08. After reserving court 2, reserving court 1 as shown fails with "Availability changed since this suggestion was made"; the refreshed quartet is p04,p05,p06,p08. p02 was shown as playing, then left out. All nine were in one fairness tier.

### D8 (low): a booking entered as two back-to-back windows is cut off 38 minutes before the first one ends
- Reproduction (F5b): windows 0 to 120 and 120 to 240. At minute 90: "too close to the end of the booking for a full set".
- Cause: `windowAt` returns the single window containing the instant. `validateWindows` accepts adjacent windows. The legacy engine uses the same lookup (inferred).

### D9 (low): `predictSetWin` gives a number when the covariance is invalid
- Reproduction (X4): `maxIterations: 1` gives converged=false, sigma null, yet `predictSetWin` returns 0.7829 (valid fit: 0.7370), with no flag. Mitigated: `publish` refuses and the shadow evaluation skips unusable fits.

### D10 (low): pairing ties are broken by player id, not by the seed
- Rule: `docs/11.8` objective 8; `docs/03` AME-001.
- Reproduction (F1b, F1c): four identical players over 200 session seeds always give p01+p02 v p03+p04. With 8 players the quartet varies by seed but its two lowest ids always partner.
- Cause: `tieOf` sorts the team separator together with the names, so the three pairings of a quartet hash identically; `bestPairing` then falls back to alphabetical order.
- Applies whenever pairings are otherwise equal, which is every first meeting while no skills are supplied.

### D11 (low): the AME parity fixture cannot be regenerated identically
- `make_ame_vectors.py` run twice in a scratch copy gives two different files, neither equal to `fixtures/ame_vectors.json`. With `PYTHONHASHSEED=0` two runs agree with each other, still not with the committed file. `acr`, `competition` and `fre` regenerate byte for byte.
- Cause (inferred): the scenario generator iterates a Python `set` of strings.
- The committed fixture still proves parity for the scenarios it records.

### D12 (note): opposition tie-break tolerance is pairwise
- C4: opposition 0, 0.9e-9, 1.8e-9 gives ranks 3, 1, 1. Unreachable until ratings are published.

## 5. Rating: agreement, and what the parameters do

### Agreement
- 28 scenarios: first match, blowout, narrow win and loss, repeated partners, W3 cross-pair, newcomer before and after, disconnected groups then connected, correction, void, inactivity to 200 weeks, 40 blowouts, duplicate under a new id.
- Largest difference, mine against TypeScript: 6.7e-10, except 3.2e-6 at 200 weeks of inactivity (my solver's tolerance over 200 weekly states). TypeScript against the Python reference: at most 7.1e-10.
- No divergence needed a ruling. I used one state per week; the code uses states only at entry, played weeks and the as-of week. Results are equal, as ADR-004 A2 says.

### Worked example: one set from the identical prior
Prior SD of a team contrast is 2 x 0.5 = 1.0. One SD of contrast means a 73% game probability and a 94.5% set probability. The prior itself believes 61% of random pairings are worse than 80/20.

| Score | Chance between equal teams | Winner rating | Loser rating | Predicted rematch |
|---|---|---|---|---|
| 6-0 | 1.9% | 1.371 | 0.730 | 90.7% |
| 6-2 | 8.7% | 1.180 | 0.847 | 77.4% |
| 6-4 | 11.8% | 1.072 | 0.933 | 62.9% |
| 7-6 | 5.7% | 1.029 | 0.972 | 55.6% |

A 6-2 either way happens in about 17% of sets between exactly equal teams; after one, the model gives the winners 77%.

Why: one set carries Fisher information of about 2.04 about the contrast (X10). Prior precision is 1/(4 x 0.5^2) = 1.0, so the data get 67% of the weight after a single set. At sigma0 0.25 they would get 34%, and the same 6-2 would give 1.081 / 0.925 and a rematch prediction of 66.1%.

### Monte Carlo
12 players, 18 random sets, then 18 predicted sets; 120 repetitions; data drawn from the model's own likelihood.

| Case | Mean predicted favourite | Favourite won | Log loss (coin 0.693) | Mean largest first-session move |
|---|---|---|---|---|
| True spread 0.50, prior 0.50 | 73.0% | 73.5% | 0.525 | 0.88 |
| True spread 0.25, prior 0.50 | 68.6% | 58.9% | 0.684 | 0.62 |
| True spread 0.15, prior 0.50 | 66.9% | 56.2% | 0.729 | 0.54 |
| True spread 0.25, prior 0.25 | 62.1% | 59.9% | 0.660 | 0.30 |
| True spread 0.25 + day form 0.20, prior 0.50 | 69.8% | 56.8% | 0.747 | 0.69 |
| True spread 0.25 + day form 0.20, prior 0.25 | 63.2% | 56.3% | 0.692 | 0.32 |

Reading:
- With a matched prior, predictions are calibrated and the largest first-session move is still 0.88 on average. Large first-session movement is what sigma0 = 0.5 means, not a solver fault.
- With a real spread narrower than the prior, the model is overconfident by about 10 points and barely beats a coin.
- A per-player form of the day, shared across that player's sets in a session, makes it worse than a coin. `sigmaMatch` is drawn per match and cannot absorb it. This supports the day-to-day variation work approved under D41.
- `tau` 0.05 plays almost no part over one or two weeks.
- The lab's synthetic players have a spread near 0.45 with day form 0.08 to 0.40 (read from `lab/model.ts`). So the lab's overconfidence is more likely the missing day term than the prior width. Inferred; I did not rerun the lab.

## 6. Spec ambiguities

1. "Just released" for winner continuation: same instant, or until the next dispatch (D3).
2. Whether start taps a few seconds apart for courts approved together are one dispatch or several. `docs/11.7` says different timestamps are separate events; the result is that a waiting player is protected after one opening round.
3. Whether an abandoned ranked set ends the "split last winning partners" memory. The code keeps the earlier winning partner (read in `fre.ts`, `engine.ts`); `docs/03` says "until next ranked match".
4. Session champion when wins are equal: `CLAUDE.md` says "total victories"; `docs/11.9` applies win rate and differential to sessions too. The code follows `docs/11.9`, so a player level on wins can miss the title.
5. "No ranked start yet" outranks every debt and wait measure. A player arriving at minute 100 goes ahead of anyone who has played once (F3b). As written in `docs/11.8`.
6. "Fewer consecutive sets when others waiting": the code's test is true whenever anyone is waiting, including the player being ranked, so the condition is always on (inferred).

## 7. Contradictions an owner should decide

| # | Between | Issue |
|---|---|---|
| 1 | `CLAUDE.md` override rule, ADR-005 no. 12, code | Locked rule says overrides respect protected fairness. Swaps warn only (decision recorded). Reserve overrides warn only (no decision recorded). D1 |
| 2 | `docs/12.1`, app | One bypass per simultaneous dispatch against one per start event. D2 |
| 3 | `docs/11.8`, `docs/12.4`, app | "Disclose approximate solution" against a flag stored but never shown. D4 |
| 4 | `docs/12.1`, app | "Never partly commit a joint batch" against court-by-court approval with re-solving. D7 |
| 5 | `docs/12.2`, `docs/16`, ADR-005 no. 9, `shadow.ts` | "Frozen" predictions that are recomputed. D6 |
| 6 | `docs/13`, app | `solver_budget_ms` 1500 against 300, and an unregistered exhaustive limit of 20,000. In ADR-005 and D30, not in the registry |
| 7 | ADR-005 ("consecutive-set limit ... not yet an objective"), `fre.ts` | The consecutive count is already part of the fairness tier |
| 8 | `docs/11.3`, `shadow.ts` | Monday weeks against 7-day blocks from the first session |
| 9 | `docs/11.8` objective 8, `ame.ts` | Seeded tie against alphabetical pairing. D10 |

## 8. Parity and test quality

Parity: all five TypeScript parity suites pass inside `npx vitest run tests/domain`. Regenerating the Python fixtures reproduced `acr`, `competition` and `fre` byte for byte; `ame` did not (D11); `pi` prints to stdout and was not compared.

Mutation checks (each applied to a copy, never to the repo):

| # | Planted bug | `tests/domain` | `tests/personal` |
|---|---|---|---|
| M01 | Cutoff `>=` becomes `>` | Caught, by parity scenarios only | |
| M02 | Overrun set counts | Caught | |
| M03 | Correction ignored (first revision used) | **Survived** | Caught |
| M04 | Shadow prediction sees its own session | Caught | |
| M05 | Winners-split dropped | Caught | |
| M06 | Places filled from any lower tier | Caught | |
| M07 | Duplicate match id accepted by the fit | Caught | |
| M08 | Differential tie-break dropped | Caught | |
| M09 | Protection needs 3 bypasses | Caught | |
| M10 | Resting players earn expected starts | Caught | |
| M11 | Prediction ignores uncertainty | Caught | |
| M12 | Winning pair reunited without a reason | **Survived** | Caught |
| M13 | Reservation can start at or after expiry | **Survived** | **Survived** |
| M14 | Continuation for any past winner | Caught | |
| M15 | One skip per match in a batch start | Caught | |
| M16 | Interrupted set allowed to count | **Survived** | **Survived** (nearly equivalent: an interrupted set cannot receive a result) |
| M17 | Late arrival back-dated | Caught | |
| M18 | Override ignores the cutoff | Caught | |

Gaps:
- Reservation expiry has no test at all (M13).
- `tests/domain` alone does not notice an ignored correction (M03); the protection is in the app-level tests.
- Several FRE and AME rules are protected only by parity with the Python reference (M01, M09, M10, M15, M17). A shared misreading in both languages would pass. No direct test names the 38-minute boundary or the one-bypass rule.
- No test covers D1, D2 (app path), D3, D4, D7, D8 or D10. All 262 + 110 tests pass with those behaviours present.
- No test compares a stored prediction before and after a correction (D6).

## 9. Root causes

1. The engines were verified against each other, not against the app's event path. The app applies facts one event at a time at wall-clock times; the reference tests batch starts and propose at the release instant. D2 and D3 live in that gap.
2. The override path predates V2 and was not extended to V2 concepts (protection, winning pairs). D1, D5.
3. Flags are computed and stored but not carried into the organizer's text. D4.
4. The rating prior width is a registry default that was never compared with the spread it implies (61% of pairings worse than 80/20).

## 10. Not tested, and why

- Python reference test suite: `pytest` is not installed in the provided environment. I ran the reference rating on my scenarios and regenerated its fixtures instead.
- `tests/integration` (needs Postgres) and the full suite: excluded by instruction.
- `deleteSession` in the phone backend: read only; residue tested at replay level.
- Lab simulation and browser behaviour: other auditors.
- Side-preference constraints in matchmaking: no side data exists in the app.
- Matchmaking with real skill inputs (balance, challenge, information terms): the app supplies none. I checked that the optimiser's objective equals brute force with neutral skills and partner history only.
- Sparse or large rating fits; multistart; quadrature order 48 against 24.
- `v2Error` and engine-exception fallback paths: read only; I found no input that triggers them.

## 11. Proposed regression scenarios

1. Override excluding a protected waiting player: expect refusal, or a named stored exception (owner to choose).
2. Two `match.started` events at one timestamp with one player waiting: expect skips = 1.
3. Proposal one second after a release: same continuation result as at the release instant, whichever rule the owner picks.
4. 16 players / 3 courts: organizer text says the search was limited.
5. First proposal after a cold start with a counted clock: more than one assignment evaluated.
6. Two-court proposal: approving both halves in either order succeeds with the quartets shown.
7. Back-to-back windows 0 to 120 and 120 to 240: a set may start at minute 90.
8. Shadow report before and after a late correction of an earlier session: session-2 predictions unchanged.
9. Start at exactly the expiry instant: refused (kills M13).
10. Winner-flipping correction checked in `tests/domain` through `currentResult` (kills M03 there).
11. Four identical players over many seeds: all three pairings appear.
12. One 6-2 from the prior: assert the rematch prediction, so any change to sigma0 shows in a test.
13. `make_ame_vectors.py` run twice gives identical files.

## 12. Files in this folder

- Rating: `my_acr.py`, `acr_scenarios.py`, `acr_scenarios.json`, `run_my.py`, `run_ref.py`, `run_ts.ts`, `compare_acr.py`, `out_my.json`, `out_ref.json`, `out_ts.json`, `acr_compare_output.txt`, `acr_pi_extra.ts`, `acr_pi_extra_output.txt`, `acr_param_analysis.py`, `acr_param_analysis_output.txt`, `acr_param_analysis.json`
- Competition: `competition_probe.ts`, `competition_probe_output.txt`
- Rotation and matchmaking: `fre_ame_probe.ts`, `fre_ame_probe_output.txt`, `engine_v2_probe.ts`, `engine_v2_probe_output.txt`, `nondeterminism_probe.ts`, `nondeterminism_probe_output.txt`
- Tests: `vitest_domain_output.txt`, `mutation_run.py`, `mutation_run2.py`, `mutation_output.txt`, `mutation_output_personal.txt`, `mut/` (sandbox copies of `src`, `tests/domain`, `tests/personal`, `fixtures`; each file restored after its mutation)
