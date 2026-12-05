# Design: Google sign-in and profile claim, self-service registration, feedback loop

Date: 5 December 2026 · Branch `v2-integration`. **Everything in this document is Proposed unless a row says otherwise.** No code for sign-in by players, claims, registration or feedback exists. Status words as in `THREAT_MODEL.md`.

## What exists to build on

| Piece | Fact | Evidence | Status |
|---|---|---|---|
| Permanent player id | Every player has an immutable id; renaming does not change it; duplicate names are allowed after a "same person?" warning | `src/web/local/backend.ts` (`PATCH …/players/:pid`), `src/server/db/schema.ts::players`; `tests/personal/lifecycle.test.ts` | Deployed |
| Server sign-in | better-auth, email + password, public sign-up disabled, 14-day sessions. No Google provider configured. | `src/server/auth.ts` | Built |
| Membership | `league_members(league_id, user_id, role)` with roles `organizer`, `viewer` | `src/server/db/schema.ts` | Built |
| Check-in | Only the organizer command `checkIn` creates attendance; entitlement starts at actual arrival, also when back-dated | `src/domain/decide.ts`; `tests/personal/lifecycle.test.ts` (26) | Deployed |
| RSVP count | A season view field `rsvpYes` exists in the organizer app (who is expected), separate from check-in | `src/web/types.ts`, Setup "Who is coming?" | Deployed (organizer-entered, not self-service) |
| Player-facing read-only view | Board, rankings, players, TV | `src/server/publicView.ts`; `tests/personal/public-view.test.ts` (6) | Built (branch) |

---

## A. Google sign-in and profile claim

### A1. Principle

Google sign-in proves that someone controls a Google account. It does **not** prove which player they are. Only an organizer's approval links an account to a player. An existing member never gets a new player record.

### A2. States

```
(no account) ── Google sign-in ──▶ signed_in
signed_in ── "this is me" on a player ──▶ claim_pending
signed_in ── "I am new" ──▶ membership_pending
claim_pending ── organizer approves ──▶ member (linked to that player id)
claim_pending ── organizer rejects ──▶ signed_in   (may claim again, limited attempts)
membership_pending ── organizer approves ──▶ member (new player id created now, at 1.00 when ratings exist)
membership_pending ── organizer rejects ──▶ signed_in
member ── organizer revokes / member leaves ──▶ revoked   (player and history stay)
revoked ── new claim approved ──▶ member
```

| State | Can see | Can do |
|---|---|---|
| Anonymous | Approved public views | Nothing |
| signed_in | Same as anonymous, plus own account page | Submit one claim or one new-membership request per community |
| claim_pending / membership_pending | Same as signed_in, plus "awaiting approval" | Withdraw the request |
| member | Community member views, own history | Register / cancel for sessions, give feedback |
| rejected, revoked | Same as signed_in | No member privilege |

### A3. Data model

| Table | Key columns | Rules |
|---|---|---|
| `users` | `id` (internal, permanent), `created_at` | Never derived from email |
| `identities` | `user_id`, `provider` (`google`), `subject` (provider `sub`), `email`, `email_verified`, `name`, `picture` | Unique `(provider, subject)`. Email is an attribute, not a key. better-auth's `auth_account.account_id` already holds the provider subject. |
| `community_members` | `community_id`, `user_id`, `role`, `enabled` | Extends today's `league_members` |
| `player_claims` | `id`, `community_id`, `player_id` (null for a new-membership request), `user_id`, `kind` (`claim` / `new_member`), `status` (`pending` / `approved` / `rejected` / `withdrawn` / `revoked`), `decided_by`, `decided_at`, `reason` | Partial unique index: one `approved` row per `(community_id, player_id)`; one `approved` row per `(community_id, user_id)`; one `pending` row per `(community_id, user_id)` |
| `players` | existing; `id` immutable | A claim never changes or creates a player. A `new_member` approval creates exactly one. |
| `audit_log` | actor, community, action, subject, old/new, reason, time | Every approve, reject, revoke, recovery |

### A4. Authorization rules

1. Every member route checks: session valid → user enabled → approved claim in this community → role allows the action. Checked on the server on every request.
2. A pending, rejected, withdrawn or revoked claim grants nothing.
3. Profile search for claiming returns display name only. It never returns email, and never says whether a player is already claimed (the organizer sees that at approval).
4. Approval screen shows the claimant's Google name, photo and verified email to the organizer only.
5. No automatic link by name or by email.
6. Official ACR stays hidden from members until a published release exists (same field list as `publicView`).

### A5. Recovery

| Case | Handling |
|---|---|
| Member loses the Google account | Signs in with a new account, submits a claim; organizer revokes the old link and approves the new one in one audited action |
| Wrong person approved | Organizer revokes; history is untouched because it hangs on the player id |
| Two people claim one player | Both stay pending; organizer picks one; the other is rejected |
| Organizer loses their account | Platform-owner role transfer, audited (`docs/06` "owner account recovery/role transfer") |
| Duplicate player found later | Privileged merge per `docs/16` (never automatic) — separate feature |

### A6. Tests to write

| Test | Proves |
|---|---|
| Each non-member state against every member route → 403 | A2 table |
| Second approved claim on a player fails at the database | one active claim |
| Sign-in whose name equals a player's creates no link | no name linking |
| Same email, different `sub` → different user; same `sub`, changed email → same user | email is not identity |
| Search response deny-list (no email, no claimed flag) | no contact leak, no enumeration |
| Revoke takes effect on the next request | revocation |
| Approve of `new_member` creates one player; approve of `claim` creates none | no duplicate players |
| Member of community A with ids of community B → 403/404 | tenant scope |
| Every approve/reject/revoke writes one audit row | audit |

### A7. Owner decisions

1. Who may approve claims: organizer only, or also a delegated person?
2. What a signed-in but unapproved person may see (same as public, or less).
3. What the public sees versus members only (names, history, live board).
4. How many claim attempts before a cool-down.
5. Whether Google is the only sign-in method.
6. Where the Google sign-in runs: the existing better-auth server (kept by ADR-003 Q7) — this needs the server hosted first.

---

## B. Self-service registration

### B1. Principle

Registration says "I plan to come". It is not attendance. Entitlement, fairness debt and attendance start only when the organizer checks the player in at the venue, at the actual time. Nothing in registration creates a check-in.

### B2. Rules to fix before building (all need the owner's values)

| Rule | Proposed default | Why |
|---|---|---|
| Capacity | Organizer sets per session; suggestion `courts × 4 + bench`, e.g. 20 for 3 courts | Roadmap illustration shows 16/20; not an approved number |
| Opens / closes | Opens when the session is published; closes at session start | Simple |
| Waitlist | First come, first served; promoted automatically when a seat frees | Predictable |
| Cancellation | Free until a cut-off (e.g. 12 hours before); later cancellations are recorded as late | Enables no-show visibility later |
| No-show | Registered and not checked in by session end → recorded, no penalty yet | Visibility first |
| Walk-ins | Organizer can still check in anyone on the roster | Keeps today's flow |
| Who can register | Approved members only | Depends on part A |

### B3. Data model

| Table | Columns | Rules |
|---|---|---|
| `session_registration_settings` | `session_id`, `capacity`, `opens_at`, `closes_at`, `cancel_cutoff_at` | Organizer only |
| `registrations` | `id`, `community_id`, `session_id`, `player_id`, `status` (`confirmed` / `waitlisted` / `cancelled` / `late_cancelled`), `position`, `created_at`, `updated_at`, `idempotency_key` | Unique active row per `(session_id, player_id)` |
| `registration_events` | append-only history of every change | Audit |

### B4. Atomic join

One transaction: lock the session's settings row → count confirmed → insert `confirmed` if below capacity, else `waitlisted` with the next position → commit. Cancel in one transaction: mark cancelled → promote the first waitlisted row. Same pattern as the existing command path (season row lock + idempotency key, `src/server/service.ts::executeCommand`).

### B5. Check-in stays the organizer's

The organizer's check-in screen lists registered players first. Tapping check-in issues the existing `checkIn` command with the actual time. A registered player who does not arrive has no attendance, no entitlement, no debt.

### B6. Tests to write

| Test | Proves |
|---|---|
| N concurrent joins for the last seat → exactly one confirmed | no overselling |
| Retried join with the same key → one registration | idempotency |
| Cancel promotes exactly the first waitlisted | waitlist rule |
| Registered, never checked in → attendance 0, entitlement 0, absent from FRE ledger | registration ≠ check-in |
| Replay fingerprint of a session is identical with and without registrations | registration never touches the event log |
| Member cannot register another player; non-member cannot register | scope |
| Join after close / at capacity / after cancel cut-off behaves as configured | deadlines |

### B7. Owner decisions

7. Capacity default and whether a waitlist exists.
8. Cancellation cut-off and what a late cancel means.
9. Whether walk-ins without registration remain allowed (recommended: yes).
10. Whether WhatsApp reminders are sent by people (recommended now) or by the platform (later; no notifications to real players without approval).

---

## C. Feedback loop

### C1. Principle

Optional, short, private. It evaluates the product. It never changes ACR, points, standings or who plays. No engine reads it.

### C2. Shape

Five questions after a session, each a 1–5 answer with an optional comment: fairness (enough play?), competition (right challenge?), trust (ranking makes sense?), usability (easy to find information?), enjoyment. Organizer sees averages per session only when at least a minimum number answered; comments are visible to the organizer without the name unless the member chooses to sign.

| Table | Columns |
|---|---|
| `feedback` | `id`, `community_id`, `session_id`, `player_id` (nullable), 5 scores, comment, `created_at` |

Loop: capture → compare with evidence (table below) → classify as bug / preference / genuine unfairness → fix → observe next session.

### C3. Criticism → evidence that exists today

| Player says | Evidence | Where | Status |
|---|---|---|---|
| "I barely played" | Ranked minutes, eligible minutes, sets delivered, opportunity balance, wait minutes per player | Players CSV export (`src/server/app.ts` export: `eligible_minutes`, `ranked_minutes`, `ready_wait_minutes`, `opportunity_balance`); `src/domain/metrics.ts` (`cohortGap`, `giniPerEligibleHour`, `waitP50/P90/Max`); V2 dual ledger and `max_wait_min`, `skips` in `src/domain/v2/fre.ts` report | Deployed (legacy metrics); Built (V2 ledger, shadow) |
| "I always play with the same people" | `repeatPartnerRate` season-wide | `src/domain/metrics.ts` | Deployed. **Missing:** per-player partner and opponent diversity. |
| "Matches are too easy" | Frozen prediction on each V2 proposal (`snapshot.ame`), actual score margins in the matches export | `src/domain/v2/advisor.ts`, `ame.ts::freezePrediction` | Built, but the app runs AME **without skills**, so the predicted balance is uninformative until a rating is released. Predicted-vs-observed report: **missing**. |
| "My rating makes no sense" | Nothing shown. Aggregate shadow check only. | `src/domain/v2/shadow.ts` | Hidden by design; explanation view **missing**, blocked on the rating gate |
| "I won more but rank lower" | Standings rows with wins, appearances, tie-break columns and published tie order | `src/domain/competition.ts`; `tests/domain/competition.test.ts` | Built (branch) |
| "Signing up is complicated" | Nothing | — | Missing (needs part B: started vs completed registrations) |
| "I do not know when I am playing" | Live board with `playing` / `up_next` per court | `src/server/publicView.ts` | Built, on the organizer's device only; not reachable by players until the server is hosted |
| Organizer effort per turnover | Not measured | — | Missing (`docs/20` Gate 3 target: under 30 s, candidate) |

### C4. Tests to write

| Test | Proves |
|---|---|
| Engine modules import nothing from feedback; standings and ledgers identical with and without feedback rows | feedback never feeds ACR, points or rotation |
| Aggregates under the minimum count are withheld | privacy |
| A member can submit only for a session they attended, once | integrity |
| Organizer of another community cannot read it | scope |

### C5. Owner decisions

11. Anonymous by default or named by default.
12. Minimum number of answers before averages show.
13. Whether feedback starts on paper / WhatsApp now (no build needed) and moves into the platform after part A.

---

## Contradictions with locked rules and how they are handled

| Rule | Tension | Handling |
|---|---|---|
| `CLAUDE.md` locked rule "public read-only"; work sequence 3 "No data mutation from public users" | Members write claims, registrations, feedback | Members are authenticated and approved; the public stays read-only. It is still new scope: `docs/20` Gate 5 lists "accounts" as future scope needing separate approval. Requires an owner decision and an ADR before implementation is switched on. Not changed silently. |
| `CLAUDE.md`: "No autoplay/auto assignments in V1" | Automatic waitlist promotion | Promotion changes a registration only. It never checks anyone in and never assigns a court. |
| `CLAUDE.md`: "Everyone starts … 1.00 … no subjective seeding" | New-member approval | A new player is created with no rating input. The organizer approves identity, not level. |
| `CLAUDE.md`: "No pilot individual skill advantage"; ADR-003 Q6 | Members claim pilot-era players | The claim links to the permanent player id. Pilot history stays labelled pilot; official launch still starts everyone at 1.00. |
| `CLAUDE.md`: "Separate competition, skill, form, achievements and attendance" | Registration | Registration is a sixth, separate record; it feeds none of the five. |
| `CLAUDE.md`: "Do not … import personal data without permission" | Storing Google email, name, photo | Needs explicit owner approval and a privacy notice before the first real sign-in. |
| ADR-003 Q1, Q7 | Sign-in needs a server | Part A and B cannot go live before the migration (`MIGRATION_PLAN.md`). They can be built and tested on the branch against local Postgres. |
