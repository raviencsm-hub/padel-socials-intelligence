# Changelog

Dates are Manila time. "Live" means deployed from `main`. "Branch" means on `v2-integration`, tested, not deployed.

## Hotfix `hotfix/audit-a01-a06` (prepared 5 Dec 2026; NOT deployed, awaiting owner approval)

Fixes for the six live-app defects found by the independent audit (`audit/2026-12-05-independent/AUDIT_REPORT.md` on branch `v2-integration`). Independent of the V2 rotation, which stays off.

| ID | Before | After | Changed |
|---|---|---|---|
| A01 | Offline, every action was refused although the data is on the phone | On-device commands are recorded offline; the server version still refuses | `src/web/api.ts` |
| A02 | A double tap on Reserve started the set | A Start button that has just appeared is inactive for 0.9 s | `src/web/ui.tsx` (`useSettled`), `src/web/pages/Live.tsx` |
| A03 | A second correction of the same set was refused ("request key was already used") | Each saved correction gets a new request key | `src/web/pages/Audit.tsx` |
| A04 | A long correction reason widened the player page and pushed the tab bar off screen | The reason wraps | `src/web/pages/Players.tsx`, `src/web/styles.css` |
| A05 | Refusals looked like confirmations | Refusals have their own colour, a "Not done" label, alert role and stay 10 s; messages no longer cover buttons and any tap dismisses them | `src/web/ui.tsx`, `src/web/styles.css` |
| A06 | Player pages showed scores from team A's side ("Won 5–7") | The player's own games come first | `src/server/views.ts` |

Regression test: `npm run audit:regressions` (`tests/browser/hotfix-regressions.mjs`, 21 checks, added to both CI workflows). Results on this branch: regressions 21/21, `audit:personal` 33/33, `audit:account` 10/10, isolation 11/11, vitest 400/400, Python reference 134/134, e2e 5/5, typecheck clean. On the unfixed code the regression script fails at its first check (A02); the before-behaviour of the other five is recorded by the auditor's own run (`app/FINDINGS.md` section 11).

## Branch `v2-integration` (merged to `main` and published 5 Dec 2026 at `3edc875`; V2 rotation off by default)

### Milestone 01: Fair Rotation Engine V2
- TypeScript port of the reference engine with exact fractions; identical to the Python reference on 40 scripted sessions (1,890 steps).
- The V2 ledger follows every session in the background. A rule switch (off by default) lets it decide who plays next, with the 38-minute cutoff and 2-minute assignment hold.
- 18 lifecycle tests against V2 inside the app.

### Milestone 02: Adaptive Matchmaking Engine
- TypeScript port (quality terms, exact and seeded bounded search, fallback, approval, frozen record); identical choices to the Python reference on 309 proposals, 52 of them bounded searches.
- With V2 on, the engine chooses quartets and teams jointly for all free courts inside the fairness tiers. No skill estimate is supplied to it.
- The proposal record is stored with each reservation; organizer team changes are marked on it.

### Milestone 03: ACR (candidate, shadow only)
- TypeScript port of the rating fit; agrees with the Python reference on 42 histories (2,155 sets) to 2e-7.
- Shadow evaluation: aggregate prediction accuracy on real results, no ratings shown; organizer download.
- No rating is displayed anywhere.

### Milestone 04: Competition Engine
- One point per victory; session, week, month, season and qualified win-rate boards; shared places; champions.
- Standings published at session close; corrections create numbered revisions.

### Milestone 05: Player experience
- Read-only player view (home or live, rankings, players) and TV screen; served by the public link in server mode.

### Swaps and free pair choice (owner request, 2 Dec)
- "Swap a player" on every court card, before or after the set has started: one player out, another in. If the incoming player is on another running court, the two trade places in one step. Points, play time and fair turns follow who actually played.
- "Change pairs" on a suggestion: the three ways the four can pair up. Free to choose; only partners who just won together need a reason to stay together.
- A reservation whose players were corrected now takes effect when those players were actually free, so a player who walked on straight after finishing elsewhere can be recorded. A swap that cannot have happened is refused and nothing changes.

### Delete a session (owner request, 5 Dec)
- Home, "Delete a session": pick the session, confirm twice. A session with played sets needs a reason. Refused while a set is on court, and for played sessions in an official season.
- Its points, published board and forecasts go with it; every deletion is listed under "Deleted sessions" in History.
- Tests: `tests/personal/delete-session.test.ts` (5), browser check X1.

### Strategic supplement (5 Dec)
- Simulation lab (`lab/`): four-week runs on the real engines with a virtual clock, hidden synthetic abilities, seed manifest, metrics, failure register, replay by seed. 100 development and 100 held-out seeds per engine: no hard-invariant failure.
- Performance Index: experimental offline metric in TypeScript and Python with parity tests. Shown nowhere.
- Planning documents in `docs/strategy/`: roadmap, traceability, failure register, threat model, migration plan, identity and registration design, multi-community architecture, acceptance gates. ADR-006, decisions D32 to D41.
- No sign-in, registration, feedback, migration or billing code. Nothing deployed.

### Validation
- Integrated simulation of all engines together (`reference-engine/v2/runs/integrated-2026-12-03`), plus a regression run after the tie-comparison change.

## Live (`main`)

- 3 Dec: operations addendum (demo data removal with safety copy, practice build separated from the live build, attendance panel, add a player during a session), demo copies removed from account backup history.
- 2 Dec: Blueprint V2.0 adopted as the baseline; interim level display withdrawn; simple time rules; real court picker; design tokens.
