# Requirements-to-tests register (live)

Companion to `docs/18-requirements-traceability.md`. Only rows with executed tests are listed; everything else in docs/18 is still SPEC. "Reference" means the standalone Python engine; nothing here is integrated into the app or published unless the Integrated column says so.

Commands:
- Contract: `python3 -m unittest discover -s tests -p "test_*.py"` (17 tests)
- Reference: `cd reference-engine/v2 && python -m unittest discover -s tests -p "test_*.py"` (numpy 2.3.5; 50 tests)
- App: `npx vitest run`

| Requirement | Test ID (docs/18) | Source | Executed tests | Integrated in app |
|---|---|---|---|---|
| CONST-01, ACR-001 | MAT-001 | `reference-engine/v2/mmc_ref/acr.py::fit` | `test_acr.NeutralStart` (3) | No |
| ACR-002 | MAT-002 | `mmc_ref/likelihood.py::match_loglik` | `test_acr.Likelihood` (7), `ScoreAwareness` (3) | No |
| ACR-003 | MAT-003 | `acr.py::fit` | `Likelihood.test_MAT003_derivatives…`, `Integrity.test_MAT003_converges…`, `…multistart…`, `Temporal` (1) | No |
| ACR-004 | MAT-004 | `acr.py::fit`, `explain` | `test_acr.Network` (6) | No |
| ACR-005, ACR-006 | MAT-005 | `acr.py` (covariance, classes, `contrast`, `predict_set_win`) | `Uncertainty` (3), `Confidence` (3) | No |
| ACR-007, 16 publication | MAT-006 | `acr.py::publish`, `explain` | `Integrity.test_MAT006_publication…` | No |
| ACR-002 (individual identification) | — | `acr.py::_weak_contrasts` | `IndividualIdentification` (4) | No |
| AME-002 (SCI arithmetic) | AME-T02 (part) | `acr.py::session_challenge_index` | `ChallengeIndex` (1) | No |
| 11.3 legacy comparator | — | `likelihood.py::legacy_tempered` | `LegacyComparator` (2): reproduces `validation/checks.json` | No |
| COMP-002, 11.9, 12.3 | COMP-T02 | `mmc_ref/competition.py`; port `src/domain/competition.ts` | `test_competition` (12); `tests/domain/competition.test.ts` (42, incl. 36 parity cases from `fixtures/competition_vectors.json`) | **No** (module built, not yet used by the screens) |
| COMP-001 | COMP-T01 | `src/domain/scoring.ts::validateSetScore` | `tests/domain/boundaries-coach-standings.test.ts` | Yes |
| Containment | — | `src/server/views.ts`, `src/web/pages/*` | `tests/personal/backend.test.ts` (no rating exposed), audit F3 | Yes |

Not yet covered by any executed test: AME-T01, AME-T03…T05, FRE-T01…T04 (V2 semantics), COMP-T03 (V2 state names, disputes), E2E-T01 against V2, SEC-T01/T02 (tenant RLS, scorekeeper), OPS-T01/T02, VAL-T01 (pilot).
