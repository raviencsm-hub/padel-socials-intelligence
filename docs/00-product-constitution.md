# 00 | Product constitution — V2.0

Status: development baseline, 29 November 2026. Owner: Monday Morning Crew organizer. This package supersedes V1 for development; V1 synthetic research remains evidence, not a production implementation.

| ID | Locked principle |
|---|---|
| CONST-01 | Every entrant starts with identical neutral ACR 1.00 (internal skill 0); no subjective seeding or manual skill edits. |
| CONST-02 | Relative competitive ability is earned exclusively through valid ranked match evidence. Ratings can rise or fall below 1.00; achievements and attendance do not award skill. |
| CONST-03 | One competition point per ranked win; session champion is total victories; skill and competition standings remain separate. |
| CONST-04 | Eligibility and fairness precede competitive preference. Winning cannot displace an underserved player. Winner continuation only at equivalent fairness. |
| CONST-05 | Adaptive King of the Court: prior winning partners split in their next ranked match when feasible; if both play in that match they oppose. Asynchronous courts; no fixed elite court entitlement. |
| CONST-06 | Assisted operation: organizer approves assignments. Public viewing is read-only. |
| CONST-07 | Score-aware doubles model with uncertainty and time-aware historical network inference; indirect movements may occur without attendance, never via arbitrary transitive bonuses. |
| CONST-08 | Valid result history is authoritative; changes versioned and auditable. Competition and rating publications independent. No double counting. |
| CONST-09 | Deterministic reproducibility within declared numerical tolerances; no runtime LLM required. No production approval before tests and pilot gates. |
| CONST-10 | Equal official launch baseline; prelaunch data may calibrate shared parameters only, not individual priors. |

Authority: constitution and explicitly confirmed decisions > competition rulebook for competitive policy > mathematical specification (11) for equations > parameter registry (13 + JSON) for values > algorithm specs (02–04,12) > engineering design (06,15–19). If two binding documents conflict, stop affected implementation and raise an ADR; do not silently choose. Proposals and examples do not override requirements. Locked changes need explicit owner approval; operational defaults may be configured within these constraints; experimental values require testing/versioning; open issues must have an owner and gate.
