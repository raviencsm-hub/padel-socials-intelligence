# Live operations and production readiness: status

Date: 3 December 2026. Source: `design/operations-addendum/` (addendum, PDF, six visuals, attendance prompt, cleanup prompt). The addendum supplements Blueprint V2.0; the constitution and release gates stay authoritative.

**Two engines, kept apart in this document.**

- **Deployed legacy engine**: what the app runs today (`src/domain/`). One fairness ledger counted in sets, most-owed player first.
- **V2 Fair Rotation Engine**: a standalone Python reference (`reference-engine/v2/mmc_ref/fre.py`). **Not in the app.** Nothing below marked "V2 reference" is operational.

## 1. Production data cleanup

### What was inspected

| Place | Finding | Evidence |
|---|---|---|
| App source and build | The only source of example records is `src/web/local/demo.ts`. There is no auto-seeding: a fresh install is empty until "Start my league". No screen shows a hard-coded statistic; every number is computed from recorded events. | `tests/personal/cleanup.test.ts` ("a fresh install stays empty"), audit A0 |
| Account backup (Supabase), current copy | **A real league: 16 players, 2 sessions, 0 demo players, 0 demo sessions, real clock.** Nothing to remove. | Query of `mmc_backups`, 2 December 17:22 UTC |
| Account backup, earlier versions | 5 kept versions: 2 real (15 players) and **3 demo copies** (26 example players, 4 example sessions, plus 1 session the organizer created inside the demo). These could previously be restored. | Query of `mmc_backup_versions`, ids 3, 4, 5 |
| The organizer's phone | **Cannot be inspected from here.** The last upload came from a real league, so the phone most likely already holds the real league. The app now checks this itself on start. | — |

### What was changed

| Requirement (cleanup prompt) | Done | Evidence |
|---|---|---|
| 1. Identify demo data | Demo records are recognised by how the generator made them (player id `pNN-…`, session id `s-…`, demo clock, demo season), never by name. | `src/web/local/cleanup.ts::scanForDemo`; test "tells demo ids from real ones" |
| 2. Remove confirmed demo records from the live environment | On the device: the app shows what is demo and what is yours, and removes the demo part on approval. On the account: the current copy is already clean. | `cleanDemoData`; audit P3 |
| 3. Preserve genuine data; back up first; flag ambiguous | Genuine players keep their permanent ids. A backup file is downloaded and a second full copy is kept on the device before anything is removed; the cleanup refuses to run if that copy cannot be written. Sessions created inside the demo are listed and need an explicit tick; example-looking players that appear in real sessions are left alone and reported. | Tests "removes every demo record…", "does not run when the safety copy cannot be written" |
| 4. Device storage and Supabase | Device: checked by the app on every start. Supabase: inspected (above). | `LocalGate` in `Personal.tsx` |
| 5. No demo seeding in production | The live build contains no demo generator at all. Demo data lives only in a separate **practice app** (`/practice/`), with its own storage key and no account access. | `npm run check:isolation` (11 checks, runs on every deploy) |
| 6. No hard-coded sample statistics | None existed. The home screen now shows three real counts (sessions, sets counted, victories) and "No active session" when there is none. | Audit P4 |
| 7. Fixtures isolated | `fixtures/`, `reference-engine/`, `validation/` are not part of any app build. The demo generator is in the practice build only. | `check:isolation` |
| 8. A restore cannot bring demo data back | The live app refuses any backup that contains demo data, from a file or from the account, and leaves the league unchanged. Demo data is never uploaded to the account. | Tests "refuses to restore a backup that contains demo data…"; audit P2 |
| 9. Pilot and official kept apart | Seasons carry `phase: pilot`; the cleaned league is a pilot season. | `cleanup.test.ts` |
| 10. Regression and deployed validation | See section 6. | — |

### Account version history

On the owner's instruction (3 December 2026) the three demo copies (ids 3, 4, 5) were deleted from `mmc_backup_versions`. The delete was restricted to rows whose league was in demo mode. Remaining: the current real copy (16 players, 2 sessions) and two earlier real versions (ids 6, 7). No demo data remains in the account.

## 2. Attendance lifecycle on the deployed legacy engine

All rows are covered by `tests/personal/lifecycle.test.ts` (26 tests) unless noted.

| # | Requirement (attendance prompt) | Deployed legacy engine | V2 reference |
|---|---|---|---|
| 1 | Late arrival earns only from actual arrival | **Works.** Also for a back-dated arrival: from the corrected time, never before. | Tested (`test_fre`) |
| 2 | Rest freezes debt; no entitlement, waiting priority or bypass counts | **Works** for entitlement and waiting time. Bypass counts do not exist in the legacy engine. | Tested, including bypass counts |
| 3 | Return from rest keeps history and entitlement | **Works.** | Tested |
| 4 | Early departure stops entitlement | **Works.** | Tested |
| 5 | Leave and return in one session keeps identity and statistics | **Works.** | Tested |
| 6 | Retroactive correction recalculates the ledger without rewriting assignments | **Works.** | Replay tested; correction workflow not built |
| 7 | Interrupted match keeps court time, no points or rating evidence | **Works** (time and points). There is no rating in the app. | Tested |
| 8 | Duplicate names warn but allow separate identities | **Changed in this release.** Previously blocked; now asks "same person?" and allows a second player with the same name. | n/a |
| 9 | New players start at ACR 1.00 | **Not operational.** No rating is enabled or shown. | Tested in the ACR reference |
| 10 | Returning players keep historical ratings | **Not operational.** | Tested in the ACR reference |
| 11 | Attendance changes invalidate stale recommendations | **Works, by a different rule.** At approval the legacy engine recomputes the recommendation and accepts the request only if it is still exactly what would be recommended. A change that alters the recommendation is refused; one that leaves it identical is not. | Stricter: any recorded event makes a proposal stale (`test_ame`) |
| 12 | State survives restarts and loss of connectivity | **Works.** The app runs a session with no network. | n/a |

### Defect found and fixed during verification

Under the simplified time rules introduced on 2 December ("warn instead of block"), a player with a **planned departure** was still suggested for a set until the moment they left. The planned departure now always uses the full start buffer; the "warn" setting applies to court bookings only. Test: "a player with a planned departure is not put into a set they could not finish".

## 3. Fairness entitlement

`share = min(4C, 4·floor(N/4)) / N`, with N every eligible player including those on court.

| Eligible | Courts | Share | Minutes per hour | Legacy engine | V2 reference |
|---|---|---|---|---|---|
| 13 | 3 | 92.3% | 55.4 | matches | matches |
| 18 | 2 | 44.4% | 26.7 | matches | matches |
| 18 | 3 | 66.7% | 40.0 | matches | matches |
| 19 | 3 | 63.2% | 37.9 | matches | matches |
| 18 | 4 | 88.9% | 53.3 | matches | matches |

The legacy engine counts entitlement in sets; multiplied by its mean set length it gives the same minutes. Where the two engines differ is not this formula but what they do with it:

| | Deployed legacy | V2 reference (not operational) |
|---|---|---|
| Ledgers | One, in sets, debited at each start | Two: court minutes and ranked starts |
| Carry-over | Across the season's sessions | Reset every session |
| Priority | Exact balance, most owed first | Fairness bands, protected after two missed turns |
| "Priority" label in the panel | Not shown (no protected status exists). The first in the queue is marked "Next in line". | To be shown when the V2 engine runs |
| Booking cutoff | Warns for court bookings; blocks for planned departures | Blocks at the conservative set duration (38 min) |

## 4. Interrupted matches and operational exceptions (legacy engine)

| Scenario | Status | Evidence |
|---|---|---|
| Accidental check-in | **Added:** "Checked in by mistake" takes the check-in back with no entitlement kept; both entries stay in the history. | lifecycle test "an accidental check-in can be undone" |
| Leaves and returns later | Works | lifecycle 5 |
| Assigned player suddenly needs rest | Works: the reservation is cancelled, the other three return to the queue | lifecycle test |
| Injury mid-match | Works: "They stopped", time kept, no result | lifecycle 7 |
| One court finishes early | Works: courts are independent | e2e |
| Court becomes unavailable | Works: capacity recalculated, no further suggestions | lifecycle test |
| Two courts finish together | Works: no player in two suggestions | lifecycle test |
| Player declines | Works: logged, optional rest, no priority gained | lifecycle test |
| Two players with the same name | Works (changed, see 2.8) | lifecycle 8, audit W1 |
| App closed by accident | Works: exact state restored | lifecycle 12 |
| Phone loses connection | Works: the app does not need the network to run a session; the optional account backup resumes when back online | lifecycle 12, `tests/personal/account.test.ts` |
| Not enough time for another set | Warns for the court booking (owner decision of 2 December); V2 would block | `backend.test.ts` |

## 5. Attendance control panel and production empty states

- **Players tab rebuilt** to the addendum's concept: five counts (On court, Waiting, Resting, Not here, Left) that also switch the list; "Add and check in player"; the waiting queue with time waited or "Just arrived"; Rest and Return; a "⋮" menu per player for everything else.
- **Home**: real counts and "No active session" with a create action.
- **Welcome**: "Ready for game day", no demo offer.
- Not built from the concept: avatars with photos, and the "Priority" tag (see section 3).

## 6. Regression, backup and deployment

Run on 3 December 2026, all passing:

| Suite | Command | Result |
|---|---|---|
| Blueprint contract tests | `python3 -m unittest discover -s tests -p "test_*.py"` | 17 of 17 |
| V2 reference engines (not operational) | `cd reference-engine/v2 && python -m unittest discover -s tests -p "test_*.py"` | 127 of 127 |
| App unit and integration | `npx vitest run` | 176 of 176 (26 lifecycle, 9 cleanup and isolation) |
| Build isolation | `npm run check:isolation` | 11 of 11 |
| Browser audit of the built site | `npm run audit:personal` | 29 of 29 |
| Account backup audit | `npm run audit:account` | 10 of 10 |
| End-to-end (server version) | `npx playwright test` | 5 of 5 |

Backup: a full-history backup, wipe and restore is byte-identical (`backend.test.ts`); a real backup still restores after the new guard (`cleanup.test.ts`); the browser audit downloads a backup, wipes and restores (D1, D2).

Deployment: every deploy runs the same suites against the exact files that are published. The published site itself (`github.io`) cannot be opened from the build environment used for this work, so the phone remains the final check (see "On the phone" in the release note).
