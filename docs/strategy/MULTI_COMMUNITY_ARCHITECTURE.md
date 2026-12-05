# Multi-community architecture and permissions

Date: 5 December 2026 · Branch `v2-integration`. Status words as in `THREAT_MODEL.md`. The target model is **Proposed**; the rows marked Built describe what the existing server already enforces.

## 1. How today's code maps to "community"

| Concept | Today | Evidence | Status |
|---|---|---|---|
| Community (tenant) | `leagues` row. Every tenant table carries `league_id` or reaches it through season/session. | `src/server/db/schema.ts` | Built |
| Membership and role | `league_members(league_id, user_id, role)`, roles `organizer`, `viewer` | same; check constraint `league_members_role` | Built |
| Scope check | The server reads the record, takes **its** `league_id`, then checks the actor's role there. The request never names the tenant. | `src/server/app.ts::seasonFor`, `service.ts::requireRole` | Built |
| Cross-tenant denial | An organizer of league B gets 403 on league A | `tests/integration/api.test.ts` "an organizer of another league is forbidden" | Built |
| Database-level isolation | RLS is enabled with **no policies** and public roles revoked: it blocks the Supabase Data API, it does not separate tenants. The server connects as table owner. | `drizzle/0001_lock_down_public_api.sql` | Built for API bypass; per-tenant RLS Proposed |
| Creating a community | One league is created at first start from environment variables. No route creates a second. | `src/server/bootstrap.ts` | Built (single tenant in practice) |
| Phone app | One league per device, no tenant concept | `src/web/local/store.ts` | Deployed |

A caution in the current schema: the unique index for one active match per player is `match_players_active_player` on `player_id` alone, and one active match per court is per `league_id`. Both are correct while a player belongs to one league. They stay correct under the target only if player ids remain community-specific (they do in this design).

## 2. Target model — Proposed

```
platform
 └─ community (was: league)            community_id on every tenant row
     ├─ members (user ↔ role ↔ optional player link)
     ├─ players (permanent ids, community-specific)
     ├─ seasons → sessions → events, matches, registrations
     ├─ standings publications
     └─ rating network (own runs, own snapshots)
```

| Rule | Enforcement |
|---|---|
| One Google account may belong to several communities | `community_members` unique on `(community_id, user_id)` |
| Player, history and rating are per community | Player ids are never shared between communities; no table joins players across `community_id` |
| No cross-community ranking | No query, view or export spans communities. Rating runs take exactly one `community_id` (`docs/16`: "Each community independent rating network; cross-community comparability requires future validation"). |
| Tenant comes from the record | Keep today's pattern; add per-tenant RLS as a second layer (session variable `app.community_id`, policies `community_id = current_setting(...)`), with the server no longer connecting as table owner |
| Global mathematical rules | Engine code and the parameter registry are platform-level. Organizers change only the operational settings already versioned per season (`ruleVersions`). |

Rename `league` → `community` is cosmetic and can wait; the column already does the job.

## 3. Capability matrix mapped to server rules

Roles: platform owner (P), community organizer (O), scorekeeper (S), player/member (M). "Own" = communities where the actor holds that role.

| Capability (roadmap §09) | P | O | S | M | Server rule | Today |
|---|---|---|---|---|---|---|
| Manage platform | Yes | No | No | No | Platform-role table, separate from community roles | Proposed |
| Manage subscription | Yes | Own | No | No | Not built; no billing | Proposed |
| Create communities | Yes | Authorized | No | No | Flag on the user granted by P | Proposed (bootstrap only) |
| Create sessions | Yes | Own | No | No | `requireRole(organizer)` on `POST /api/seasons/:id/sessions` | Built |
| Approve members | Yes | Own | No | No | Claim approval route, organizer of that community | Proposed |
| Confirm attendance | Yes | Own | Delegated | No | Commands `checkIn`, `checkOut`, rest/return | Built for O; S Proposed |
| Approve matches | Yes | Own | Delegated | No | Command `reserve` (assisted approval) | Built for O; S Proposed |
| Enter scores | Yes | Own | Delegated | No | Commands `start`, `complete` | Built for O; S Proposed |
| Register for sessions | Member | Member | Member | Member | Own registration only, approved claim required | Proposed |
| View community rankings | Scoped | Own | Scoped | Authorized | `viewer` read routes; public token view | Built (viewer, token) |
| Manually change ACR | No | No | No | No | **No route exists for any role.** Invariant. | Built by absence; route-inventory test Proposed |

Note on "Yes" for the platform owner on operational rows: the roadmap also says owner access is "purpose-limited, audited". Proposed reading: the owner does **not** hold a standing organizer role in every community; to act inside one, the owner opens a time-limited support access with a stated purpose, recorded in that community's audit log and visible to its organizer. Owner decision 3 below.

## 4. Delegated scorekeeper — Proposed

| Aspect | Design |
|---|---|
| Grant | Organizer creates a delegation: `community_id`, `user_id`, `session_id` (optional `court`), allowed commands, `expires_at` |
| Allowed | Per the matrix: attendance, match approval, scores. `docs/19` is narrower ("submits only assigned court/session scores, no assignment/correction/permission changes"). **Contradiction, see §7.** |
| Never allowed | Corrections, reopen, close, rules, members, delete, exports |
| Revocation | Delete or expire the row; checked on every command, so it takes effect on the next request |
| Audit | Every command already records `actor` on the event (`service.ts::executeCommand`) |
| Tests | Command outside the list → 403; other session → 403; after revoke/expiry → 403; events carry the scorekeeper's id |

## 5. What must exist before opening accounts or external organizers

| Prerequisite | Status |
|---|---|
| Server hosted, data migrated (`MIGRATION_PLAN.md`) | Proposed |
| Roles beyond organizer/viewer | Proposed |
| Cross-tenant test for **every** route (today: one representative test) | Proposed |
| Per-tenant RLS and a test that connects as a restricted role | Proposed |
| Community creation route with platform authorization | Proposed |
| Rate limits, secret scan, backup and restore drill | Proposed |
| Audit view for organizers of owner access | Proposed |

## 6. Commercial experiments — Proposed, nothing built

| Step | Content |
|---|---|
| Design partners | 2–4 independent organizers, free, after MMC passes its own gates |
| What to learn | Would they pay, how much, what they use, support time per community |
| Pricing tests | Roadmap range PHP 499–3,999 per community per month; PHP 1,499 is an example, not a decision |
| Revenue figures in the roadmap | Gross scenarios only; not forecasts. Costs (hosting, payment fees, tax, support, churn) are unknown. |
| Billing | Not designed, not built. No subscription launch without explicit owner approval. |

## 7. Contradictions with locked rules and how they are handled

| Rule | Tension | Handling |
|---|---|---|
| `docs/19`: scorekeeper "submits only assigned court/session scores, no assignment … changes" | Roadmap matrix delegates attendance and match approval to the scorekeeper | Not resolved here. Default to the narrower `docs/19` rule; widening needs an owner decision and ADR. |
| `docs/06`, `docs/19`: four roles are owner, organizer, scorekeeper, viewer; "owner" there is the community owner | Roadmap adds a platform owner above communities and a member role | New roles are additions; record in an ADR. |
| `CLAUDE.md`: "no manual ACR/points" | Platform owner "Yes" on most rows | "Manually change ACR: No" for all roles is kept as a hard invariant. |
| `CLAUDE.md` locked rule "public read-only" | Members act | Members are authenticated; see `IDENTITY_AND_REGISTRATION_DESIGN.md`. Needs owner decision and ADR. |
| `docs/20` Gate 5: "accounts, payments … cross-club rating … separate approval. Stop scope expansion until core reliability demonstrated." | This whole document | It is planning only. No multi-community code is to be switched on before Gate 4 evidence, unless the owner decides otherwise. |
| `docs/16`: no rating transfer between communities | A person in two communities | Two separate players and two separate ratings. No transfer. |

## 8. Owner decisions

1. Scorekeeper scope: scores only (`docs/19`) or also attendance and match approval (roadmap matrix).
2. Who may create communities and how organizers are granted.
3. Platform-owner access: standing access, or time-limited support access with a stated purpose (recommended).
4. Whether any multi-community work starts before MMC's official launch gate.
5. Design-partner timing and the pricing range to test.
