# 06 | Technical architecture

## Proposed stack (ADR, not locked)
Inspect existing repo first. Default Next.js/TypeScript, Tailwind/shadcn accessible components, PostgreSQL/Supabase Auth and Realtime, Recharts or compatible, Vercel frontend/API; Python scipy worker or equivalent deterministic sparse implementation for ACR, background job runner with retry/lease rather than long synchronous HTTP. Keep domain modules pure and independent of UI, storage via interfaces; use migrations, environment separation, stable IDs and versioned algorithms. No runtime AI service. Pin versions compatible at implementation time. Choose hosting/worker topology after benchmarking and owner budget approval. Local dev must run with seeded demo and reproducible setup; no credentials in source. No unbounded job triggered by public reads.

## Entity model (all tenant-owned records community-scoped)
| Entity | Key fields and relationships |
|---|---|
| communities | id, slug, display_name, timezone, visibility, owner, settings_version |
| users / memberships | auth_id, community_id, role, enabled, scope; unique membership |
| players | id, community_id, approved display_name, optional photo, side_pref, active/archived, consent/visibility; private contact separate |
| player_merges | canonical_id, alias_id, reason, actor; preserve audit; validate no match contains merged duplicate; rebuild identity mapping |
| sessions | community_id, local competition date, UTC start/end, state draft/checkin_open/live/suspended/closing/closed/archived/canceled, separate publication statuses, rules_version, season_id, version |
| session_participants | session_id, player_id, check-in/out, planned end, status, version; unique pair |
| availability_events | participant_id, type, effective_at, actor, reason/private note |
| courts / court_windows | venue label, session_id, court_id, start/end, status, changes |
| matches | session_id, court_window_id, state, ranked, rules_version, proposed/confirmed/started/ended, assignment_version, prediction_version, optimizer_version |
| match_players | match_id, player_id, team 0/1, slot/side, immutable after start |
| play_intervals | match_id, start/end, participant mapping, actual physical time |
| result_revisions | match_id, revision, score_a/b, optional TB, valid/void, supersedes, reason, submitted_by, verified_by, timestamps; one authoritative current revision |
| reservations | session/player/court, active assignment, expiry, unique active player and court |
| fairness_events / snapshots | expected and actual time/starts, wait, skip, eligible interval, opening history, override; rebuildable |
| match_proposals | input watermark, expiry, candidate assignments, fairness and quality reason, relaxations, seed |
| rating_runs | community, algorithm_version, config_hash, input_revision_watermark, solver status, diagnostics, timestamp, job lease |
| rating_snapshots | run_id, player_id, as-of state time, mu, sigma/interval, display status, component, publication version |
| leaderboard_snapshots | period key, player_id, stats, rank, source watermark, published/revision timestamps |
| seasons / rule_versions / algorithm_versions | immutable configuration and validity windows |
| disputes / audit_log | subject, reason, actor, old/new values or revisions, timestamp, tenant scope |

Store UTC timestamptz; convert using community timezone. Constraints: distinct player slots, exactly 2 per side at confirmation, unique active reservations, nonoverlapping court windows as appropriate, no cross-tenant references, valid lifecycle transitions. Enforce in SQL transactions/server trusted functions; do not rely on client flags. Use FK/unique/check/exclusion constraints and locks. Canonical identity merge is privileged and never modifies historical events without explicit revision. Public views expose only approved fields; private notes and auth IDs never exposed.

## API contract (illustrative endpoints; use equivalent typed server actions if preferred)
GET public community/home, live session, standings?period, players/:id/history, methodology. No mutation. POST admin/session/create, checkin, availability, court/window, propose, confirm, start, result, abandon, correct, close, retry-rating; owner/member/invite and config update. Every mutation includes auth scope, idempotency key, expected record version, request validation and audit. Confirm batch in one transaction with locks on session, courts, participants; reject stale version with conflict response and refresh. Finalize result idempotently in same transaction as current result pointer, release reservations and update competition projection (or durable event/outbox). Rating job reads immutable revision snapshot; atomic publish only if watermark/current version still valid. Close prevents new starts but accepts in-flight results until resolved. Rating job failure does not roll back completed sets. Poll fallback for realtime. Do not display stale assignment as current without timestamp.

## Security and operations
Roles: owner (config, members, disputes), organizer (sessions, approvals, corrections within scope), scorekeeper (authorized court/result submissions only), viewer (read-only). Server auth and Postgres RLS enforced for tenant and role, deny by default. Service role server-only. Test direct API and database bypass, CSRF/session security as appropriate, rate limits and payload limits, input escaping, no public private fields. Unlisted link is not authentication; for true privacy use authenticated private mode, even if public accounts otherwise out of scope. Display names/photos opt-in, removal/visibility and retention policy, protect injury data and contact info. Owner account recovery/role transfer and backup access documented. Audit append-only to normal users; export CSV/JSON with authorized scope, version and timezone. Backups and restore drill before pilot. Logs metrics: latency, conflicts, stale proposals, solver error, queue fairness, outbox backlog; never log secrets or sensitive notes. Track incident runbook and alerts. Offline queue local pending score drafts with match version/idempotency key and explicit unsynced status; no offline conflicting assignment unless manual contingency and later reconciliation. Use paper/manual fallback during database outage; import validated results with actual times and audit. Don't claim full offline multi-organizer consistency. Set RPO/RTO and hosting budget with owner before production (default target daily backups, restore exercise, no guarantee until tested).

For binding state transitions, integrity and operational runbook see 15–16 and 19. Competition publication status and rating publication status are independent. Freeze actual pre-match predictions as in 16.
