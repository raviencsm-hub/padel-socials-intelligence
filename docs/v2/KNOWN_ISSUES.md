# Known issues and limits (2 December 2026)

## Live app
- Data lives on the organizer's phone with an optional account backup. A second device cannot follow a session live. (R8)
- The legacy rotation engine is what decides today. V2 is not on the live app.

## Branch `v2-integration`
- **Matchmaking has no skill input**, by design until ratings are released. Balance of ability between teams is therefore not optimised; in simulation with ratings supplied, 55 to 68% of sets were predicted balanced against a 70% target, and truly balanced sets were 23 to 32%. That target is not met even with ratings.
- **Bounded search is time-limited (300 ms).** Measured in this container (not on a phone): 12 players on 3 courts is solved exactly (5,775 assignments, 178 ms); 16 on 3, 20 on 4 and 30 on 5 use the bounded search and stop at 300 ms after roughly 1,300 to 2,100 assignments, a small sample of the possibilities. With neutral skills the objective is mostly about splits and variety, which a small search handles, but this has not been compared with an exact optimum at those sizes inside the app, and a phone will evaluate fewer. It is deterministic in everything except where the clock stops it. The proposal used is always stored.
- **The first proposal after opening the app** builds likelihood tables once: 462 ms measured in this container; expect several times longer on a phone (not measured).
- **Rating candidate has not passed its gate.** On synthetic data it is best at 52 weeks but has no reliable edge in the first 12 weeks, early calibration is poor, and first-session movements are large. No real-data validation exists; the shadow evaluation will need several hundred sets before it means anything.
- **Dense solver** in both rating engines: fine for one league (hundreds of states), not for thousands.
- **Player view is not yet on the internet.** It runs on the organizer's device. The TV live layout was checked by tests and by a non-live screenshot; a live session on a real TV has not been tried.
- **Not measured:** consecutive-set limit, behaviour on a real phone under load, concurrent organizer devices under V2 (the server path has a stale-suggestion test; the phone app is single-device).
- **Not built:** see ADR-004 and ADR-005 ("Not done, and why").
- **Deleting a session removes its entries from the device.** Only the deletion record remains (plus any earlier backup). Not available in server mode. Not tried on a real phone.
- **Lab findings (synthetic, 5 Dec; `docs/strategy/LAB_FAILURE_REGISTER.md`):** the rating candidate is overconfident and less accurate than simple Elo in weeks 2 to 4 (F01); first-session rating movement is very large (F02); under V2 a two-set gap among full-session players appears in about one session in fourteen (F03); nearly half of sets send the same group straight back on (F04); V2 leaves about 58 court-minutes per session unused before the end (F05).
- **Lab limits:** no browser walkthrough with V2 on; no simulation of two devices, lost connection, court loss, coaching, swaps or deletion; set length is an assumption, not club data.
