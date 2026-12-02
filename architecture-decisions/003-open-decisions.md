# ADR-003: Decisions required before V2 engine work

Status: proposed, awaiting owner
Date: 2 December 2026

Each item has a recommendation. None is implemented until approved.

| # | Decision | Options | Recommendation |
|---|---|---|---|
| Q1 | Where the authoritative data lives | (a) stay on the organizer's device; (b) move to the server version with Supabase | (b), in step R6. V2 public pages, roles and atomic rating publication all need a shared store. Until then the on-device app keeps running sessions. |
| Q2 | Engine language | (a) Python reference plus TypeScript production port with parity tests; (b) Python worker in production | (a). The blueprint requires standalone reference engines first. A TypeScript port keeps the engines usable in the current app and avoids a paid worker. |
| Q3 | Late starts (conflict O1) | (a) return to block, at the V2 38-minute cutoff; (b) keep warn | (a). It is the V2 rule and 38 minutes is far less restrictive than the old 65. An approved extension still allows a late set. |
| Q4 | Reservation hold (conflict O2) | (a) V2 grace of 2 minutes; (b) keep no timeout | (a) once the organizer flow shows the countdown; keep (b) for tomorrow's session. |
| Q5 | Fairness debt across weeks (conflict C5) | (a) V2: reset each session; (b) keep season carry-over | (a). It is an explicit V2 rule. |
| Q6 | Tomorrow's session data | (a) treat as pilot week 1 (observation), separate from official history; (b) official | (a), per 17 and CONST-10. Official launch starts everyone at 1.00. |
| Q7 | Stack for the server version | (a) keep TypeScript/Hono/PostgreSQL already in the repo; (b) rebuild on Next.js | (a). It is built and tested; 06 lists the stack as a proposal. |
