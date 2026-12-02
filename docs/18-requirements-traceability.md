# 18 | Requirements-to-tests traceability (initial matrix)

Every row must be linked to actual source paths and executable test IDs during Phase 0/implementation. Status SPEC = defined, not yet implemented/tested in production. FIXTURE = arithmetic checked by supplied lightweight tests; does not establish feature complete. V1 research evidence is separate (08). No test may be marked passed without output.

| Requirement | Source | Acceptance test | Initial status |
|---|---|---|---|
| CONST-01/ACR-001 | 00/11 | MAT-001 exact 1.00, same prior, reject direct writes | FIXTURE + SPEC |
| ACR-002 | 11 | MAT-002 score probabilities sum 1, symmetry, legal score handling, no duplicate win bonus | FIXTURE + SPEC |
| ACR-003 | 11 | MAT-003 gradient, convergence, temporal entry, deterministic replay | SPEC |
| ACR-004 | 11 | MAT-004 connected absent movement, disconnected unaffected, inactivity uncertainty | SPEC |
| ACR-005/006 | 11/16 | MAT-005 covariance positive, coverage, qualification, pre-match freeze | SPEC |
| ACR-007 | 02/16 | MAT-006 no fabricated attribution, snapshots immutable | SPEC |
| AME-001 | 03/11 | AME-T01 equal start access, no static elite court, newcomer | SPEC |
| AME-002 | 11 | AME-T02 SCI bounded/reset, no double counting | FIXTURE + SPEC |
| AME-003 | 03/11 | AME-T03 split winner cross-pairs, immediate rematch, exception audit | FIXTURE + SPEC |
| AME-004 | 11/12 | AME-T04 joint optimizer vs exhaustive oracle, deterministic timeout | SPEC |
| AME-005/006 | 11/12 | AME-T05 calibration uncertainty, fallback, no starvation | SPEC |
| FRE-001 | 04/15 | FRE-T01 eligibility, busy/rest, arrival/departure, no skill in debt | SPEC |
| FRE-002 | 11 | FRE-T02 18/3/240 entitlement, starts, incomplete, canceled | FIXTURE + SPEC |
| FRE-003/004 | 11/12 | FRE-T03 buckets, protected bypass, winner only tie, no reset on reject | FIXTURE + SPEC |
| FRE-005/006 | 04/15 | FRE-T04 12/13/18/20, cutoff, declines, unranked coach | SPEC |
| COMP-001 | 05/11 | COMP-T01 legal scores + TB, invalid reject | FIXTURE + SPEC |
| COMP-002 | 05/11 | COMP-T02 total wins, ties, zero matches, calendar | FIXTURE + SPEC |
| COMP-003/004 | 05/15/16 | COMP-T03 lifecycle, correction, abandonment, original period | SPEC |
| PRD-001–014 | 01/06/07 | E2E-T01 full session, score → propose → approve, live dashboard, history | SPEC |
| SEC-01 | 06/19 | SEC-T01 public read-only, cross-tenant RLS, scorekeeper scope, API direct | SPEC |
| SEC-02 | 06/19 | SEC-T02 concurrent approval, duplicate idempotency, stale version | SPEC |
| OPS-01 | 19 | OPS-T01 backup restoration, offline reconciliation, solver failure | SPEC |
| OPS-02 | 19/20 | OPS-T02 latency, cost, accessibility, alerts | SPEC |
| VAL-01 | 08/17/20 | VAL-T01 4/12/52 weeks, alternative generator, holdout, pilot sign-off | SPEC |

Maintain implementation file/test command/status/evidence commit columns in a machine-readable traceability register as development progresses. CI gates: lint, typecheck, unit, mathematical fixtures, migration and integration, E2E browser, security isolation, deterministic replay. Full simulation suite may be scheduled separately from quick PR tests; release must run complete suite. Every locked principle needs positive and negative tests. See 09 for original PRD mapping; no claim of production tests passing today.
