# Security threat model

Date: 5 December 2026 · Branch `v2-integration` · Supplement to `docs/19-security-operations-runbook.md` (which stays authoritative).
This document plans; it does not certify. Nothing here has been penetration-tested.

**Status words used in every table**

| Word | Meaning |
|---|---|
| Built | Code exists with tests on the branch |
| Connected | Built and wired into the path the app actually uses |
| Deployed | In the live GitHub Pages app (`main` at `24c382f`) |
| Proposed | Design only, no code |
| Unverified | Code or configuration exists but no test or drill proves it |

## 1. What is being protected

| Asset | Where it is today | Status |
|---|---|---|
| Event log of each session (attendance, sets, scores, corrections) | Organizer's phone, `localStorage` key `mmc-league-personal-v1` (`src/web/local/store.ts`) | Deployed |
| Copy of the league in the organizer's account | Supabase project `mmc-league`, tables `mmc_backups`, `mmc_backup_versions` (`supabase/mmc-setup.sql`) | Deployed |
| Player identities (display name, permanent id) | Same two places. No email, phone or photo of players is stored. | Deployed |
| Standings and published boards | Computed from the event log; publications in `StoreState.publications` | Built (branch) |
| Rating estimates (ACR candidate) | Never stored or shown. Aggregate-only shadow export (`src/domain/v2/shadow.ts`) | Built, hidden |
| Organizer credential | Supabase Auth email + password (account backup); better-auth email + password (server, `src/server/auth.ts`) | Deployed / Built |
| Future: Google identity, claims, registrations, feedback, community membership | Does not exist | Proposed |

## 2. Actors

| Actor | Today | Target |
|---|---|---|
| Anonymous public | Cannot reach any data: the live app holds data on one phone. Server mode has an unlisted token link. | Reads approved public views only |
| Signed-in, unapproved user | Does not exist | Google account verified, no community access |
| Member | Does not exist | Approved link to one player per community; registers, sees own detail |
| Scorekeeper | Does not exist (server roles are `organizer`, `viewer` only: `src/server/db/schema.ts` `league_members_role`) | Delegated, scoped, revocable |
| Organizer | Single organizer on one phone | Scoped to granted communities |
| Other-community organizer | Server: forbidden (test below) | Same, at every table |
| Platform owner | Holds the Supabase and repository access | Purpose-limited, audited |
| Compromised or lost device | Holds the whole league and a refresh token | Holds a session only |

## 3. Trust boundaries

**(a) Today.** One trusted device. The phone is the authority; the account copy is a one-way backup. The Supabase publishable key ships in the app by design (`src/web/local/config.ts`); row-level security is the only barrier between accounts.

**(b) Target.** The server is the authority. Browsers are untrusted. Every request carries a session; the server resolves user → community membership → role → allowed action. The database denies the public Data API entirely (`drizzle/0001_lock_down_public_api.sql`) and the server connects as owner. Google proves control of an account, nothing more.

## 4. Threats

S spoofing · T tampering · R repudiation · I information disclosure · D denial of service · E elevation of privilege.

### 4a. Today's phone app and account backup

| # | Threat | Type | Current exposure | Mitigation | Proof | Status |
|---|---|---|---|---|---|---|
| A1 | Another account reads or overwrites a league copy | I, T | RLS policy `auth.uid() = user_id` on both tables; `anon` revoked | `supabase/mmc-setup.sql` | `tests/personal/account.test.ts` exercises the client only against a fake service. **No test runs against the real policies.** | Deployed, Unverified |
| A2 | A second device silently overwrites the copy | T | A device only updates a row whose `device` column is its own; otherwise it pauses with error `other` | `src/web/local/account.ts::save` | `tests/personal/account.test.ts`; `npm run audit:account` (10 checks) | Deployed |
| A3 | Restore brings demo or lab data into the real league | T | Live app refuses any copy containing demo records, from file or account | `backend.ts::restoreFromAccount`, `cleanup.ts::containsDemo` | `tests/personal/cleanup.test.ts`; audit P2 | Deployed |
| A4 | Demo generator or example players in the live build | T | Live build has no generator; practice build has its own storage key and no account access | `scripts/check-isolation.mjs` (11 checks, runs on deploy) | `npm run check:isolation` | Deployed |
| A5 | Lab/synthetic data recognised only by demo id pattern | T | `containsDemo` recognises the built-in demo generator's ids. A lab that copies **real** player ids would not be recognised as synthetic. | Lab must use its own storage key and must never write a restorable backup in the live format without a lab marker; add a `lab` marker that restore refuses | To write: restore refuses a state marked `lab` | Proposed |
| A6 | Phone lost or wiped | D | Account copy plus up to 15 hourly versions | trigger `mmc_backups_touch` | Restore path covered by audit D2 (file) and account tests; **no restore drill on a real phone** | Deployed, Unverified |
| A7 | Lost phone gives access to the league | I | No app lock; whoever unlocks the phone has the league and a refresh token | Phone lock; sign out remotely by changing the account password | none | Unverified |
| A8 | Hidden deletion of results | R, T | Session delete writes a permanent record with reason; refused for played sessions in an official season | `backend.ts::deleteSession` | `tests/personal/delete-session.test.ts` (5) | Built (branch) |
| A9 | History edited directly on the device | T, R | Anyone with the phone and developer tools can edit `localStorage`. The log has no signature. | Accepted for a single-organizer pilot; removed by server authority | none | Deployed, accepted risk |
| A10 | Manual rating or points edit | T | No command exists that sets points or a rating; points derive from sets | `src/domain/decide.ts` (no such command) | `tests/personal/competition-app.test.ts`; public view deny-list test | Built |
| A11 | Rating leaks before approval | I | No rating is stored or rendered; public view has a fixed field list | `src/server/publicView.ts` (`rating: {published:false}`), `shadow.ts` aggregate only | `tests/personal/public-view.test.ts` (deny-list), `tests/domain/v2-shadow.test.ts` | Built |
| A12 | Secrets in the repository | I | Only the publishable key is committed, by design. Server secrets are `sync: false` in `render.yaml`. | `config.ts` comment; `render.yaml` | **No automated secret scan in CI** (`.github/workflows/checks.yml`) | Unverified |

### 4b. Existing server code (built, never hosted)

| # | Threat | Type | Mitigation in code | Proof | Status |
|---|---|---|---|---|---|
| B1 | Unauthenticated or viewer write | E | `actorOf` 401; `requireRole(..., 'organizer')` on every mutation | `tests/integration/api.test.ts` "unauthenticated, viewer and public requests cannot mutate" | Built |
| B2 | Organizer of another league reads or writes | E, I | Role resolved per league from the record's own `league_id` | same file, "an organizer of another league is forbidden" | Built |
| B3 | Two organizers reserve the same court or player | T | Season row lock + partial unique indexes `matches_active_court`, `match_players_active_player` | "two organizers accept overlapping recommendations simultaneously: exactly one succeeds"; "no player or court can be in two assignments" | Built |
| B4 | Retried request applied twice | T | Idempotency key + command hash | "retried reserve/start/complete … one transition and one result" | Built |
| B5 | Public token link | I | 18 random bytes, unique, organizer can rotate; response built from a fixed list | Public body checked for email/password/userId in the authorization test | Built. **Unlisted is not authentication** (`docs/19`). No rate limit. |
| B6 | Database bypass through Supabase Data API | E | RLS enabled with no policies; `anon`/`authenticated` revoked | Migration only. **No test connects as `anon`.** | Unverified |
| B7 | Tenant isolation at database level | E | Enforced in application code only; RLS is deny-all, not per-tenant; server connects as owner | B2 covers the API | Built at API, Proposed at database |
| B8 | Public sign-up | S | `disableSignUp: true`; accounts provisioned by admin tooling | `src/server/auth.ts` | Unverified (no test attempts sign-up) |
| B9 | Brute force, flooding | D | none | none | Proposed |
| B10 | Audit log tampering | R | Events are append-only by convention; unique `(session_id, seq)`. No database rule forbids update or delete by the owner role. | none | Unverified |

### 4c. Target: Google sign-in, claims, registration, communities

All rows are **Proposed**; each names the test that must exist before the feature is switched on.

| # | Threat | Type | Mitigation | Test to write |
|---|---|---|---|---|
| C1 | Profile-claim hijack: someone claims another person's player | S, E | A claim grants nothing until an organizer approves it. Approval screen shows the Google name and photo beside the player. One active approved claim per community player (unique index). | Pending/rejected/revoked user gets 403 on every member route; second approved claim on the same player fails at the database |
| C2 | Linking by name | S | No automatic match on name. Two people may share a name; the claimant picks a player, the organizer decides. | Sign-in with a name equal to a player's creates no link |
| C3 | Email used as identity | S | Key on provider subject (`sub`) + internal user id. Email is a display attribute and may change. | Changing the email on the Google side keeps the same user; a different `sub` with the same email is a different user |
| C4 | Account recovery abuse | S, E | Lost Google account: organizer revokes the old claim and approves a new one; both actions audited with reason. No self-service transfer. | Revoked claim loses access at once; history stays on the player id |
| C5 | Claim enumeration, contact leak in profile search | I | Search returns display name and community-approved public fields only; never email, never whether a player is already claimed; rate limited | Response schema test with a deny-list; rate-limit test |
| C6 | Cross-community read or write | E, I | `community_id` on every tenant row; server resolves it from the record, never from the request body; per-tenant RLS as second layer | For every route: actor in community A with ids from community B gets 403/404 and writes nothing |
| C7 | Registration oversell race | T | Capacity checked and seat taken in one transaction with a row lock or a unique seat number | N concurrent joins for the last seat: exactly one confirmed, the rest waitlisted |
| C8 | Registration counted as attendance | T | Registration is a separate table; only the organizer `checkIn` command creates attendance | Registered-but-absent player has zero entitlement, zero debt, zero attendance |
| C9 | Member writes operational data | E | Members may only create/cancel their own registration, claim and feedback | Member token against every organizer route returns 403 |
| C10 | Scorekeeper exceeds delegation | E | Delegation row scoped to community + session (+ court), with expiry; allowed commands listed | Scorekeeper cannot reserve, correct, close, or act in another session; revoked delegation fails at once |
| C11 | Hidden ACR leaks to members | I | Same fixed field list as the public view; rating fields absent until a published release exists | Member view deny-list test |
| C12 | Manual ACR or points change by any role | T | No such route for any role, including platform owner | Route inventory test: no handler accepts a rating or points value |
| C13 | Platform-owner overreach | I, R | Owner access to a community's private records requires a stated purpose and writes an audit entry visible to that community's organizer | Owner read without purpose is refused; with purpose is logged |
| C14 | Feedback exposes who said what | I | Optional; stored with member id only if the member chooses; organizer sees aggregates below a minimum count as "too few to show" | Aggregate hides groups under the minimum; export excludes free text by default |
| C15 | Feedback changes ratings or points | T | Feedback tables are never read by rating, competition or rotation code | Dependency test: engine modules import nothing from feedback |
| C16 | Lab data reaches production | T | Separate database/project and credentials for lab and staging; lab states carry a marker that restore and import refuse | See A5; production fingerprint equal before and after a lab run |
| C17 | CSRF, session theft | S | Same-site cookies, origin check (`trustedOrigins` exists), short session, sign-out everywhere on revoke | Cross-origin POST refused |

## 5. Privacy, retention, incidents, data rights — Proposed

| Topic | Proposal | Needs owner decision |
|---|---|---|
| Data kept about a player | Display name, permanent id, match history. Google `sub`, email and photo only for signed-in users. No phone, no injury notes. | Yes |
| Public vs member visibility | Public: names the member agreed to show, standings, live board. Member: own detail. | Yes |
| Retention | Match history kept for competition integrity; account data deleted on request; identity replaced by an anonymous label where history must stay | Yes, with legal review (`docs/16`) |
| Incident response | Follow `docs/19` table: revoke, isolate, preserve audit, rotate, notify | Contact and thresholds |
| Data rights | Export own data; correct display name; withdraw consent to public display; delete account | Yes |

## 6. Contradictions with locked rules and how they are handled

| Rule | Tension | Handling |
|---|---|---|
| `CLAUDE.md`: "Assisted mode: organizer approval required; public read-only" and work sequence 3 "No data mutation from public users" | Members will write registrations, claims and feedback | Members are authenticated and approved, not public. Public stays read-only. This still extends V1 scope (`docs/20` Gate 5 lists "accounts" as future scope needing separate approval), so it needs an explicit owner decision and an ADR before any code is switched on. |
| `CLAUDE.md`: "no manual ACR/points or hidden deletion" | Platform-owner role | The capability matrix gives "Manually change ACR: No" to every role. Kept as a hard invariant (C12). |
| `CLAUDE.md`: "No autoplay/auto assignments in V1" | Registration and waitlist promotion are automatic | Waitlist promotion moves a **registration**, never an assignment or attendance. Court assignments still need organizer approval. |
| `CLAUDE.md`: "No simulated data in real club environment"; ADR-003 Q6 pilot separate | A lab that copied the real roster could be restored into the real app | As built on 5 December the lab copies nothing: it uses aliases `L01`–`L16` (only the roster size), reads no app storage and writes no app backup (`tests/lab/lab.test.ts`, lab isolation). The restore check still recognises only the built-in demo ids (`cleanup.ts::containsDemo`); if a future lab ever exports app-format state, that check must be extended first. |
| ADR-003 Q1/Q7 | None | Target (b) is the approved direction: server authority on the existing TypeScript/Hono/Postgres code. |
