# Monday Morning Crew — Product & Engineering Blueprint V2.0
Mathematical Edition | 29 November 2026 | development baseline, not production approval

## Start here
1. Extract the ZIP into a new project directory (or copy these files into the existing repo root without overwriting unrelated files). Keep the relative paths. Open that directory in Claude Code; CLAUDE.md must be at the project root.
2. Open `KICKOFF_PROMPT.md` and paste the instruction into Claude Code. The first execution is audit/planning and tests, not the entire build.
3. Approve the architecture, then proceed in milestones. Use Git, local/demo and staging before any real deployment.

## Package map
| File | Responsibility |
|---|---|
| CLAUDE.md | Permanent instructions |
| KICKOFF_PROMPT.md | First copy/paste prompt |
| docs/00-product-constitution.md | Non-negotiable rules |
| docs/01-product-requirements.md | PRD and scope |
| docs/02-skill-intelligence.md | ACR functional contract |
| docs/03-matchmaking.md | AME functional contract |
| docs/04-fair-rotation.md | FRE functional contract |
| docs/05-competition-rulebook.md | Scoring, rankings, correction |
| docs/06-technical-architecture.md | Entities, API, security |
| docs/07-ui-ux.md | Public and organizer design |
| docs/08-validation.md | Legacy research and validation gates |
| docs/09-roadmap.md | Delivery sequence |
| docs/10-decision-register.md | Locked/default/experimental/open |
| docs/11-mathematical-specification.md | Normative candidate equations |
| docs/12-algorithm-pseudocode.md | Decision/processing order |
| docs/13-parameter-registry.md | Parameter units/ranges/status |
| docs/14-worked-examples.md | Worked examples |
| docs/15-domain-state-machines.md | State transitions |
| docs/16-data-integrity-governance.md | History, snapshots, releases |
| docs/17-pilot-calibration-protocol.md | Real-world pilot |
| docs/18-requirements-traceability.md | Test matrix |
| docs/19-security-operations-runbook.md | Reliability/security |
| docs/20-release-acceptance-criteria.md | Release gates |
| reference-engine/ | Candidate parameters, arithmetic reference and actual test log |
| fixtures/, tests/ | Reproducible vectors and 17 standard-library checks |
| validation/ | V1 legacy Python simulator, raw data and focused checks |
| architecture-decisions/ | ADR template and starting decisions |

## Verify locally
From root: `python -m unittest discover -s tests -v` (Python 3 standard library, 17 tests passed during package preparation). Reference code is intentionally limited: exact independent-game score probabilities, elementary rating and fairness arithmetic, split checks, ranking keys. The full random-effect temporal ACR, covariance, constrained optimizer, transactional ledger, web app and expanded validation are implementation tasks.

Legacy V1: copy validation/ into a disposable directory, then `python -m pip install -r requirements.txt`, `python checks.py`, `python simulate.py --seeds 4 --weeks 52`. The scripts overwrite research results. Prior archived results cover 2,080 synthetic session runs, 47,523 completed sets. Those results are not a test of V2 or real-world performance. Never import research simulator as production logic. See 08 for limitations.

## Authority and scope
00 > 05 for policy > 11 for math > 13 registry > 02–04/12 for algorithms > engineering design. Raise conflicts rather than silently choose. Locked decisions need owner approval; experimental parameters need measured calibration and versioned release. Pilot data may tune common parameters only. Everyone starts at 1.00 on official launch. No achievements, payments, player accounts, cross-club rankings or autopilot in initial scope; preserve data for them.

This is an implementation blueprint, not a completed website or validated production algorithm. V2 exact likelihood, uncertainty, information gain, joint optimizer and operational/security tests remain to implement and verify.
