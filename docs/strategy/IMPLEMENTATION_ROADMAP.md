# Implementation roadmap after the strategic supplement

Date: 5 December 2026. Branch `v2-integration`. Supplements `docs/v2/REMEDIATION_ROADMAP.md`; it does not replace `docs/20` (release gates) or any locked rule.

Sources: `docs/strategy/source/` (strategic roadmap, PDF, Code prompt, Cowork lab prompt). Companion documents in this folder: `ACCEPTANCE_GATES.md`, `THREAT_MODEL.md`, `MIGRATION_PLAN.md`, `IDENTITY_AND_REGISTRATION_DESIGN.md`, `MULTI_COMMUNITY_ARCHITECTURE.md`, `PERFORMANCE_INDEX.md`, `LAB_FAILURE_REGISTER.md`, `TRACEABILITY.md`. Decisions: `architecture-decisions/006-strategic-roadmap.md`.

## Status words

- **Built**: code exists on the branch with passing tests.
- **Connected**: wired into the app's working path (possibly behind a switch).
- **Deployed**: in the live app (`main`, commit `24c382f`).
- **Proposed**: design or plan only.
- **Unverified**: exists but has not been exercised the way the claim would need.

## Where things stand (audited 5 December)

| Workstream | Item | Status | Evidence |
|---|---|---|---|
| 1 Engines | Fair Rotation V2 | Built, Connected behind a switch that is off; not Deployed | `src/domain/v2/fre.ts`, `advisor.ts`; parity and lifecycle tests; lab: 0 protected-priority violations in 200 runs |
| 1 | Adaptive Matchmaking V2 | Built, Connected with **no skill input**; not Deployed | `src/domain/v2/ame.ts`; 44 parity tests; lab: 0 winning pairs kept together in 200 runs |
| 1 | Competition (points, champion, publications) | Built, Connected; not Deployed | `src/domain/competition.ts`; lab recount equal in 400 runs |
| 1 | ACR rating candidate | Built, shadow only, hidden; **gate not passed** | `src/domain/v2/acr.ts`; 49 parity tests; lab failure F01, F02 |
| 1 | Official rating publication job, live estimate, SCI on screen | Proposed, blocked on the gate and owner approval | `docs/20`, ADR-005 |
| 1 | Performance Index | Built as an offline experimental metric; connected to nothing | `src/domain/v2/performance.ts`, `mmc_ref/performance.py`; 14 tests; `PERFORMANCE_INDEX.md` |
| 2 Lab | Engine simulation on a virtual clock (track B) | Built | `lab/`; 15 tests; runs in `lab/runs/2026-12-05-*` |
| 2 | Seed manifest, metrics, failure register, replay by seed | Built | `lab/run.ts`, `lab/report.ts`, `LAB_FAILURE_REGISTER.md` |
| 2 | Browser walkthrough of the isolated build (track A), current rotation | Built | `npm run audit:personal` (33 checks), `audit:account` (10), e2e (5) |
| 2 | Browser walkthrough with V2 switched on | Unverified in a browser; engine path is tested | For Cowork: `lab/README.md`, track A |
| 3 Identity | Google sign-in, profile claim, recovery | Proposed | `IDENTITY_AND_REGISTRATION_DESIGN.md` |
| 4 Registration | Capacity, waitlist, cancellation, check-in stays with the organizer | Proposed | same |
| 5 Feedback | Five-dimension optional feedback tied to evidence | Proposed | same |
| 6 Server | Server code (Hono, Postgres, roles organizer/viewer, atomic commands) | Built, never hosted; V2 on the server path Unverified | `src/server/`, 13 integration tests, `MIGRATION_PLAN.md` |
| 6 | Migration of the phone-held league to the server | Proposed | `MIGRATION_PLAN.md` |
| 7 Multi-community | Community scoping, four roles, per-community ratings | Proposed (league scoping exists for two roles) | `MULTI_COMMUNITY_ARCHITECTURE.md` |
| 7 | Subscriptions, billing | Not started, not to be built before approval | — |

## Order of work

Earlier items do not wait for later ones unless the "Needs" column says so. Nothing here deploys, publishes a rating or spends money.

| # | Work | Why now | Needs | Exit evidence |
|---|---|---|---|---|
| 1 | **Lab track A by Cowork**: browser walkthroughs of the isolated practice build, V2 on and off | Engine evidence exists; the screen path with V2 on has not been walked | Nothing (isolated) | Screenshots and findings added to the failure register |
| 2 | **Rating calibration (F01, F02)**: add day-to-day variation to the candidate, compare on recorded lab histories, then held-out and the 12/52-week benchmarks | The candidate is overconfident and loses to simple Elo in weeks 2 to 4 | Parameter change is experimental (docs/13); promotion needs owner approval | Log loss at or below both Elo comparators on held-out seeds; calibration within tolerance; gate in `docs/20` |
| 3 | **Fairness tail (F03)**: explain every two-set gap against an oracle; change the choice at the last feasible start if a fairer one existed | One session in fourteen shows a two-set gap among full-window players | Rule change inside FRE needs an ADR | Gap of two only where the oracle shows no alternative |
| 4 | **Variety with a small waiting pool (F04)**: design options and measure them in the lab | Nearly half of sets send the same group straight back on | Owner decision on whether a short hold is acceptable (D36) | Same-group share reduced without losing completed sets |
| 5 | **Owner decision on member accounts (D32)** and gate order (D33) | Identity, registration and feedback all write data as signed-in members; the locked rule says public read-only | Owner | ADR-006 accepted or amended |
| 6 | **Server readiness on staging**: host choice, V2 parity on the server path, import of a phone league copy, backups and restore drill | Sign-in and registration cannot exist on a phone-only app | Hosting and budget approval (D12 in ADR-003, D37) | `MIGRATION_PLAN.md` stages 1 to 3 pass on a copy |
| 7 | **Community scoping and roles** (member, scorekeeper, platform owner) with cross-community denial tests | Must exist before any member or outside organizer signs in | 5, 6 | Access-control test matrix green |
| 8 | **Google sign-in and profile claims** | Phase 03 | 5, 6, 7 | Claim lifecycle and access tests; no name-only linking |
| 9 | **Self-service registration** | Phase 04 | 8; capacity and cancellation decisions (D38) | Race test: no overselling; registration creates no attendance |
| 10 | **Feedback loop** | Phase 05 | 8 (or paper first, D39) | Feedback linked to evidence; nothing feeds rating or points |
| 11 | **Cutover of MMC data to the server** | Phase 06 | Owner approval of the cutover itself | Parity fingerprint before and after; rollback rehearsed |
| 12 | **Second community pilot, pricing experiments** | Phases 07 and 08 | Core validation; owner approval | Tenant isolation proven with a real second organizer |
| — | **Official rating release** | Separate track | Gate 4 in `docs/20`, owner approval | Never before the gate |

Merging `v2-integration` to the live app, switching V2 on for a real session, and deleting old backup versions remain separate owner decisions (D30, D31).

## What the lab found (summary)

Held-out set, 100 seeds per engine, four sessions each, 16 aliases plus two entrants, three courts, four hours; development set in brackets. Full tables: `lab/runs/2026-12-05-heldout/REPORT.md` and `lab/runs/2026-12-05-dev/REPORT.md`.

| Question | V2 (switch on) | Live rotation today |
|---|---|---|
| Runs with a hard-invariant failure | 0 of 100 (0 of 100) | 0 of 100 (0 of 100) |
| Sets completed per session | 15.4 (15.5) | 15.6 (15.5) |
| Sets interrupted per session | 0.50 (0.51) | 2.70 (2.72) |
| Largest gap in sets started among full-window players, worst session | 1.29 (1.22) | 2.08 (2.13) |
| Gap in court minutes among full-window players | 37 min (37) | 57 min (57) |
| Protected players passed over without a reason, per run | 0 (0) | 11.1 (9.8); the live rotation has no such rule |
| Court use, booked time | 87.1% (87.2%) | 92.9% (93.0%) |
| Free court-minutes inside the last-start cutoff, per session | 58 (57) | 9 (9) |
| Sets where the same group went straight back on | 45.7% (44.5%) | 38.4% (36.6%) |
| Blowouts (6-0, 6-1) | 35.6% (37.6%) | 35.5% (35.4%) |

Rating candidate in shadow, weeks 2 to 4, V2 arm: log loss 0.661 (0.646) against 0.635 (0.627) for score-aware Elo and 0.643 (0.636) for winner-only Elo; a coin flip is 0.693. Rank agreement with hidden skill rises from 0.53 after week 1 to 0.74 after week 4. The largest rating change after one session averages 0.92 and reached 2.3.

These are results on synthetic players. They say how the engines behave, not how accurate a rating is for real people.

## Not done in this round

- No browser walkthrough with V2 switched on.
- Lab track B does not simulate: two organizer devices, lost connectivity, stale suggestions, court loss, coaching sets, player swaps or pair choice, session deletion. The app has tests for most of these; the lab does not add evidence.
- No charts. The report is tables; chart data is in `metrics.csv` and `summary.json`.
- The static-network comparator of the Python benchmark is not ported to the lab; Elo comparators are.
- The roster was not copied: the lab uses 16 aliases, the size of the real roster, and no real identifier.
- Nothing in workstreams 3 to 7 is implemented; they are designs with open owner decisions.
