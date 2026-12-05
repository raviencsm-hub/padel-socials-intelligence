# 10 | Decision register

Status: LOCKED = explicitly agreed or core agreed constitution; DEFAULT = recommended policy pending field testing/owner override within constitution; EXPERIMENTAL = not validated production coefficient; OPEN = resolve in architecture/pilot. Updated 2026-11-29.

| ID | Status | Decision |
|---|---|---|
| D01 | LOCKED | Every entrant 1.00 neutral relative skill; may rise/fall; no organizer seeding. |
| D02 | LOCKED | One point per ranked win; official session champion total victories; period wins separate from skill. |
| D03 | LOCKED | Assisted mode, organizer approves assignment. |
| D04 | LOCKED | Winners receive continuation preference only at fairness tie. |
| D05 | LOCKED | Split prior winning partners where feasible; prefer loser splits; dynamic challenge, not court privileges. |
| D06 | LOCKED | Asynchronous courts; fair opportunities despite different arrival/departure; eligibility first. |
| D07 | LOCKED | Score-aware doubles relative rating; partner/opponent strength, uncertainty, historical/indirect updates; no arbitrary transitive bonus. |
| D08 | LOCKED | Milestones/XP independent of skill, future feature. |
| D09 | LOCKED | Public read-only; restricted authenticated controls; reproducible audited results. |
| D10 | DEFAULT | Official skill publish at close; internal provisional and separate session challenge index. |
| D11 | DEFAULT | One set, one advantage chance then golden point, tiebreak 7 win by 2; hard court cutoff unless authorized extension. |
| D12 | DEFAULT | Total wins, win%, avg game differential, opposition, shared tie; monthly performance >=12 sets / 3 sessions. |
| D13 | DEFAULT | Provisional 0–9, developing 10–24, established >=25 plus diversity and uncertainty. |
| D14 | DEFAULT | 48-hour ordinary dispute window, verified late corrections allowed. |
| D15 | DEFAULT | Owner/organizer/scorekeeper/viewer; optional unlisted and truly private visibility. |
| D16 | DEFAULT | Coaching unranked, organizer approval, never displaces fair ranked match. |
| D17 | EXPERIMENTAL | V2 exact score likelihood + match random effect, sigma0=.50, tau=.05, sigma_match=.25; legacy lambda=.35 comparator only; no double time decay. |
| D18 | EXPERIMENTAL | SCI bounded alpha=.50 and cap=.30; legacy residual comparator; weights 30/25/20/10/10/5; target calibration 10–15%. |
| D19 | EXPERIMENTAL | Fairness buckets 0.25 starts and 5 minutes; two skipped feasible dispatches protected; avoid three consecutive matches. |
| D20 | EXPERIMENTAL | Cutoff duration estimator, optional 2–3 minute rotation window, target competitive probabilities 35–65%. |
| D21 | OPEN | Posterior uncertainty/prediction calibration, information rank/confidence threshold and dynamic vs static release choice; candidate equations specified in 11. |
| D22 | OPEN | Full constrained multi-court optimizer, measurable matchmaking target and fairness thresholds under scarcity. |
| D23 | OPEN | Actual venue durations/turnover, rest requests, season dates, initial roster and court booking policies. |
| D24 | OPEN | Brand/visual assets, privacy/consent, hosting budget, backup RPO/RTO, production owner and authentication provider. |
| D25 | OPEN | Pilot data and participant feedback; no evidence yet of real-world accuracy. |
| D26 | DEFAULT | Prelaunch pilot separate; official launch all entrants 1.00; only shared parameter calibration transfers. |
| D27 | DEFAULT | Freeze pre-match intelligence; publish competition independent of rating. |
| D28 | EXPERIMENTAL | Exact optimizer priority and candidate information gain per 11; benchmark before release. |
| D29 | OPEN | Privacy/consent, owner budget, launch date, real pilot, deployment provider approval. |
| D30 | OPEN | V2 integration (ADR-005): promotion of branch `v2-integration` to the live app; first real session with V2 switched on; matchmaking runs without skill input until ACR release; app search limits 20,000 exact / 300 ms. **5 Dec 2026: owner approved the merge; `main` fast-forwarded to `3edc875` and published, V2 rotation left off. Still open: first real session with V2 on.** |
| D31 | OPEN | Delete-session function (ADR-005 no. 15): built with a visible deletion record, a required reason for played sessions, and no deletion of played sessions in an official season. Owner to confirm these limits. | Owner |
| D32 | OPEN | Member accounts (ADR-006 no. 1): allow approved, signed-in members to write their own claim, registration and feedback, as an extension of "public read-only". | Owner |
| D33 | OPEN | Gate order (ADR-006 no. 2): bring accounts and registration before official launch, or keep them after it as `docs/20` Gate 5 says. | Owner |
| D34 | OPEN | Scorekeeper scope: scores only (`docs/19`) or also attendance and match approval (roadmap matrix). | Owner |
| D35 | OPEN | Platform-owner access to a community's records: standing, or time-limited with a stated purpose and a log. | Owner |
| D36 | OPEN | Lab findings F03 to F05: accept the end-of-session cutoff idle and same-group repetition, or allow options such as a short hold or a shorter last set. **5 Dec 2026: owner approved a lab-only test of a shorter last set; no app change until the result is reviewed.** | Owner |
| D37 | OPEN | Server staging: provider, region, budget, backups; use of a copy of real league data for the migration dry run. | Owner |
| D38 | OPEN | Registration rules: capacity default, waitlist, cancellation cut-off, walk-ins, who sends reminders. | Owner |
| D39 | OPEN | Feedback: anonymous or named, minimum count before averages show, paper first or in the app. | Owner |
| D40 | EXPERIMENTAL | Performance Index (`docs/strategy/PERFORMANCE_INDEX.md`): offline candidate only; whether and when it is ever shown, and the minimum sample. | Owner |
| D41 | OPEN | Rating calibration (lab F01, F02): approve work on a day-to-day variation term; any parameter or model change stays shadow-only until the gate. **5 Dec 2026: owner approved the calibration work, shadow-only.** | Owner |

Locked changes require explicit owner approval. Defaults may be configured within constitution. Experimental values require benchmark and versioning. Open items must be resolved at relevant gate.
