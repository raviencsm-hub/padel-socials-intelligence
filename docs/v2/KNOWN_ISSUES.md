# Known issues and limits (2 December 2026)

## Live app
- Data lives on the organizer's phone with an optional account backup. A second device cannot follow a session live. (R8)
- The legacy rotation engine is what decides today. V2 is not on the live app.

## Branch `v2-integration`
- **Matchmaking has no skill input**, by design until ratings are released. Balance of ability between teams is therefore not optimised; in simulation with ratings supplied, 55 to 68% of sets were predicted balanced against a 70% target, and truly balanced sets were 23 to 32%. That target is not met even with ratings.
- **Bounded search is time-limited (300 ms)** on large fields (roughly 16 or more waiting players with 4 courts). It is deterministic in everything except where the clock stops it. The proposal used is always stored.
- **The first proposal after opening the app** takes longer (about 0.2 to 0.5 s on a laptop, not measured on a phone) because likelihood tables are built once.
- **Rating candidate has not passed its gate.** On synthetic data it is best at 52 weeks but has no reliable edge in the first 12 weeks, early calibration is poor, and first-session movements are large. No real-data validation exists; the shadow evaluation will need several hundred sets before it means anything.
- **Dense solver** in both rating engines: fine for one league (hundreds of states), not for thousands.
- **Player view is not yet on the internet.** It runs on the organizer's device. The TV live layout was checked by tests and by a non-live screenshot; a live session on a real TV has not been tried.
- **Not measured:** consecutive-set limit, behaviour on a real phone under load, concurrent organizer devices under V2 (the server path has a stale-suggestion test; the phone app is single-device).
- **Not built:** see ADR-004 and ADR-005 ("Not done, and why").
