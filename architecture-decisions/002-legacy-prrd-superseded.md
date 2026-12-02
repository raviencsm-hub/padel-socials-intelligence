# ADR-002: Legacy PRRD superseded by Blueprint V2.0; recorded conflicts

Status: accepted by owner instruction, 2 December 2026
Context: the application was built from `docs/mmc/PRRD.md` before the V2 blueprint reached the repository. The owner has directed that the V2 constitution and specifications supersede any contradictory legacy requirement. The PRRD is kept for history.

## Decision
`CLAUDE.md` and `docs/00`–`docs/20` are authoritative. Where the PRRD conflicts, V2 wins. The code is not yet changed: each conflict below is a remediation item in `docs/v2/REMEDIATION_ROADMAP.md`.

## Conflicts between the PRRD (as built) and V2

| # | Topic | PRRD (what the code does) | V2 requirement | Source |
|---|---|---|---|---|
| C1 | Skill rating | Excluded ("no Elo/Glicko skill claims") | ACR is a core engine | 00 CONST-07, 02, 11 |
| C2 | Champion | Season board over four Mondays | Session champion = most victories; session points reset; period boards | 00 CONST-03, 05 COMP-002 |
| C3 | Tie order | Shared on wins (optional win-rate tie-break) | Wins, win %, average game differential, pre-match opposition, then shared | 05 COMP-002, 11.9 |
| C4 | Performance display | Raw and "adjusted" win rate (k = 4), no qualification | Monthly performance board, ≥12 sets across ≥3 sessions | 05, 13 |
| C5 | Fairness ledger | One time-accrued credit ledger, carried across the season | Time debt and event-based start debt; **no cross-week debt** | 04 FRE-002/003, 11.7 |
| C6 | Priority | Most-owed anchor plus up to nine alternatives within 1.0 credit | Bucketed lexicographic tiers and protected status after two bypasses | 04 FRE-003/004, 11.8 |
| C7 | Grouping | Prefer four players with the same last result | Winner continuation only at equal fairness and only for just-released winners; challenge level via SCI | 00 CONST-04/05, 03 AME-002 |
| C8 | Court filling | One court at a time | Joint optimisation of simultaneously free courts | 03 AME-004, 11.8 |
| C9 | Late starts | 65-minute start buffer | Conservative duration: 0.90 quantile, 38 minutes until 30 samples | 04 FRE-005, 13, 14 W9 |
| C10 | Reservation hold | 10-minute expiry | Proposal TTL 30 s, assignment grace 2 min | 13 |
| C11 | Session states | draft, ready, live, closed, reopened | draft, checkin_open, live, suspended, closing, closed, archived | 15 |
| C12 | Roles and store | Organizer and viewer; the live app is single-device | Owner, organizer, scorekeeper, viewer; authoritative tenant-isolated store; public read model | 06, 19 |

## Conflicts between later owner decisions and V2

These were approved by the owner on 2 December, before the blueprint was available. They now conflict with it and need a fresh decision (see ADR-003).

| # | Decision in the app today | V2 |
|---|---|---|
| O1 | Late starts warn instead of block (`bufferMode: 'warn'`) | 14 W9: do not auto-suggest a ranked set inside the cutoff |
| O2 | Reservations never time out | 13: assignment grace 2 minutes |
| O3 | App data lives on the organizer's phone | 06/19: authoritative server store; public read-only pages |

## Observations inside the blueprint (not blocking)

- 11.2 uses `h = p` for the tiebreak, an acknowledged simplification.
- 02 ACR-006: at about three sets per player per session, "established" (≥25 sets) takes roughly eight or more sessions. Most players will be provisional or developing through a four-week pilot.
- 11.8 opening tie-break uses the last four attended opening rounds. That is history, not debt, so it is consistent with "no cross-week debt".
- 06 proposes Next.js, Supabase and a Python worker as an ADR, not a locked choice. The existing code is TypeScript (Vite, Hono, PostgreSQL). See ADR-003.

## Consequences
The legacy PRRD carries a superseded notice. Tests that assert PRRD behaviour (`tests/domain/accounting.test.ts`, `selection.test.ts`) remain valid for the current code and will be replaced alongside each engine.
