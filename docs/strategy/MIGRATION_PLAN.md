# Migration plan: from the organizer's phone to an authoritative server

Date: 5 December 2026 · Branch `v2-integration`. Implements ADR-003 Q1 and Q7 (data moves to the server at roadmap step R8; the existing TypeScript/Hono/PostgreSQL server is kept).
**No provider is chosen, no cost is committed, nothing has been migrated.** Status words as in `THREAT_MODEL.md`.

## 1. Where things stand

| Piece | Fact | Evidence | Status |
|---|---|---|---|
| Live app | Whole league in one phone's `localStorage`; runs with no network | `src/web/local/store.ts`, `backend.ts` | Deployed |
| Account backup | One-way copy phone → Supabase, hourly versions (15 kept) | `src/web/local/account.ts`, `supabase/mmc-setup.sql` | Deployed |
| Server API | Organizer/viewer roles, per-league checks, transactional idempotent commands, public token link | `src/server/app.ts`, `service.ts`; `tests/integration/api.test.ts` (13 tests, local Postgres) | Built, never hosted |
| Schema | 2 migrations; event log `domain_events` plus projections; unique active court/player indexes | `drizzle/0000_init.sql`, `0001_lock_down_public_api.sql` | Built |
| Hosting blueprint | Render free plan + external Postgres described | `render.yaml`, `docs/DEPLOY.md` | Unverified (never applied) |
| Same domain code both sides | Phone and server both run `src/domain/` (`decide`, `replaySeason`) | shared imports | Connected |

### What the server does not have yet

| Gap | Why it matters |
|---|---|
| Import of a phone league (players with their existing ids, seasons, rule versions, event logs, publications, deletion records) | Without it there is no migration, only a fresh start |
| Features added to the phone app after the server was written: standings publications, session delete with record, pilot/official `phase` (server hard-codes `'pilot'` in `app.ts`), V2 shadow export, player/TV view parity | Parity before cutover |
| V2 rotation on the server path | Domain code is shared, but only the phone path has V2 tests (`tests/personal/lifecycle-v2.test.ts`, `matchmaking-v2.test.ts`, `swap.test.ts`). Unverified on the server. |
| Scorekeeper and member roles, community naming | Roles are `organizer`/`viewer` only |
| Per-tenant row-level security | RLS is deny-all for the public API; isolation is in application code |
| Rating runs with watermark and atomic publish | Contracts exist in Python only (`reference-engine/v2/mmc_ref/pipeline.py`, 10 tests) |
| Offline operation | Server mode needs a connection for every command |
| Realtime push | Clients poll |
| Backups, restore drill, monitoring, rate limits, secret scan | `docs/20` Gate 2 requires a backup-restore drill and an offline drill |
| Staging environment separate from production | `docs/19`: separate tenants and credentials |

## 2. Stages

Each stage ends with evidence. A stage does not start until the one before has its evidence. **Owner approval** is marked where required by `CLAUDE.md` ("No production deployment or paid service without owner approval").

| Stage | Work | Entry criteria | Exit evidence | Reversible? | Owner approval |
|---|---|---|---|---|---|
| M0 Decide | Choose provider(s), region, budget ceiling, backup policy | This plan reviewed | Decision recorded in the register | Yes | **Yes** (provider, budget) |
| M1 Parity on the branch | Bring the server to feature parity (table above); add import; run the phone test scenarios against the server path | M0 not required; local Postgres only | Phone and server suites green; import test | Yes | No |
| M2 Staging | Stand up staging with its own database and credentials; synthetic data only | M0 | Smoke test, role tests, `anon` bypass test, restore drill on staging | Yes (delete it) | **Yes** if it costs money |
| M3 Dry run on a copy | Export the real league from the account copy; import into staging under aliases; run the parity check (§3) | M1, M2; verified backup taken | Parity report: equal fingerprints | Yes | Yes (uses real data outside the phone) |
| M4 Shadow | After each real session, import that day's log into staging and compare standings and ledgers with the phone | M3 | Two consecutive sessions with zero differences | Yes | No |
| M5 Cutover rehearsal | Full cutover and rollback on staging, timed | M4 | Rehearsal log with times; rollback restores the phone state exactly | Yes | No |
| M6 Cutover | Between sessions: freeze the phone (read-only), final export, import to production, parity check, switch the organizer to the server app | M5; no session within 48 hours; verified backup file held by the owner | Parity report on production; first session run with paper fallback ready | Reversible until the first server-only session is played (§5) | **Yes** (the cutover itself) |
| M7 After | Keep the phone copy and export file for an agreed period; daily backups; restore drill | M6 | Drill record | — | Retention period |

## 3. Parity check

The migration is correct only if replaying the imported log gives the same result as the phone.

| Compared | How |
|---|---|
| Event counts per session, last sequence number | Direct count |
| Replay fingerprint | Hash of the canonical replay state per session (players, matches, ledgers) computed by the same `replaySeason` on both sides. **To build.** |
| Standings, session boards, publications | Row-by-row equality, including tie order |
| Player ids | Every id on the server equals the phone id (ids are permanent; no re-keying) |
| V2 shadow ledger | Equal `SessionEngine.v2` report per session |

Any difference stops the migration. No difference is "explained away" without a test.

## 4. Verified backup

Before M3 and again before M6: download the backup file from the app, record its size and SHA-256, restore it into the **practice-isolated** staging copy, and confirm the parity check passes on that restore. A backup that has not been restored is not counted as a backup.

## 5. Rollback

| Moment | Rollback |
|---|---|
| Before M6 | Nothing to roll back; the phone is still the authority |
| M6, before any server-only session | Unfreeze the phone; discard the server import |
| After a server-only session | Not a simple rollback: export that session from the server and import it into the phone app (needs the reverse import, **to build**), or continue forward. This is the point of no easy return and is why M6 needs explicit approval. |

Irreversible steps: none technically destroys data if the phone copy and export file are kept. Retiring the phone copy is the only irreversible action and is not part of this plan.

## 6. Offline reconciliation — Proposed

The court has unreliable signal; the phone app works with none. The server version must not lose that.

| Option | Description | Trade-off |
|---|---|---|
| A. One authoritative offline operator (recommended first) | The organizer's device queues commands with their idempotency keys and original times; on reconnect they are replayed in order through the same `decide` and validated by full replay | Simple; matches `docs/19` "designate one authoritative offline operator". Other devices are read-only while offline. |
| B. Multi-device merge | Several devices write offline and merge | Conflict rules for every command; not proposed now |

Rules for A: the server stays the authority; a queued command that no longer validates is shown to the organizer for a decision, never dropped silently; scores entered offline are marked pending until accepted.
Tests to write: queue survives app restart; replay after reconnect gives the same state as online entry; a conflicting server change produces a visible conflict, not a silent overwrite (OPS-T01 in `docs/v2/TRACEABILITY.md` is currently not covered).

## 7. Atomic reservations

Already built on the server: one transaction per command, season row lock, idempotency key with command hash, partial unique indexes for one active match per court and per player (`src/server/service.ts::executeCommand`, `db/schema.ts`). Proved by `tests/integration/api.test.ts` ("two organizers … exactly one succeeds", "retried …", "no player or court can be in two assignments"). To add for the target: the same guarantee for registrations (capacity) and for the V2 joint proposal covering several courts in one approval.

## 8. Contradictions with locked rules and how they are handled

| Rule | Tension | Handling |
|---|---|---|
| `CLAUDE.md`: "Do not deploy live, spend money … without permission" | Staging and production hosting | M0, M2, M6 are approval points; nothing before them costs money |
| `CLAUDE.md`: "Keep operational path functioning if statistical worker fails" | Server dependence at the court | Offline option A; paper fallback at first sessions |
| `CLAUDE.md`: "No simulated data in real club environment" | Staging uses a copy of the real league | Staging is a separate database and credentials; imported under aliases; never restored back |
| ADR-003 Q6: pilot separate from official | Migration carries pilot history | Import keeps `phase: pilot`. Official launch still starts clean at 1.00 in a new official season; pilot history is carried as pilot, not merged. |
| `docs/20` Gate 2 | Backup-restore and offline drills not yet done | They are exit evidence of M2 and M5, not assumed |
