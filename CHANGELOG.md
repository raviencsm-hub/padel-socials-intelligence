# Changelog

Dates are Manila time. "Live" means deployed from `main`. "Branch" means on `v2-integration`, tested, not deployed.

## Branch `v2-integration` (not live)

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

### Validation
- Integrated simulation of all engines together (`reference-engine/v2/runs/integrated-2026-12-03`), plus a regression run after the tie-comparison change.

## Live (`main`)

- 3 Dec: operations addendum (demo data removal with safety copy, practice build separated from the live build, attendance panel, add a player during a session), demo copies removed from account backup history.
- 2 Dec: Blueprint V2.0 adopted as the baseline; interim level display withdrawn; simple time rules; real court picker; design tokens.
