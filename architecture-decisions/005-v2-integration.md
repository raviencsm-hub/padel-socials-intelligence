# ADR-005: V2 engines inside the app (branch `v2-integration`)

Status: PROPOSED. Nothing here is on the live app until the owner approves promotion (merge to `main`).
Date: 2 December 2026.

## Context

The owner asked for Blueprint V2.0 to be implemented milestone by milestone: Fair Rotation (M01), Adaptive Matchmaking (M02), ACR (M03), Competition (M04), public player experience (M05), with the live app kept stable, no rating exposed before validation and release approval, and no silent simplification. This record lists every choice made while integrating that the blueprint did not fix, so each can be confirmed or changed.

## Decisions taken (all reversible, all behind the V2 switch or hidden)

1. **One switch, off by default.** `rotationEngine: 'legacy' | 'v2'` is a dated rule version. With it off, the app behaves exactly as today. With it on, V2 fairness and V2 matchmaking decide suggestions, and the V2 time rules apply (38-minute cutoff that blocks, 2-minute assignment hold) per ADR-003. Switching back is another rule version.
2. **Shadow ledger.** The V2 Fair Rotation ledger follows every recorded event of every session whether or not the switch is on. If it cannot follow an event it stops, records why, and the legacy engine carries on. It never affects the legacy ledger.
3. **Matchmaking uses no skill estimate.** Official ACR is not validated or released, and the pilot must give nobody a skill advantage. The matchmaking engine is therefore given neutral skills: everyone identical, entry prior variance. Its objectives 1 to 6 (fairness tiers, winning-pair split, winner continuation at equal fairness, losing-pair split) work in full. In objective 7 the balance, compatibility, challenge and information terms are equal for every candidate, so quality separates candidates only by partner variety and opponent variety. **This is the intended optimizer running on withheld inputs, not a simplified optimizer.** Supplying published ratings later is a one-line change of input and needs release approval.
4. **Partner and opponent history** comes from ranked sets that actually started, in earlier sessions of the season and in the current session, with age in days. Sets with no recorded score still count as having been played together.
5. **Search limits in the app** differ from the reference defaults because the app computes on the organizer's phone: exact enumeration up to 20,000 assignments (reference: 400,000), then the seeded exchange search, both stopping at 300 ms (reference: 1,500 ms). Mathematical parameters are unchanged. A bounded search is labelled as such on the stored proposal. Because the stop is by wall-clock time, a bounded search is not bit-reproducible across devices; the proposal actually approved is stored with the reservation, so history replays exactly.
6. **Tie comparison at 9 decimal places.** Quality totals and per-quartet pairing choices are compared after rounding to 9 decimals in both the Python reference and the TypeScript port, so a symmetric tie is decided by the seeded tie-break and not by the last bit of a floating-point sum. This changed the Python reference (`ame.py`); its 130 tests pass and a 4-week integrated regression shows no change beyond run-to-run noise (0 violations).
7. **Rating port: exact weak-contrast detection.** The reference finds players the evidence cannot separate with a numerical SVD. The port computes the null space of the integer contrast matrix exactly (rational elimination). The two agree on all 42 fixture histories (14 with weak contrasts).
8. **Rating port: not ported.** The static and legacy-tempered comparators (reference-only, never part of V2) and SHA-256 checksums (the port uses a 106-bit non-cryptographic checksum; identifiers differ from the reference's by design and carry the `acr-ts` version).
9. **Shadow evaluation is aggregate-only.** The rating candidate is scored on real results with predictions frozen before each session, and the organizer can download the result. It contains no rating, rank or status of any player, and states when there is too little data to judge (fewer than 300 informative sets).
10. **Competition publication is local.** Standings are published at session close and re-published as a numbered revision when a correction changes them. They are stored with the league data on the device and in the account backup. They do not depend on any rating job.
11. **Public view carries a fixed, narrow set of fields**, tested against a deny-list (ratings, predictions, ledgers, suggestions, override reasons, contact details). Player pages show counts from finished sets only. Profile tabs "Progression" (rating history) and any ACR element from the design reference are omitted until ratings are released; nothing is fabricated in their place.

12. **Swaps record reality; they are not overrides of a suggestion.** `swapPlayers` writes the existing audited `participation.corrected` event (two of them for a trade between courts) with a default reason "Players swapped at the court" and an optional note. It is allowed on reserved, running and finished sets while the session is live or reopened. It warns, but does not refuse, when the swap leaves a player with protected priority waiting or puts partners who just won together on the same side: refusing would make the record wrong. Owner decision, 2 December.
13. **Replay rule for corrected reservations.** A reservation with corrected players is applied at the first instant all its players are free, no later than the set's start; otherwise the correction is rejected as impossible. Reservations without corrections replay exactly as before.
14. **Pairs are the players' choice, except winners.** Changing the pairs of a suggested four needs no reason unless it keeps together partners who just won together (locked rule: split winning partners wherever feasible); then a reason is required and stored on the reservation.
15. **Deleting a session (owner request, 5 Dec).** The locked rule says evidence is corrected by revision and never hidden. A whole-session delete is therefore limited and always on record: (a) it writes a permanent entry (name, date, attendance, sets, number of entries removed, reason, time) that is shown in History; (b) a session with any started set needs a written reason; (c) it is refused while a set is called or on court; (d) in an **official** season a session with started sets cannot be deleted at all, only corrected; (e) it is refused if the remaining sessions no longer replay cleanly. The session's events themselves are removed from the device (a backup taken earlier still holds them). Phone app only; the server mode has no delete route. Whether deletion of played pilot sessions should stay allowed after official launch is the owner's call (D31).

## Not done, and why

| Item | Why not |
|---|---|
| Official ACR publication job, live refit during sessions, Session Challenge Index feeding matchmaking | Gate not passed (see `runs/validate-2026-12-02/RESULTS.md`); needs owner release approval. Ports and contracts exist. |
| Authoritative server data (R8): migration of the phone's data, tenant security, realtime, offline reconciliation | Needs a hosting decision (cost) and an irreversible data move; both are owner approvals. The server code, schema, constraints (one active set per court and per player, idempotency keys) and 13 integration tests exist and run against a local database only. |
| Genuinely public pages on the internet | The live app keeps data on the organizer's phone; a public link needs R8. The player view and TV screen work today on the organizer's device (mirror it to a screen) and are served by the server's public link when it is deployed. |
| Sync window, interrupt/resume, unranked-versus-ranked slot rule, calibration-share target, opening-history derivation, sparse rating solver | Listed in ADR-004; unchanged. |
| Consecutive-set limit ("avoid three in a row", D19) | Tracked in the ledger, not yet an objective; not measured. |
| All-time (cross-season) and daily boards in the screens | Engine supports them; screens show session, week, month, season and win rate. |
| Opposition-strength tie-break | Needs published pre-match ratings. |

## Decisions needed from the owner

1. **Promotion.** Merge `v2-integration` to the live app (V2 stays off until switched on in Rules). Recommended after the next session, not during one.
2. **When to switch V2 on for a real session.** Recommended: one practice run first, then a real session with the owner present.
3. **Early rating display (V1 from validation).** Unchanged: recommended to keep the number hidden while a player is provisional.
4. **Server hosting for R8.** Provider, budget and go-ahead for the data move.
