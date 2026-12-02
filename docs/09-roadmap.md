# 09 | Delivery roadmap and definition of done

| Phase | Deliverables | Exit gate |
|---|---|---|
| 0 Audit | ADRs, schema diagram, traceability matrix, local environment, simulation replay | All locked decisions mapped; unresolved risks documented; reproducible simulation |
| 1 Foundation | tenant schema, auth/RLS, player/session/court CRUD, rules, audit | role and tenant tests; baseline player exactly 1.00 |
| 2 Live slice | check-in, reservations, state machine, score, live read model, fallback | full session E2E, parallel confirmation and score idempotency tests |
| 3 Intelligence | FRE and AME independent pure modules, ACR worker, shadow baseline, proposal explanations, correction replay | all invariants and calibration gates in 08; only pilot/shadow if targets missed |
| 4 Public product | live, rankings, profiles, history, methodology, TV, reports, light/dark mobile | accessibility and UI acceptance; no sensitive leakage |
| 5 Pilot | staging, backup/restore, offline reconciliation, real session walkthrough, feedback, tuning | owner sign-off and measured real data; no claim of rating accuracy absent evidence |
| 6 Future | accounts/notifications, achievements, payments, multi-community UI, external links | separate scope approval |

## Traceability starting matrix
| Requirement IDs | Implementation boundary | Test group |
|---|---|---|
| PRD-001, ACR-001 | player creation + rating prior | new player exact neutral, no manual mutation, merge safety |
| PRD-002/003, FRE-001/002 | availability state machine/debt ledger | arrival, departure, rest, pauses, cutoff and ledger replay |
| PRD-004/006, AME-001–006, FRE-003–006 | scheduler/proposals/reservations | asynchronous, simultaneous courts, protected priority, pair splits, fairness invariance to ratings |
| PRD-005, COMP-001/003/004 | match/result revisions | legal set validation, interrupted match, duplicate submissions, score correction |
| PRD-007–009, ACR-002–007, COMP-002 | rating worker and projections | score effect, direct/indirect, no leakage, deterministic replay, periods and ties |
| PRD-010/012 | audit/outbox/job recovery | correction after close, failed rating job, offline reconciling, backup/restore |
| PRD-011/014 | server auth and read model | unauthorized edits, cross-tenant, public private fields, accessibility |
| PRD-013 | report/TV | utilization, queue metrics and real-time state consistency |

Create exact test IDs and files during implementation; this matrix is specification, not executed product tests. Every PR must show requirement links and verification evidence. Production deployment requires explicit approval, configuration and secrets; staging and pilot flags default safe. Keep changelog, migration rollback plan, operational runbook, simulation data, model cards and algorithm version release notes. No undocumented business rule changes.

V2 sequencing: Phase 0 audit, then implement/test standalone reference engines in parallel with Phase 1–2 operational foundation. Reference parity required before Phase 3 integration. See 18 and 20 for authoritative traceability and gates; never present prototype tests as production certification.
