# ProSmash Monday Morning Crew — league manager (pilot)

> **Status.** The authoritative specification is the Product & Engineering Blueprint V2.0 (`CLAUDE.md`, `docs/00`–`docs/20`; overview in `BLUEPRINT_README.md`). The running app predates it: it is a working operational league manager, but its rating, matchmaking and fair-rotation logic are **not** the V2 engines, and no skill rating is shown. See `docs/v2/GAP_ANALYSIS.md` and `docs/v2/REMEDIATION_ROADMAP.md`.

A phone-first organizer app for a four-Monday rotating-partner padel doubles league, built to [`docs/mmc/PRRD.md`](docs/mmc/PRRD.md). It covers confirmed court windows, live check-in/rest/departure, flexible opportunity-fair matchmaking with explanations, optional consented coaching, full-set results only, booking-boundary handling, auditable corrections, seeded forecasts and pilot review metrics.

## Use it now (personal app)

**https://raviencsm-hub.github.io/padel-socials-intelligence/** — open on a phone, then Share → *Add to Home Screen*.

This is the app running entirely in the page for **one organizer on one device**: the same rules engine and screens, no server and no accounts. Data stays in that browser (use *Your data → Download backup*). It works offline once opened. Choose *Open the demo season* to explore, or *Start my league* for real use. It is published automatically from `main` by `.github/workflows/pages.yml` after the domain tests, the personal-mode tests and a browser audit pass.

### Account backup (optional)

*Your data → Back up to your account*: sign in with email and password and every change is also saved to your account in Supabase, so a new or wiped phone gets the league back (*Restore from your account* on the start screen). It uses its own Supabase project (`mmc-league`). It is a backup, not live sync: one device saves at a time, and a second device pauses rather than overwrite newer data until you choose *Use this device*.

The tables come from [`supabase/mmc-setup.sql`](supabase/mmc-setup.sql), already applied to that project: `mmc_backups` and `mmc_backup_versions`, with row-level security so an account reaches only its own rows. To use a different project, run the script there and change the two values in `src/web/local/config.ts`. The project URL and publishable key in `src/web/local/config.ts` are public by design.

| | Personal app (published) | Server app (in this repo, not deployed) |
|---|---|---|
| Who | one organizer, one device | several organizers at once, viewers, public standings link |
| Data | that browser's storage, optional account backup, backup file | PostgreSQL |
| Needs | nothing | Node server + database, see [`docs/DEPLOY.md`](docs/DEPLOY.md) |

The PRRD asks for a shared, persisted backend with authentication for the pilot; the personal app is a deliberate simpler step for single-organizer use. Moving to the server app later means deploying it and re-entering or importing the league.

Implementation notes, the requirements traceability table and intentional differences from the reference simulator are in [`docs/mmc/IMPLEMENTATION.md`](docs/mmc/IMPLEMENTATION.md).

## Stack

| Concern | Choice |
|---|---|
| Language | TypeScript (strict) |
| API | Hono on Node 22 (`@hono/node-server`) |
| Database | PostgreSQL 16, Drizzle ORM, SQL migrations in `drizzle/` |
| Auth | better-auth (email/password, server sessions in Postgres; no public sign-up) |
| Validation | zod |
| Web | React 19 + React Router + Vite, plain CSS tokens (light/dark) |
| Tests | Vitest (domain + Postgres integration), Playwright (390 px browser journeys) |

```
src/domain   pure rules: engine (time + credit integral), decide (commands), selection, replay, forecast, runner, metrics, scoring
src/server   Hono app, auth, transactional command service, read models, DB schema
src/web      organizer UI, read-only public page
scripts      migrate, seed, create-user, simulate, reset-db
tests        domain + integration;  e2e/  Playwright
```

## Local setup

Requirements: Node ≥ 22 and PostgreSQL ≥ 14 on localhost.

Create a role and the three databases (dev, integration tests, e2e):

```bash
sudo -u postgres psql -c "CREATE ROLE mmc LOGIN SUPERUSER PASSWORD 'mmc_local_dev';"
```

```bash
sudo -u postgres createdb -O mmc mmc_dev && sudo -u postgres createdb -O mmc mmc_test && sudo -u postgres createdb -O mmc mmc_e2e
```

Install, configure, migrate and seed:

```bash
npm install
```

```bash
cp .env.example .env
```

Set `BETTER_AUTH_SECRET` in `.env` to a random value (`openssl rand -base64 32`), then:

```bash
npm run setup
```

Run the app (API on :8787, web on :5173):

```bash
npm run dev
```

Open http://localhost:5173 and sign in:

- Organizer: `organizer@example.com` / `courtside-demo-2026`
- Read-only viewer: `viewer@example.com` / `viewer-demo-2026`
- Public read-only standings: the `/public/<token>` link printed by the seed

Production-style local run (the API serves the built web app on :8787; set `BETTER_AUTH_URL=http://localhost:8787` in `.env` first):

```bash
npm run build && npm start
```

Other commands:

```bash
npm run seed -- --force          # wipe league data and reseed the demo
npm run seed -- --empty          # fresh real-clock league with no history
npm run db:reset && npm run setup
npm run user:create -- you@club.ph 'a-long-password' "Your Name" first organizer
```

## Demo walkthrough (about 5 minutes on a phone)

The seed creates one league with five courts, one coach and 26 players, plus a four-Monday season. Mondays 1–3 were generated by running the real app engine. Monday 2 also has an audited winner correction and a voided result; Monday 1 has a back-dated check-in correction. Monday 4 is set up with the PRRD example windows: Courts 1–3 10:00–14:00, Court 4 11:00–13:00, Court 5 10:00–12:00 + 13:00–14:00.

The demo league uses a **clearly labeled DEMO CLOCK**, set to Monday 4 09:40 Asia/Manila. Its `+1/+5/+15/+45 min` buttons move simulated time forward only. Real leagues use the wall clock.

1. **Season → Monday 4 → Setup & forecast.** Review the checklist. The boundary policy shows "interrupt, no ranked result" as a *demo assumption*. Run the forecast for confirmed courts versus "+ Provisional". Note the naive court-only count, and the per-player ranges and assumptions. Activate.
2. **Live dashboard.** Press `+45 min`, open *Not here*, then *Check in all expected*. Each open court gets a suggestion with its reasons. Open "Why these players" to see balances and result bands.
3. **Reserve → Start** on Court 1. A reservation expires after 10 minutes. Try *Choose manually* to see how an override requires a reason and reports its fairness effect.
4. Mark a player **Rest**, then **Return**. Resting carries no penalty.
5. `+45 min`, then **Set finished**. Pick a score; impossible scores are refused. Use "finished earlier" for late entry.
6. Start Court 2, then **Court withdrawn by venue…**. The court enters *Boundary attention*, players stay locked, and nothing is invented. Choose Stop, Relocate, or a venue-approved Extension.
7. **Audit & corrections.** Preview, then commit, a winner correction. See which standings change and that opportunity balances do not.
8. **Standings**, **Fairness review**, **Players → history**, and the CSV/JSON exports.

## Tests and simulations

```bash
npm test                 # Vitest: domain + integration (uses TEST_DATABASE_URL, which it resets)
npm run test:domain
npm run test:integration
npm run e2e              # Playwright, 390 px; builds the app and resets/seeds E2E_DATABASE_URL
npm run sim              # quick seeded stress suite on the app engine (~7 s)
npm run sim:full         # reference-scale: 32 scenarios × 500 seasons (~4–5 min)
npm run typecheck
npm run build:pages && npm run audit:personal && npm run audit:account   # build the published app and audit it in a phone-sized browser (15 + 10 checks)
```

Results observed on 2026-11-08 in the build container:

- `npm test`: **87/87 passed** (60 domain, 14 personal-mode including account backup against a stand-in Supabase, 13 integration against PostgreSQL 16).
- `npm run e2e`: **5/5 passed**. The run covers the full organizer journey on a phone, a two-device stale conflict, corrections, the public link and the read-only viewer. No page scrolls horizontally at 390 px.
- `npm run sim:full`: 16,000 seasons, **all invariants passed** (no player, court or coach overlap; wins = 2 × validated sets; appearances = 4 × validated sets; no dangling provisional debits; time buckets reconcile per player). It took 251 s. Results are in `docs/mmc/sim-results-full.json` and summarized in `docs/mmc/IMPLEMENTATION.md`.
- Forecast performance: 200 trajectories in about 0.3–0.9 s. The work runs in chunks of 5 that yield to the event loop, so live commands are not blocked.

Screenshots from the e2e run (390 px) are in `docs/screenshots/`.

## Security notes

- Every organizer mutation is authorized on the server (league membership + organizer role). Viewers and public links are read-only; the public endpoint returns display names and results only.
- No public sign-up. Accounts are provisioned with `npm run user:create`. Secrets are read from `.env` (gitignored) and never sent to the browser.
- The browser keeps no league state in storage. The server and database are the source of truth, and offline writes fail visibly.

## Not done / external setup still needed

See "Remaining issues" in `docs/mmc/IMPLEMENTATION.md`. Nothing has been deployed, no paid service has been used, and ProSmash has not been contacted. Before live use, the organizer must record the venue-agreed boundary policy (launch decision B) and confirm the standings tie rule (launch decision A) in the app.

## Design

The look follows the UI/UX Design Reference V2.0 in `design/`. Plan, component map, roadmap and open decisions: `docs/mmc/DESIGN_SYSTEM.md`.

- Colours, radii and spacing come from `design/design-tokens.json`. `npm run tokens` regenerates `src/web/tokens.css` and checks contrast for every pair; `npm run tokens:check` runs on every deploy.
- Obsidian, chalk and volt. Volt is a fill with dark ink; green marks live, confirmed and won; red marks lost, stale and delete, always with a label.
- Light and dark themes (More → Appearance); the choice is remembered on the device.
- Works down to 320px wide, every control is at least 44px tall, and text contrast is 4.5:1 or better in both themes.
- `npm run audit:personal` checks these in a real browser on every deploy.

## Live app and practice app

`npm run build:pages` writes two separate apps: `site/` (the live app, for real players only, with no demo generator in it) and `site/practice/` (example data, its own storage key, no account access). `npm run check:isolation` proves the split and runs on every deploy. Status of the operations addendum: `docs/v2/OPERATIONS_STATUS.md`.
