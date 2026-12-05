# Simulation lab

A place to run Monday Morning Crew sessions that never happened, on the real engines, without touching anything real.

## What it is

- **Track B (this folder):** many four-week runs on a virtual clock. The lab calls the app's own code: `decide`, `recommend` (current rotation, or V2 fair rotation with V2 matchmaking), the session engine, season replay, the competition boards, the rating candidate and the Performance Index. Only the people are simulated.
- **Track A (the app in a browser):** walkthroughs of the isolated practice build. See the end of this file.

## Isolation

- The lab reads no app storage, no account backup, no credentials and no network. A test enforces this (`tests/lab/lab.test.ts`).
- No real player identifier is used. The roster is `L01` to `L16` (the size of the real roster) plus two synthetic entrants, `N01` (joins in week 2) and `N02` (joins in week 3).
- Hidden abilities are dealt onto the aliases afresh in every run, so no ability is attached to a person.
- Output goes only to the `--out` folder. There is no path from lab output into the app: the lab does not write app backups, and nothing in the app reads `lab/runs`.

## Commands

```bash
npm run lab:smoke
```

```bash
npx tsx lab/run.ts --set dev --runs 100 --out lab/runs/<name>
```

```bash
npx tsx lab/report.ts lab/runs/<name>
```

```bash
npx tsx lab/run.ts --replay <seed> --engine v2 --generator independent --out lab/runs/replay-<seed>
```

```bash
npm run test:lab
```

Options: `--engine v2,legacy` (default both, on the same seeds), `--generator independent|misspecified|ideal|mix` (default mix: even runs independent, odd runs misspecified), `--roster-size 16`, `--trace N` (keep full event traces for the first N seeds; any run with a hard-invariant failure always keeps its trace), `--acr '{"sigmaMatch":0.45}'` (experiment: rating parameters; marked as an experiment in the manifest).

## Seed sets

- `dev`: for finding and fixing failures.
- `heldout`: for final confirmation only. Do not tune anything against it. It was run once on 5 December 2026.
- `smoke`: six seeds for a quick check.

A run is fully determined by its seed, engine and generator. The same three give the same digest on any machine (latency is excluded from the digest).

## Output of a run folder

| File | Content |
|---|---|
| `manifest.json` | Command, commit, seeds, rules of each arm, engine and model versions, what was and was not V2 |
| `summary.json` | Mean, spread and percentiles of every measure by engine and generator; failures by type; calibration; score distribution |
| `metrics.csv` | One row per run |
| `REPORT.md` | The tables, generated from `summary.json` |
| `failures-sample.csv` | Three examples of each failure or target miss |
| `failures.csv`, `runs.jsonl`, `trajectories.csv`, `traces/` | Raw register, full results, per-player weekly estimates against hidden skill, full event traces. Not stored in git; regenerate with the command in the manifest |

## What is simulated

- Attendance by player, late arrivals, planned early departures, rests after a set, two new entrants.
- Sets played game by game from hidden skill. `independent`: skill plus a form of the day and a shock per set. `misspecified`: adds pair chemistry, fatigue after the third set, momentum between games and a heavier shock. `ideal`: no day-to-day variation at all (a diagnostic).
- Set length grows with the number of games and the players' pace. This is an assumption centred on the app's 42-minute median, not measured club data.
- 3% of scores are first keyed wrongly and corrected after the session by reopening it.
- The simulated organizer approves every suggestion immediately.

## What is not simulated

Two organizer devices, lost connectivity, stale suggestions, court loss, coaching sets, swaps and pair choice by players, session deletion. Use track A or the app's own tests for these.

## Track A for Cowork

Use the practice build only. It keeps its data under its own storage key in the browser and holds example data, never the real league.

```bash
npm run build:pages
```

```bash
npm run audit:personal
```

The build is written to `site/` (live app) and `site/practice/` (practice app). `audit:personal` serves it on `localhost` in a fresh browser profile and walks 33 checks with the current rotation. To walk V2: open the practice app, go to Rules, switch on the V2 rotation, then run a session. A V2 browser walkthrough has not been recorded yet.

Never point a walkthrough at the published live app, the account sign-in, or "Restore from account".
