# 15 | Domain state machines and event semantics

Use explicit server transitions, optimistic versions and transaction guards. Dispute/revision status is orthogonal to physical match status. All timestamps UTC, display session timezone. Session status, competition publication status and rating publication status are separate fields (never block competition on rating).

| Entity | From → To | Guard / event |
|---|---|---|
| Session | draft → checkin_open | rules, courts, community, date valid |
| Session | checkin_open → live | owner/organizer, freeze rules/config/opening rating snapshot; points zero |
| Session | live → suspended → live | reason; prevent new starts, settle or pause in-flight play explicitly |
| Session | live/suspended → closing | stop new ranked starts; release unused reservations |
| Session | closing → closed | all matches resolved, ledger settled; publish standings; rating job independent |
| Session | closed → archived | historical read only except correction workflow |
| Session | draft/checkin_open → canceled | no ranked evidence; if play occurred close/void individual invalid results with audit, no silent deletion |
| Participant | expected → waiting | actual check-in, start entitlement |
| Participant | waiting → reserved | approved valid assignment |
| Participant | reserved → playing | actual start; consume ranked opportunity once |
| Participant | reserved → waiting | cancellation/expiry, release reservation, no start debt |
| Participant | playing → waiting | finish/abandon, actual time, new wait spell |
| Participant | waiting → resting/unavailable → waiting | freeze entitlement/stop wait; return confirmation |
| Participant | waiting/resting/unavailable → departed | end eligibility; playing must resolve match first |
| Participant | departed → waiting | actual return check-in; new eligible interval, retain prior earned debt |
| Participant | expected → no_show | no accrual; late arrival may check in if session live |
| Court | scheduled → usable → blocked/ended | explicit booking time, outage or approved extension |
| Court | free → reserved → occupied → free | atomic match reservation/start/end; block/close resolves in-flight match |
| Match | proposed → confirmed | current proposal version, scope, unique players/court |
| Match | proposed → expired/rejected | no impact to fairness counters |
| Match | confirmed → canceled | before start; release all locks |
| Match | confirmed → playing | freeze pre-match intelligence; actual start event |
| Match | playing → interrupted → playing | preserve same teams, partial score optional, actual intervals |
| Match | playing/interrupted → abandoned | injury/closure/cutoff, reason, no official result |
| Match | playing → finalized | validated completed score, actual end, authoritative revision; release players/court |
| Match | finalized → revised | logical revision only; physical state stays finalized; correction audit |
| Result | submitted → validated/current | server validation, idempotency |
| Result | current → superseded | verified new revision (including void only for objectively invalid match) |
| Dispute | open → reviewed → resolved/rejected | participants verification, reason; original stands until correction |
| Rating job | queued → running → validated → published | leased worker, watermark/config checks |
| Rating job | running → failed/superseded → retry | finite/convergence/staleness checks; never replace official with invalid |
| Standings publication | draft → published → revised | separate from ACR; immutable prior snapshots |

Availability status derived from authoritative reservations and events, not independently editable conflicting fields. Court closure during match: record physical stop, resume only same participants and within valid booking; otherwise abandon. If a participant changes side mid-set record actual side as unknown/mixed if not tracked; no mid-match replacement in ranked format. Grace window begins when assignment confirmed, notify organizer and expire if unavailable; do not auto-assign next without approval. Operational state changes immutable events; correction events may trigger replay but not rewriting actual played events. No new starts after close unless a new explicit authorized session or reopening ADR with preserved publications.
