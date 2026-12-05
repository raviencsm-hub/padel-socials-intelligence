# Independent audit: Monday Morning Crew V2 engines, simulation lab and app

5 December 2026. Code audited: branch `v2-integration` at commit `5018136` (application code identical to `3edc875`, which is also what the live app runs since today's merge). Engine versions: rating candidate `acr-ts-2.0-candidate.1` (sigma0 0.5, tau 0.05, sigmaMatch 0.25), Performance Index `pi-candidate-0.1`, lab generator `lab-generator-1.0`, app matchmaking limits 20,000 exact / 300 ms.

Nothing in this audit touched the live app, real league data or the account backup. No rating was published, nothing was deployed and no code or rule was changed. Every finding below is a report, not a fix.

## 1. Verdict

- **Points, standings and the rating arithmetic are correct.** Three independent recounts (24,819 simulated sets, three generated seasons with corrections, and a four-hour session run by hand in the browser with 696 comparisons) found no counting error.
- **The live app has six defects that the earlier tests missed.** They were confirmed on the rotation your players use today. The most serious for courtside use: the app refuses every action while the phone is offline, although all data is on the phone.
- **The new rotation (V2) is not ready for a real trial.** It has one high-severity defect (a page reload quietly switches its time rules off) and several medium ones that make the app behave differently from the simulation.
- **The rating candidate is overconfident, as reported, and the cause is now clearer.** Two settings, not one, are wrong for the simulated players. It must stay hidden.
- **The lab report flattered three figures and had two root causes wrong or incomplete.** All five reported problems do reproduce.

## 2. How independent this audit is

Three separate auditors worked from the code and the specifications, without access to the builder's reasoning or conclusions. Each wrote its own scripts and recounts. They are, however, the same underlying AI system that built the platform, so this is weaker than an audit by a person or a different tool. The builder then confirmed five of the findings directly in the source code (marked "confirmed in code" below). The rest rests on the auditors' scripts and outputs, which are saved beside this report and can be rerun.

| Audit | Method | Detailed findings |
|---|---|---|
| Simulation lab | Reran all 460 lab runs; recounted every set from raw event traces with separate Python code; own Elo baselines; 8 stress scenarios of 8 sessions (640 sessions each) | `lab/FINDINGS.md` |
| Application | Local build, phone-sized Chromium, simulated clock 09:30 to 14:05; 4 courts, 17 invented players, 22 sets; own ledger; shorter run and a confirmation run on the live rotation | `app/FINDINGS.md` |
| Maths and rules | Rating re-implemented from `docs/11` before reading the code; adversarial event sequences; brute-force optimiser comparison; 18 planted bugs against the test suite | `math/FINDINGS.md` |

## 3. Reported lab findings: reproduced or not

| Reported finding | Reported | Independent recount | Result |
|---|---|---|---|
| Lab is deterministic | digests committed | 460 of 460 digests identical | Reproduced |
| Hard rule violations | 0 | 0 in 24,819 finalized sets | Reproduced |
| Rating worse than score Elo (held-out, log loss) | 0.661 against 0.635 | 0.662 against 0.635 | Reproduced |
| Rating overconfident (top bin) | 94% predicted, 88% / 79% observed | 86.8% / 78.3% | Reproduced |
| Cause: day-to-day variation missing from the model | stated as the cause | second cause found: starting uncertainty is too wide | Partly reproduced |
| Large first-session rating moves | mean of run maxima 0.92, max 2.3 | 0.913, 2.314; about 1.75 times too spread; 31% wrong sign | Reproduced |
| Two-set gap in playing time on V2 | 32 of 400 sessions | 32 | Reproduced; stated cause not confirmed |
| Same group plays again | 45.7% V2, 38.4% live rotation | identical | Reproduced; stated cause (too few players) **not reproduced** |
| Unused court time at the end on V2 | 58 court-minutes; court use 87% against 93% | 58.2; 87.1% against 92.9% | Reproduced; the 93% is misleading (section 5) |
| Blowout sets | 36% | 35.8% / 35.6% | Reproduced |
| Performance Index flags | 9.8%, correlation 0.60 | 10.0%, 0.60 | Reproduced |
| Shared session title | 2 to 4.5% | 2.8 to 3.8% only after two tie-breaks; 44 to 51% on wins alone | Misleading as worded |
| "No avoidable idle time on V2" | 0.0 | 4.4 court-minutes per session; 23 with many early leavers | **Not reproduced** |
| "Held-out seeds were run once" | once | at least two executions; no tuning found | Not accurate, harmless |

![Engine comparison on fairness and court use](report/img/01_engine_comparison.png)

![Rating candidate against Elo baselines by week](report/img/04_logloss_by_week.png)

![Calibration of the rating candidate and score Elo](report/img/05_calibration.png)

![First-session rating movements](report/img/06_first_session_moves.png)

## 4. Prioritized failure register

Priority: **P0** affects the live app now. **P1** must be fixed before any real session with V2 on. **P2** must be fixed before any rating is shown or the official launch. **P3** improves the lab or the documents. "Legacy" is the rotation the live app uses.

### P0: in the live app today

| ID | Failure | Evidence | Class |
|---|---|---|---|
| A01 | **Offline, every action is refused.** "You are offline. This change was not sent." No banner, nothing queued, nothing recorded after reconnecting. The data lives on the phone, so there is no reason to refuse. | Tested on legacy and V2; confirmed in code (`src/web/api.ts:76`) | Defect |
| A02 | **A double tap on Reserve starts the set.** The Start button appears where Reserve was. | Tested on legacy and V2 | Defect (interaction) |
| A03 | **A second correction of the same set is refused** ("request key was already used") until the match is selected again. | Tested on legacy and V2 | Defect |
| A04 | **Player page overflows sideways.** A long correction reason does not wrap; the page reached 843 px on a 390 px screen and the tab bar left the screen. | Tested on legacy and V2 | Defect (layout) |
| A05 | **Refusals look like successes.** Same colour, style and duration as a confirmation. | Tested on legacy and V2 | Defect (UX) |
| A06 | **Scores on the player page are shown from team A's side**, giving "Won 5–7" and "Lost 6–3" for team B players. | Tested on legacy and V2 | Defect (display) |
| A07 | **An organizer override when reserving a court is not checked against players who are owed a game.** Two owed players reached 3 skips and 60 minutes with 0 sets while four others started a third. The warning does not mention it. The locked rule says overrides must respect protected fairness. | Reproduced with V2 rules; confirmed in code (`src/domain/decide.ts`, protection is consulted only for swaps); not run on legacy | Rule breach; needs an owner decision (section 8) |

### P1: before a real session with V2 on

| ID | Failure | Evidence | Class |
|---|---|---|---|
| B01 | **Reloading the page with V2 on silently adds a "simple time rules" version.** The 2-minute hold stops timing out, the 38-minute cutoff turns into a warning, and the Rules screen contradicts itself. | Tested; confirmed in code (`src/web/local/backend.ts:60-68`, a load-time migration that does not exempt V2) | Defect, high |
| B02 | **The V2 suggestion changes after a reload or between two tabs with nothing changed.** 2 different proposals in 15 identical calls at 20 players / 4 courts. The first proposal after start-up evaluated a single candidate because the 300 ms budget starts before set-up work. | Tested in the browser and in the engine | Defect |
| B03 | **"Winners stay on" applies only if the suggestion is computed in the exact millisecond the court is released.** The simulation does that every time (200 of 200); one second later it is chance (95 of 200). A live organizer always asks later. | Tested; confirmed in code (`src/domain/v2/ame.ts:333`) | Lab and app differ; "immediate turnover" needs a definition (section 8) |
| B04 | **Two courts started at the same moment count as two bypasses**, so a waiting player is protected after one round, not two (`docs/12.1` says one). | Tested | Defect, favours the waiting player |
| B05 | **When the search is cut short the organizer is told nothing.** From 13 players on 3 courts the exact search is replaced by a bounded one; the flag is stored but never shown (`docs/11.8` says disclose). | Tested | Missing disclosure |
| B06 | **The V2 cutoff is a fixed 38, not connected to the rules setting.** Changing the setting would make proposals and acceptance disagree. | Confirmed in code (`src/domain/v2/fre.ts:43`, `engine.ts:319`) | Latent defect |
| B07 | A joint two-court proposal is re-solved after the first approval and can name a different four. | Tested | Defect, low |
| B08 | A booking entered as two back-to-back windows triggers the cutoff 38 minutes before the first window ends. | Tested | Defect, low |
| B09 | Override keeps a winning pair together without recording that it did. | Tested | Audit trail gap |
| B10 | Misleading wording: Rules page still describes the old picking rule; a withdrawn court is described as "outside its booking"; a player left out because of a planned departure is not explained; trades between running courts are offered but were always refused. | Tested | UX |

### P2: before any rating is shown

| ID | Failure | Evidence | Class |
|---|---|---|---|
| C01 | **Rating overconfidence.** Calibration slope 0.52 (1.0 is perfect). It picks winners as often as Elo; only its stated confidence is wrong. | Recount, own baselines | Parameter defect (section 6) |
| C02 | **First-session moves too large.** One 6–2 set between equal players gives 1.18 and 0.85. | Worked example and recount | Same cause |
| C03 | **"Frozen" shadow predictions are recomputed from corrected history.** One late correction changed a session's log loss from 1.056 to 1.667. | Tested | Defect (shadow only) |
| C04 | A prediction is still returned when the uncertainty matrix is invalid. | Tested | Defect, low |
| C05 | Session title: on wins alone 44 to 51% of simulated sessions end tied; tie-breaks then favour the tied player with **fewer** sets in 28% of sessions. | Recount | Needs an owner decision (section 8) |

### P3: the lab and the documents

| ID | Failure | Class |
|---|---|---|
| D01 | "Avoidable idle" counted only players V2 itself calls assignable. | Metric circular |
| D02 | Court use for the live rotation counted sets cut off at the end. On finished sets: 84.9% legacy, 83.9% V2. | Metric flatters legacy |
| D03 | Calibration tables include session 1, where every prediction is 50%. | Metric flatters the rating |
| D04 | Fairness gap leaves out anyone who rested (6.8 of 15.3 attendees remain). | Metric understated |
| D05 | The lab runner swallows refused commands without a trace. | Harness |
| D06 | The lab's search budget never trips; in real time 11 to 16% of V2 runs had a suggestion over 300 ms, which the app would cut short. | Lab shows the search at its best |
| D07 | Failure register F04 cause ("about 15 for 12 places") is wrong; F01 cause is incomplete. | Register |
| D08 | Nine contradictions between documents and code (`math/FINDINGS.md` section 7), including the parameter registry (1500 ms against 300 ms). | Documents |
| D09 | Tests: of 18 planted bugs, 16 were caught. Reservation expiry has no test. No test covers A07, B02 to B04, B07, B08. | Test gaps |

## 5. What is an operational limit and what is a defect

| Observation | Finding | Class |
|---|---|---|
| Courts empty in the last 38 minutes on V2 | Cutoffs from 20 to 38 minutes all finish about 15.4 to 15.5 sets per session. A shorter cutoff only turns idle time into unfinished sets. | **Operational.** The time can only be used by something other than a full ranked set. |
| V2 looks 6 points worse on court use | The gap is 1 point once unfinished sets are excluded. | Metric artefact |
| Same group plays again on V2 | With 12 to 14 attending, both rotations repeat 40 to 70% (only two wait). With 20 attending the live rotation falls to 6% and V2 stays at 36 to 40%. Players who come off together share a fairness tier and return as a block. | **Algorithmic consequence of "fairness before quality"**, not a bug. Changing it is an owner decision. |
| Two-set gap on V2 | Not removed by a shorter cutoff. Variable set length is the likely cause. | Cause not established; needs an oracle comparison |
| Player with fewer sets left out (8 of 22 assignments in the browser run) | Most are explained by V2 counting time present (late arrivals, rest) or a planned departure. The screen does not say so. | Mostly correct behaviour, poorly explained |
| Small roster, a court cannot be filled | 159 court-minutes idle per session with 10 or 11 attending; both rotations the same. | Operational |

![Idle court time over the session](report/img/02_idle_over_session.png)

![Cutoff experiment](report/img/08_cutoff_experiment.png)

![Repetition by attendance](report/img/03_repetition_by_attendance.png)

![Eight-session trends](report/img/07_eight_session_trends.png)

Over eight sessions, fairness, idle time and within-session repetition stay flat. Rating overconfidence persists (slope 0.56 to 0.73). Only season-long partner repetition grows, to 79% (V2) and 88% (legacy) by session 8; with 18 players that is arithmetic.

## 6. Root causes

**Rating overconfidence and large early moves (C01, C02).** Two settings, both in `src/domain/v2/acr.ts:37-39`. The starting uncertainty (sigma0 0.5) is wider than the spread of the simulated players (0.35), so one set gets 67% of the weight against the starting value. The match-noise setting (0.25) is below the noise actually present, and one day's sets are treated as independent evidence. The lab's own experiment changed only the second setting.

| Settings | Log loss, held-out | Calibration slope | Largest first move |
|---|---|---|---|
| Current | 0.668 | 0.52 | 0.91 |
| sigma0 0.35 | 0.645 | 0.66 | 0.58 |
| sigmaMatch 0.6 | 0.641 | 0.72 | 0.79 |
| Both | 0.634 | 0.95 | 0.47 |
| Score Elo | 0.638 | 1.02 | |

These values fit the made-up players only. They are not a recommendation for real players and nothing was changed.

**Reload defect (B01).** A migration written for leagues that predate the simple time rules runs on every load and treats any season whose latest rules are not in "warn" mode as old. V2 uses "block" mode, so it is converted.

**Offline refusal (A01).** One shared check refuses any command when the browser reports it is offline. It was written for the server version and also runs in the on-device version, which needs no network.

**Unstable suggestion (B02, B05).** The search has a wall-clock budget. What it finds depends on how fast the device is at that moment, and the clock starts before one-off set-up work.

**Winners stay on (B03).** The rule is implemented as "released at exactly this instant". The simulation dispatches at that instant; a person never does.

**Group repetition.** Fairness tiers are coarse (a quarter of a match, 5 minutes) and variety ranks fourth among the matchmaker's aims, so cohorts move through the queue together.

## 7. Application test and user experience

The four-hour session covered check-in, late arrivals, rest and return, early departure, a new player mid-session, two courts free at once, approval, override, swaps, three interrupted sets, corrections including a winner flip, a withdrawn court, the cutoff, close, reopen, a void, delete-session safeguards, reload, two tabs and offline. No page errors. No per-player skill rating is displayed anywhere.

Recount: points, ranks, win rates, sets and court minutes matched the independent ledger in 692 of 696 comparisons. The four differences are waiting minutes for players held on a reservation (a definition difference, not traced in the code).

| Action | Taps |
|---|---|
| Check a player in | 2 (1 with "Check in all") |
| Approve a match | 2 |
| Enter a score | 3 |
| Override | 4 plus a typed reason |
| Correct a score | about 11, and it leaves the live screen |

![Offline: a rest is refused, no banner](report/img/legacy-confirm-d06-offline-rest-refused.jpg)

![Before the double tap on Reserve](report/img/legacy-confirm-d05-before-double-tap.jpg)

![After the double tap: the set has started](report/img/legacy-confirm-d05-after-double-tap.jpg)

![Player page wider than the screen](report/img/legacy-confirm-d03-player-page-viewport.jpg)

![Second correction of the same set refused](report/img/legacy-confirm-d04-second-correction-same-set.jpg)

![V2: hold shows its 2-minute limit before reload](report/img/probe-v2-hold-timed-before-reload.jpg)

![V2: the same hold is untimed after reload](report/img/probe-v2-hold-not-timed-after-reload.jpg)

![V2: first suggestion](report/img/v2-13-now-first-suggestion.jpg)

![V2: the "why" explanation](report/img/v2-14-now-first-suggestion-why.jpg)

![V2: two courts free at once](report/img/v2-22-now-two-courts-free-at-once.jpg)

![Override sheet with reason](report/img/v2-27-override-sheet-filled.jpg)

![Waiting queue with V2](report/img/v2-21-players-waiting-queue-v2.jpg)

Full-page captures show the fixed bars in the middle of the image; that is a capture artefact. All 127 screenshots are in `app/screenshots/`.

UX recommendations, in order:

1. Record locally when offline, or show a permanent offline banner (A01).
2. Make refusals look different from confirmations and keep them until dismissed (A05).
3. Ignore a second tap on Reserve for a moment, or separate the two buttons (A02).
4. Put "Correct" on each row of "Finished today" (11 taps today).
5. Say on the suggestion card why a player with fewer sets is not in it, and why a court is idle (B10).
6. At the last possible start, say that it is the last and how many players will not play again.
7. Raise small tap targets (player names 20 px high, Rules radio buttons 24 px) to about 44 px.
8. Fix the score orientation and the sideways overflow on player pages (A04, A06).
9. Replace jargon on the player page ("Opportunity credit", "Rank-eligible minutes").

## 8. Decisions for the owner

| # | Question | Why it is yours |
|---|---|---|
| 1 | May an organizer override leave out players who are owed a game, with a warning, or must it be refused? | Locked rule against ADR-005 no. 12 (swaps warn only) and the code (A07) |
| 2 | What does "immediate turnover" mean for winners staying on: the instant of release, or until that court's next match is approved? | Locked rule wording; the app and the simulation currently differ (B03) |
| 3 | Session title when players are level on wins: shared, or tie-breaks? If tie-breaks, should win rate favour the player with fewer sets? | Locked rule "champion = total victories" against the tie order in `docs/05` and `docs/11` (C05) |
| 4 | Accept V2's group repetition as the price of strict fairness, or allow variety among players with nearly equal waits? | Follows from "fairness before quality" |
| 5 | Use the last 38 minutes for a short or unranked format, or accept the idle time? | Shortening the cutoff does not help (section 5); this replaces the "shorter last set" test approved on 5 December |
| 6 | Should a cut-short search be disclosed to the organizer? | `docs/11.8` says yes; the app does not (B05) |

## 9. Regression test scenarios

1. On-device mode offline: check-in, rest and score are recorded, or a banner is visible and nothing looks accepted.
2. Double tap on Reserve: court reserved, not started.
3. Two corrections of the same set in one visit both succeed.
4. Player page with a 200-character correction reason: page width equals the screen, tab bar visible.
5. Player page rows show the player's own games first; a team B winner reads "Won 7–5".
6. A refusal is visually distinct from a confirmation and persists.
7. V2 on, reserve, reload: rule version count unchanged, hold still expires, Rules text unchanged.
8. Same stored state loaded twice and in two tabs: identical V2 suggestion, including the first call after start-up.
9. Override that would leave out a protected player: refused or explicitly warned and logged, per decision 1.
10. Two courts started at the same timestamp: one bypass counted.
11. Winners stay on when the proposal is made 1 second, 30 seconds and 2 minutes after release, per decision 2.
12. Rule change of the cutoff to another value: proposals and acceptance agree.
13. Search cut short: organizer sees a notice.
14. Reservation expiry at exactly 2 minutes: start refused, no fairness debit (no test exists today).
15. Frozen prediction: a later correction of an earlier set does not change a stored pre-match prediction.
16. Full-session recount: independent ledger equals standings, player pages and CSV exports, with an interrupted set, a void and a winner flip after reopen.
17. Lab: avoidable idle counted over everyone present; court use on finished sets; calibration without session 1; refused commands counted.

## 10. Recommended remediation plan

Nothing here has been started. Each step that changes the live app needs your approval to deploy.

1. **Live app (A01 to A06).** Small, contained fixes with the regression tests above. A01 first: it is the one that can lose a morning's scores at a venue with poor signal. Until then: keep the phone online, tap Reserve once, and re-select a match before correcting it a second time.
2. **Decisions 1 to 3** in section 8, since A07, B03 and C05 depend on them.
3. **V2 before any trial (B01 to B10).** B01 and B02 first. Then repeat the browser session with V2 on, including reload and two tabs.
4. **Rating (C01 to C04), shadow only.** Fix frozen predictions. Treat the two settings as a calibration question for real pilot results, not for the simulation.
5. **Lab (D01 to D07).** Correct the metrics, make the lab dispatch a few seconds after release as a person would, use the app's real search budget, add court loss and unannounced departures, and reissue the lab report and failure register.
6. **Tests and documents (D08, D09).** Add the missing tests; record the contradictions as ADRs.

## 11. Tests that could not be performed

| Not tested | Why |
|---|---|
| Real iPhone or Android device, real four-hour run | Only phone emulation in Chromium with a simulated clock was available |
| Server version, public link, several organizers, account backup and restore | Out of bounds for this audit (no external services, no production data) |
| Court lost mid-session, unannounced departures, no-shows, an organizer who declines suggestions, in the simulation | The lab's season runner does not support them; a replacement was not written |
| Wall-clock against tick search budget, effect on who plays | Needs the same replacement |
| Optimal-schedule (oracle) comparison for the two-set gap | Not built |
| A07 on the legacy rotation; start after a reservation from another tab, court-withdrawal wording and cross-court trades on legacy | Not run |
| A successful trade between running courts, a completed relocation, venue extra time, coach sets, a multi-session season in the browser | No feasible case arose or time ran out |
| Python reference test suite under pytest; database-backed tests | pytest not installed in the audit environment; database tests excluded to avoid interfering with parallel runs |
| Delete-session in the phone backend, engine-failure fallback paths | Read, not run, by the maths audit; delete-session safeguards were exercised in the browser |
| Matchmaking with real skill inputs | The app supplies none until a rating is approved |
| Screen readers, contrast measurement, other screen widths | Not attempted |
| Recount of the "ideal" diagnostic lab run | Digests reproduced only |

## 12. Files

- `AUDIT_REPORT.md` (this report), `report/` (page and images)
- `lab/FINDINGS.md`, `lab/scripts/`, `lab/charts/` (8 charts with CSVs), `lab/tables/`; raw reruns (about 550 MB) are kept out of the repository and can be regenerated with the commands in the findings
- `app/FINDINGS.md`, Playwright scripts, ledgers (`ledger-*.json`, `.csv`), `exports-v2/`, `screenshots/`
- `math/FINDINGS.md`, scripts and outputs
