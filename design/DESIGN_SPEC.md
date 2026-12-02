# MMC UI/UX design specification — Visual companion

## Direction
Premium athletic sports intelligence, not a booking site or generic SaaS dashboard. Bold condensed display type, restrained colors, readable sans-serif text, tabular numbers. Proposed brand: MMC / Monday Morning Crew; tagline PLAY. COMPETE. EVOLVE. Dark and light themes with identical hierarchy and semantic statuses. Dark obsidian, chalk, court green and volt accent; avoid excessive gradients and visual noise. The logo treatment is illustrative, not a final registered identity.

![Brand](assets/03-brand-system.png)

## Original inspirations (not authoritative behavior)
![Concept 1](assets/01-original-ecosystem.png)
![Concept 2](assets/02-original-mmc.png)

The boards are preserved exactly as originally shared. They contain non-V1 elements: account screens, multi-set score columns, synchronized rounds and radar traits. Do not implement these as functional requirements. Use the corrected references below and the engineering blueprint. Original visual navy is exploratory; use the obsidian/chalk/volt palette proposed in the corrected brand sheet.

## Public live homepage
![Live home](assets/04-live-home.png)
- Before the session: next event, previous champion and recent competition results.
- During the session: independent live courts, confirmed assignments, status, real elapsed times and today's standings. Do not present numeric live score unless real score events are recorded. No speculative wait ETA or unapproved matches.
- After the session: validated standings; rating recalculation may remain pending independently.
- No mandatory public player login in V1. Public information is subject to community visibility rules.

## Profile
![Profile](assets/05-player-profile.png)
Official ACR, rank when eligible, uncertainty status, publication timestamp, trend, completed matches, wins, win rate, actual court time and recent form. Tabs: Overview, Progression, Matches, Partnerships, Activity. Published history is default; retrospective estimates, if shown, are distinct. No unsupported radar traits or causal attributions. New players start at 1.00, provisional—not beginner. Never fabricate a statistic.

## Rankings
![Rankings](assets/06-rankings.png)
Victories (official champion; one point per ranked win), Skill (current ACR) and qualified Win rate are distinct. Session/day/week/month/season/lifetime filters only where relevant. Display match denominators, ties, eligibility, provisional and revision states. Use the competition rulebook's tie-breakers and frozen inputs.

## Organizer
![Organizer workflow](assets/07-organizer-flow.png)
Three primary actions: record valid completed set → review recommendation → approve/reserve. Actual start is separate when not physically starting yet. If immediate, allow combined confirm/start consistent with blueprint. Fairness explanation, protected players, constraint relaxations, alternatives and override reason available to organizer. Court independently turns over; never synchronize rounds. Prevent duplicate reservations and stale proposal execution on server. Never disclose predicted win probability publicly.

## Operational states
![States](assets/08-operational-states.png)
Loading, empty, error, offline, stale, pending, provisional and revised data need explicit labels and safe next action. Show last update. Do not invent future data. Use actual timestamps and text/icons alongside status colors.

## Components and implementation
- Public routes: Home, Live, Rankings, Players, Player Profile, History, Methodology, Court TV.
- Authenticated routes: Organizer sessions, live court control, attendance, report, corrections, owner governance.
- Reusable components: navigation, court card, score-entry sheet, proposal card, ranking table, stat metric, rating trend, status indicator, confirmation dialog, alert.
- Semantic light/dark tokens in `design-tokens.json`; check contrast for every actual text/background pair. Lime button requires dark ink. Use minimum 44 px touch targets, keyboard focus, accessible labels and reduced motion. Tabular numeric alignment. Responsive layouts: 360–430 px phones, 768 px tablet, desktop, TV.
- Protect one-handed court-side workflow. No fake UI controls in released product; all actions validated server-side and backed by real state.
- Use the approved blueprint for state transitions, score legality, access permissions, fairness, official publication and corrections. These screenshots contain illustrative synthetic names, scores and statistics. No real data import without authorization.
