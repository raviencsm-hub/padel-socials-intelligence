# V2 remediation roadmap (for owner approval)

Date: 2 December 2026. Nothing below R0 has started. Order follows `CLAUDE.md` (work sequence) and `docs/09`: standalone reference engines first, shadow only, integration after parity, publication only after the gates in `docs/20`.

Guard rails for every step: existing operational functions keep working; all 97 current tests stay green or are replaced by the V2 test for the same behaviour; no official ACR is published before Gate 2 and owner sign-off; no deployment or paid service without approval.

| Step | Deliverable | Proves | Depends on |
|---|---|---|---|
| **R0 (done)** | Blueprint in the repo; interim Level removed; gap analysis; ADR-002/003 | 17/17 contract tests; containment checks | — |
| **R1** | Owner decisions Q1–Q7 (ADR-003) | — | Owner |
| **R2** | **Standalone ACR reference engine** (`reference-engine/v2/acr/`, Python): exact 14-score likelihood, Gauss–Hermite match effect (24 and 48 nodes), weekly random-walk states from entry, MAP with analytic gradient, convergence diagnostics, Laplace covariance with validity checks, identifiability report, confidence classes, SCI, deterministic manifest | MAT-001…006: neutral start; normalisation and symmetry; gradient vs finite differences; rise after a close loss and fall after a weak win on constructed cases; absent-player movement; disconnected component unchanged; inactivity keeps the mean and widens uncertainty; correction replaces evidence; replay reproduces within tolerance; worked examples W1–W4, W7 | Q2 |
| **R3** | **Comparators and benchmark**: winner-only Elo (existing), score Elo, static score network, legacy tempered model; 4/12/52-week simulations incl. misspecified generators; V1 simulation reproduced in a separate run folder | Log loss, calibration, rank correlation, interval coverage, with tuned baselines and held-out seeds. Reports actual numbers, including failed gates. | R2 |
| **R4** | **Competition engine V2** (pure TypeScript module + reference): session points and champion, tie order with exact rationals, game differential, period boards, monthly performance board with qualification, shared ranks | COMP-T01…T03, W8 | Q6 |
| **R5** | **FRE V2 reference**: event-ordered two-ledger accounting, booked vs actionable, buckets, protected bypass, no cross-week debt, cutoff by duration quantile | FRE-T01…T04, W5, W6, W9 | Q3, Q5 |
| **R6** | **AME V2 reference**: quality terms, joint lexicographic optimiser with exhaustive small-case oracle, winner split and continuation rules, alternatives, timeout fallback | AME-T01…T05; oracle comparison; 12/13/18/20-player cases | R2, R5 |
| **R7** | **TypeScript ports** of R2, R5, R6 with parity tests against the reference outputs; run in **shadow** beside the current engines on real session logs | Parity within stated tolerance; shadow reports; no effect on play | R2–R6 |
| **R8** | **Authoritative store and publication model**: move sessions to the server version; roles; rating runs with watermark and atomic publish; standings publications; pre-match freeze; pilot flag and clean official launch | SEC-T01/T02, W10, backup and restore drill | Q1, Q7 |
| **R9** | **Switch engines** behind flags (FRE, then AME), after shadow review | Gate 2 invariants at zero violations | R7, R8 |
| **R10** | **Public product**: Home, Live, Rankings (competition, performance, skill), Profile, History, Methodology, Court TV, to the design reference | UI acceptance in `docs/v2` and `docs/mmc/DESIGN_SYSTEM.md` | R8 |
| **R11** | **Pilot and release gates** per `docs/17` and `docs/20`; official ACR published only after Gate 4 sign-off | Pilot evidence | all |

## Suggested first approval
Approve R2, R3 and R4 together. They are standalone, touch no running behaviour, and R4 delivers the locked competition rules (session champion, tie order) that players will notice first. R5–R6 follow while R2–R3 results are reviewed.

## Tomorrow's session
Runs on the current operational app as pilot week 1 (observation): attendance, courts, starts, scores and corrections are recorded. No rating is shown. Everything recorded can be rated later by the ACR.
