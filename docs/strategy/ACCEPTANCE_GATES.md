# Acceptance gates for the strategic roadmap phases

Date: 5 December 2026 · Branch `v2-integration`.
`docs/20-release-acceptance-criteria.md` remains the controlling release gate. The gates below are **Proposed** phase checkpoints that feed it; they do not replace or relax it. No gate has been passed by this document.

**Two kinds of criteria, never mixed**

- **Hard invariants**: must be zero. One violation fails the gate.
- **Calibration targets**: numbers to be confirmed by evidence. Where a number appears it is a *candidate* quoted from the cited document, not an approved threshold.

## Hard invariants (apply to every phase)

Source: `docs/20` Gate 2 and roadmap §05.

| # | Invariant (count must be 0) | Existing proof | Status |
|---|---|---|---|
| H1 | Player or court in two active assignments | `tests/integration/api.test.ts` ("exactly one succeeds", "no player or court can be in two assignments"); domain tests | Built |
| H2 | Assignment of an unavailable player | `tests/personal/lifecycle.test.ts`, `lifecycle-v2.test.ts` | Built |
| H3 | Invalid finalized score | `tests/domain/boundaries-coach-standings.test.ts`; `backend.test.ts` (`invalid_score`) | Deployed |
| H4 | Duplicate points or duplicate result | `api.test.ts` ("retried … one result"); `tests/domain/competition.test.ts` | Built |
| H5 | Assignment without organizer approval | No auto-assign command exists (`src/domain/decide.ts`) | Built by absence |
| H6 | Unauthorized or cross-tenant write | `api.test.ts` authorization block (2 tests) | Built; per-route coverage Proposed |
| H7 | Manual rating or points change | No such command or route | Built by absence; inventory test Proposed |
| H8 | Silent deletion of results | `tests/personal/delete-session.test.ts` | Built (branch) |
| H9 | Start after the booking cutoff (V2 rule) | `tests/personal/lifecycle-v2.test.ts` | Built (branch, V2 off by default) |
| H10 | Unversioned rule or algorithm change | `ruleVersions` on season; parity fixtures | Built; rating run manifest Proposed |
| H11 | Synthetic or lab data in production | `npm run check:isolation` (11); restore refuses demo data (`cleanup.test.ts`) | Deployed for demo data; lab marker Proposed |
| H12 | Avoidable protected-priority bypass | Reference: `test_fre.BucketsAndProtection`; port parity fixtures | Built; rate in lab runs Unverified |
| H13 | Rating shown before approval | `tests/personal/public-view.test.ts` deny-list | Built |

## Phase gates

### 01 · Simulation

| | |
|---|---|
| Exit evidence | Seed manifest; engine versions and commit recorded; ≥100 four-week runs with event traces; held-out seeds reserved and untouched; production fingerprint equal before and after |
| Hard | H1–H5, H8–H13 counted per run and reported; lab storage separate from the live key |
| Targets (candidates, `docs/20` Gate 3) | usable utilization ≥90% (also report booked); start spread ≤1 when feasible; ≥95% immediate winning-pair split when feasible; ≥70% of sets predicted 35–65% (aspirational, against a feasible oracle); P95 recommendation <2 s. Report actual values; a miss is a finding, not a failure to hide. |
| Must also state | Which engine was active (legacy or V2); that AME runs without skills in the app; that 4 weeks does not replace the 12- and 52-week benchmarks |
| Approves | Owner reviews the lab report |
| Status | Proposed |

### 02 · Failure analysis

| | |
|---|---|
| Exit evidence | Failure register (id, severity, seed, events, expected/observed, root cause, fix, regression test, retest); pre-fix outputs preserved; before/after on identical seeds; then one run on held-out seeds |
| Hard | Every integrity/safety failure closed with a regression test, or explicitly accepted by the owner. No tuning on held-out seeds. No locked rule changed. |
| Targets | None new. Report adverse effects on fairness for every fix. |
| Approves | Owner |
| Status | Proposed |

### 03 · Identity

| | |
|---|---|
| Entry | Owner decision + ADR on member accounts (extends "public read-only"); server hosted on staging |
| Exit evidence | Tests listed in `IDENTITY_AND_REGISTRATION_DESIGN.md` §A6 green; threat rows C1–C6, C9, C11–C12, C17 covered; privacy notice approved |
| Hard | H6, H7, H13; zero member privileges for pending/rejected/revoked; zero automatic links by name; zero duplicate players created by a claim |
| Approves | Owner (also: storing Google email/name/photo is personal data) |
| Status | Proposed |

### 04 · Self-service registration

| | |
|---|---|
| Entry | Gate 03; owner values for capacity, waitlist, cancellation |
| Exit evidence | Tests in §B6 green; one real session registered in parallel with the WhatsApp list and the two lists compared |
| Hard | Zero oversold seats under concurrency; zero attendance or entitlement created by registration; replay fingerprint unchanged by registrations |
| Targets | Registration completion rate — measure first, no threshold yet |
| Approves | Owner |
| Status | Proposed |

### 05 · Player validation

| | |
|---|---|
| Exit evidence | Feedback from real sessions, each criticism linked to event evidence (`IDENTITY_AND_REGISTRATION_DESIGN.md` §C3) and classified bug / preference / genuine unfairness; fixes observed in a later session |
| Hard | Feedback never read by rating, competition or rotation code; aggregates under the minimum count withheld |
| Targets | Organizer interaction per turnover <30 s (candidate, `docs/20` Gate 3) — not measured today |
| Approves | Owner |
| Status | Proposed |

### 06 · Product and infrastructure

| | |
|---|---|
| Entry | Owner approval of provider and budget |
| Exit evidence | `MIGRATION_PLAN.md` stages M1–M6: parity report with equal fingerprints, timed cutover rehearsal with rollback, backup-restore drill, offline drill (`docs/20` Gate 2 requires both drills); accessibility check of member screens |
| Hard | Zero differences in the parity check; zero data loss in the rollback rehearsal; H6 per route |
| Targets (candidates, `docs/19`) | daily backups, RPO ≤24 h, RTO <4 h; service objective 99.5%; dashboard sync P95 <3 s |
| Approves | Owner (cutover is an explicit approval) |
| Status | Proposed |

### 07 · Multi-organizer

| | |
|---|---|
| Entry | Gate 06; owner decision whether this may start before official launch (`docs/20` Gate 5: "Stop scope expansion until core reliability demonstrated") |
| Exit evidence | Cross-tenant denial test for every route and as a restricted database role; role matrix tests; scorekeeper revoke test; one organizer pilot in a second community |
| Hard | H6 and H7 for every role; zero query or export spanning communities; zero cross-community rating comparison |
| Approves | Owner |
| Status | Proposed |

### 08 · Commercialization

| | |
|---|---|
| Entry | Gate 07; MMC official launch gate passed |
| Exit evidence | Design-partner findings; measured support and hosting cost per community; pricing test results; tax and payment-fee review |
| Hard | No billing code switched on, no subscription sold, before explicit owner approval |
| Targets | Willingness to pay — to be measured; roadmap revenue figures are illustrations |
| Approves | Owner |
| Status | Proposed |

## How these relate to `docs/20`

| `docs/20` gate | Fed by |
|---|---|
| Gate 2 Technical readiness | Phases 01, 02, 06 (invariants, parity, drills) |
| Gate 3 Pilot readiness | Phases 01, 02, 05 |
| Gate 4 Official launch | Phase 06 plus rating validation; everyone at 1.00, no pilot prior |
| Gate 5 Post-launch changes | Phases 03, 04, 07, 08 are "accounts, payments, cross-club" scope needing separate approval |

## Contradictions with locked rules and how they are handled

| Rule | Tension | Handling |
|---|---|---|
| `docs/20` Gate 5 puts accounts and payments after official launch and says to stop scope expansion until core reliability is demonstrated | Roadmap orders identity (03) and registration (04) before infrastructure hardening (06) and says security starts early | Design and branch-only build may proceed; switching on for real players needs the owner to re-order `docs/20` explicitly through an ADR. Not assumed. |
| Roadmap phase order 03/04 before 06 | Sign-in and registration need a hosted server (ADR-003 Q1) | Practical order: staging server (part of 06) comes before 03 and 04 can be exercised. Stated as an entry criterion above. |
| `CLAUDE.md`: "no fake confidence, validation metrics or completion claims" | Candidate numbers | Every number above is quoted with its source and marked candidate. |
| `CLAUDE.md`: "Official launch begins clean, pilot only tunes shared parameters"; ADR-003 Q6 | Lab and pilot evidence | Lab and pilot data never enter official history; H11. |
| `CLAUDE.md` locked rule "public read-only" | Phases 03–05 | Entry criterion of gate 03: owner decision and ADR. |
