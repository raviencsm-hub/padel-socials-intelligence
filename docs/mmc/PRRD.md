> **SUPERSEDED — kept for historical reference.** Since 2 December 2026 the Product & Engineering Blueprint V2.0 (`CLAUDE.md`, `docs/00`–`docs/20`) is authoritative. Where this document conflicts with V2, V2 wins.
>
> Superseded here: the exclusion of skill ratings (§ scope), season-total championship and its tie rules (§11), the single opportunity-credit ledger carried across Mondays and the anchor-plus-alternatives selection (§§ scheduling), the 65-minute start buffer, the 10-minute reservation expiry, and the organizer/viewer role model. Details and V2 references: `architecture-decisions/002-legacy-prrd-superseded.md`. Current state of the code against V2: `docs/v2/GAP_ANALYSIS.md`.

# Monday Morning Crew — Product Requirements and Rules Document

Version: 1.0, implementation specification for a pilot

Product: ProSmash Monday Morning Crew padel league manager

This document combines product requirements, league rules, engineering requirements and acceptance criteria. “Must” is required for the pilot. “Should” is a preference that may be adjusted with an explanation. Simulation evidence informs defaults; it does not establish real-world attendance growth, enjoyment or production reliability.

## 1. Product purpose and goals

Help an organizer run a four-Monday rotating-partner doubles league with variable attendance, variable court availability and variable full-set durations. The app must make the next useful decision during a live session and explain it clearly.

Goals, in priority order:

1. Respect actual availability: no overlapping player, coach or court assignments; honor confirmed private-booking boundaries.
2. Distribute ranked opportunities fairly among players with comparable recorded availability, while respecting voluntary recovery.
3. Give attendance a meaningful achievement incentive: returning creates more chances to earn wins.
4. Improve competitive progression and partner/opponent variety when the ready queue permits it.
5. Keep rules and recommendations understandable and auditable.
6. Measure the pilot rather than claim the simulation proves retention or skill identification.

The championship rewards ranked victories earned during the season. A separate performance display describes winning efficiency. Neither is advertised as an authoritative underlying-skill rating.

## 2. Venue facts and planning constraints

- ProSmash currently has five physical courts. The app supports Court 1 through Court 5.
- External/private bookings take priority.
- The reported arrangement is at least three courts when at least 12 people attend. Treat that as a conditional planning expectation, not an automatically confirmed reservation.
- The organizer checks with ProSmash and enters confirmed availability windows before play.
- Courts four and five may be available for a whole session, only part of it, or not at all.
- Below 12 attendees, the app must not invent a guaranteed court allocation. The organizer can enter whatever availability ProSmash actually confirms.
- The app does not book courts with ProSmash and must not claim to have done so.
- Use Asia/Manila as the default league timezone. Store timestamps as instants and preserve timezone for display and calendar calculations. Do not embed a fixed historical season date.

Example session, 10:00–14:00:

| Court | Confirmed league windows | Constraint |
|---|---|---|
| 1 | 10:00–14:00 | Core court |
| 2 | 10:00–14:00 | Core court |
| 3 | 10:00–14:00 | Core court |
| 4 | 11:00–13:00 | Private bookings outside this window |
| 5 | 10:00–12:00 and 13:00–14:00 | Separate windows; do not merge across the private booking |

Validate overlapping/conflicting windows per court. Provisional/requested windows can inform a separate planning scenario but never authorize a live assignment.

## 3. Users, access and pilot scope

### Organizer

Authenticated organizer can manage a roster, season rules, sessions, court windows, check-ins, rests, proposals, match starts, results, interruptions, corrections, exports and overrides. Every mutation is authorized on the server and scoped to the league.

### Participant / spectator

Read-only view of permitted schedule and standings. Use player display names; do not expose contact details or internal authentication data. A public/read-only link is optional; if provided it must reveal only intended read-only fields and must never authorize mutations.

### Coach

A shared schedulable resource rather than an automatically ranked participant. One coach is available in the pilot. The coach cannot be reserved or playing on two courts at once.

### Pilot scope

One club, four Mondays per season, up to five courts, roughly 12–30 players per session, with smaller/larger attendance allowed for warnings and stress testing. All production data must persist; refresh/restart must not reset a live session.

Excluded from v1: payments, venue-wide reservation integration, chat, social feeds, automatic sanctions, AI-generated decisions, Elo/Glicko skill claims, complex awards, and offline write synchronization. Read-only offline/cache display is optional; offline writes must clearly fail or remain unsubmitted, never silently succeed.

## 4. Pilot rule defaults and unresolved choices

Build the application with these explicit defaults. Do not stop development to ask the owner to resolve routine implementation choices. Make the two launch decisions below visible in season/session setup.

| Setting | Pilot default | Notes |
|---|---|---|
| Season duration | Four Mondays | Organizer chooses dates; allow rescheduling with history |
| Session length | 240 minutes | Editable before a session starts |
| Ranked format | One completed doubles full set per match | No fixed synchronized rounds |
| Main standings | Total validated ranked wins | Achievement measure |
| Ties | Shared competition rank: 1, 1, 3 | Alphabetical sorting is display only |
| Numeric ranking eligibility | At least one validated completed ranked set | Otherwise show “No ranked results” |
| Attendance qualification | None for the achievement board | Do not invent a minimum-match threshold |
| Performance display | Raw win rate and adjusted win rate, with sample counts | Does not break championship ties |
| Adjusted-rate prior | Common fixed k = 4 | Simple pilot default; not an optimized scientific constant |
| Scheduler | Flexible opportunity fairness | Mandatory most-owed player; bounded candidate pool |
| Flex tolerance | 1.0 opportunity credit | Not a one-match fairness guarantee |
| Candidate alternatives | Up to nine, in addition to the anchor | Bounded search; not a global optimum claim |
| Default court holding | Off | Eight-minute fixed holding is an experimental opt-in policy |
| Standby coaching | Off until organizer enables it for a session | Individual player consent also required |
| Ranked start buffer | 65 minutes | Visible pilot assumption; adjustable prospectively |
| Initial duration model | Lognormal median 42 minutes, log SD 0.32 | Mean ~44.2 minutes; uncalibrated venue assumption |
| Full-set boundary policy in demo | Interrupt, no ranked result | Clearly marked demo assumption |
| Automatic attendance points | None | Attendance visible separately |
| Best-win-rate award | Disabled | Needs a published qualification rule if introduced |

**Launch decision A:** Organizer confirms shared ties, or deliberately selects wins + raw-win-rate tiebreak before ranked play. Explain that an extra loss can hurt a raw-rate tiebreak even though total wins remain unchanged. Shared ties are the recommended default.

**Launch decision B:** Organizer records the venue-agreed policy for a set reaching a hard booking end. Options: interrupt with no ranked result; relocate and continue when a valid court is available; finish under an explicitly confirmed grace window. A start buffer cannot guarantee completion. Do not assume ProSmash has agreed to grace time.

These are operational configuration choices, not a reason for the coding agent to leave the app unfinished. Demo mode works with clearly labeled defaults. Live-session activation requires the organizer to choose/acknowledge the boundary and standings rules in setup.

Freeze season standings formula, tie policy, qualification and result rules before the first ranked match starts. Display the frozen rules. Operational estimates and scheduler settings may change prospectively with effective timestamps, versions, reasons and an audit trail. Never retroactively change earned credits by applying a new estimate to old intervals.

## 5. Required user journeys

### A. Prepare the season

Create a season, choose four session dates, add player display names, set/freeze standings rules, and review the concise rules page. Support roster additions without rewriting historical results.

### B. Prepare each Monday

Enter expected attendance/RSVP plans, each court's windows, confirmed/provisional status, booking boundaries, expected coach availability, duration assumptions and start buffer. Show planning forecasts separately for confirmed capacity and optional provisional scenarios.

The organizer can save a draft with incomplete data. Show exactly what must be completed to activate live ranked play.

### C. Run live play

Check players in, mark rests/returns/departures, see active courts and ready players, request a next-match recommendation, inspect its explanation, confirm/reserve it and start it. Record the full-set result when finished. React immediately when a court opens, closes or is withdrawn.

Support multiple organizer devices safely. A stale suggestion must not create a conflicting match.

### D. Correct and review

Correct a winner, score or attendance interval with a reason and impact preview. Preserve original records, rebuild affected balances/standings deterministically, and preserve actual assignments. Export event logs and pilot metrics. Never “fix” fairness by secretly changing championship points.

## 6. State machines and time accounting

### Session states

Draft → Ready → Live → Closed. Permit an explicit audited reopening for corrections; ordinary closed-session editing is disabled. “Ready” means required court/rule setup is complete, not that forecasts are guaranteed.

### Player participation states

Not checked in → Ready → Reserved → Playing ranked / Playing coach → Ready / Resting → Left.

- Resting may return to Ready. A player can request/enter rest without a championship penalty.
- Declining coaching is not a ranked refusal.
- A ranked refusal is a separate logged event. If it means voluntary unavailability, record the actual unavailable interval rather than inventing negative points.
- A player cannot be ready and playing simultaneously.
- A player cannot leave while a running match remains silently active; require an explicit interruption/withdrawal transition.
- An expected future arrival does not make the player eligible now.
- Proposals/previews alone do not reserve players.

### Court state

Closed/provisional → Open confirmed → Reserved → Occupied → Open/Closing/Closed. A known closing cutoff prevents new starts but does not invent a result for an ongoing set.

### Match state

Proposed → Reserved → In progress → Completed / Interrupted / Cancelled. Result validation is a separate status: pending / validated / corrected / voided. No ranked result is created at proposal, reservation or start.

### Four separate records

Keep these concepts distinct even if implemented using a compact event table plus projections:

1. Opportunity target/credits based on past eligibility and usable capacity.
2. Reservations, provisional assignments and delivered ranked opportunities.
3. Actual ranked/coach/partial playing minutes, ready waiting and voluntary rest minutes.
4. Validated standings appearances and wins.

A fully played set with a missing or later-voided result still consumed a physical opportunity. Editing its winner must not count that opportunity twice or erase the court time. An interrupted set retains actual minutes but creates no completed full-set result.

### Time definitions

Use authoritative server timestamps with optional separately recorded occurred-at timestamps for audited late entry. Store recorded-at as well as occurred-at. Duration calculations must use elapsed intervals, not future RSVP availability.

- Ready waiting counts only while checked in, unreserved, not playing and not voluntarily resting.
- Reservation waiting is tracked separately so a slow organizer/device does not disappear from the audit.
- Active ranked play counts toward opportunity eligibility.
- Voluntary rest, absence and coach play do not accrue ranked opportunity credit.
- A ranked reservation remains eligible for credit, but is excluded from further candidate selection.
- Store terminal waiting through departure/session closing, including players who never received another match.
- Each attendance interval must reconcile to ready wait + reserved wait + ranked play + coach play + voluntary rest + any explicitly modeled other unavailable time.

## 7. Opportunity fairness engine

The engine is deterministic for an identical ordered event history and rules version. Keep it as pure, testable domain logic independent of UI components.

For player i:

```text
O_i = accumulated opportunity credit
A_i = delivered ranked full-set opportunities + active provisional ranked debits
D_i = A_i - O_i

dO_i / dt = 4 * C_usable(t) / (mu(t) * N_eligible(t))
```

Time is in minutes. `mu` is the versioned expected full-set duration, initially approximately 44.2 minutes. `N_eligible` includes currently checked-in ready, ranked-reserved and ranked-playing players who are not voluntarily resting. It excludes coach-playing players and absent/left players. When N is zero, credit rate is zero.

`C_usable` is operational confirmed ranked-capable courts, excluding courts reserved or occupied by coaching and wholly idle courts whose remaining confirmed window is shorter than the start buffer. Players reserved for coaching are also excluded from ranked eligibility until that reservation is released. An ongoing ranked court remains contributing within its authorized availability window. Cap this supply at `floor(N_eligible / 4)`; surplus courts cannot manufacture opportunities without players. Include all relevant time boundaries when integrating; do not simply multiply the rate at the end of a long interval.

Eligible players accrue the same instantaneous rate. Courts opening/closing, rest/return, check-in/left, coaching occupancy, reservation changes and rule-version changes can alter it. A seasonal ledger persists across Mondays; absence accrues no credit.

Use completed opportunities as final debits. On reservation, create exactly one reversible provisional debit per ranked player; start does not add another. On full-set completion, convert it to a delivered debit exactly once. On cancellation before start, reverse the provisional debit. On interruption, default to refunding the provisional full-set debit while retaining physical minutes and the reason. A later result void/correction must not erase a delivered opportunity for a full set that actually occurred.

The reference simulation uses completed matches as its candidate priority debit and excludes busy players. Production reservations and separate delivered-opportunity records are intentional integrity extensions. They must preserve the reference behavior for ordinary uninterrupted play and receive additional tests for corrections/cancellations.

Opportunity credit is a scheduling estimate, not an enforceable entitlement to a fraction of a set. Equal match counts and equal court minutes cannot both be guaranteed with variable set durations. Show both measures.

## 8. Next-match selection and pairing

### Hard eligibility checks, before preferences

For a proposed start, all four players must be checked in and ready, not playing/reserved/resting/left, and have enough time before planned departure under the published buffer. The court must be confirmed, open, unreserved and have enough time before its next hard boundary. One player cannot occupy two slots. Never draw or inspect a future actual set duration to decide whether to start.

Those unreserved checks apply to a new recommendation/reservation. Starting an already accepted match must allow players/court/coach reserved by that same valid, unexpired reservation. It must reject resources reserved by another match and recheck availability/boundaries. Do not accidentally make the normal Reserved → In progress transition impossible.

### Select four

1. Calculate balances at the current server instant.
2. Sort eligible candidates by lowest D, then longest ready waiting, then stable player ID.
3. Include the first player as the mandatory anchor.
4. Take up to nine next candidates with `D <= D_anchor + tolerance`, initially tolerance 1.0.
5. Enumerate three-player combinations around the anchor, up to 84 groups.
6. Choose lexicographically by: all four have the same non-empty most recent result this Monday; then lowest achievable total historical partner-repeat count across the three team partitions; then greatest total ready waiting. Break exact ties by a stable canonical ID ordering.
7. If fewer than three alternatives meet the tolerance, fall back to the strict first four eligible players and explain why the tolerance was infeasible. Do not silently starve an otherwise feasible court.
8. If fewer than four eligible players exist, do not create a ranked match.

The app should explain: “Alex is most behind in ranked opportunities. These three players have similar opportunity balances, form a winners group, and avoid repeat partnerships.” Explanations must be generated from actual selected fields/reasons, not generic AI prose.

### Split into two teams

Evaluate the three possible doubles partitions. Use deterministic lexicographic priorities:

1. Fewest immediate former-partner repeats.
2. Fewest cumulative seasonal partner repeats.
3. Fewest repeated opponent encounters.
4. Best balance of recent result bands between teams when the selected group mixes winners and losers.
5. Best balance of observed smoothed result rates between teams, as a final tiebreak.
6. Stable canonical ID order.

Smoothed observed form can use `(wins + 0.5)/(validated matches + 1)`. Do not use simulated latent skill, inferred private ratings, or an external skill model.

Priority 4 is a deliberate product refinement from the experimental simulator, which used within-pair result-band similarity. Test it explicitly: with two winners and two losers and otherwise equal rotation costs, prefer one of each on both teams. Do not claim the exact reference progression percentages are guaranteed after this or any implementation change.

Winner/loser bands reset each Monday; seasonal partnership/opponent history and opportunity ledger do not. When four winners from two prior teams are selected, split former partners where feasible. Do not guarantee perfect winners-versus-winners, unique partners forever, or perfectly balanced teams simultaneously.

Record a ranked partner/opponent encounter exactly once when actual play starts, including an encounter that is later interrupted. A pre-start cancellation records none. Relocation does not create another encounter. Correcting/voiding a result does not erase physical encounter history; an actual participation correction may change it through audited replay. Most-recent-result bands come only from validated completed results, so a pending, coach or interrupted result supplies no new band.

### Holding and overrides

Holding is disabled by default. If implemented as an experimental feature, make its duration and reason visible and include its capacity cost in forecasts. The tested experiment held for a fixed eight minutes; an early-release variation is a different policy requiring its own tests.

Organizer overrides require a reason and must show the fairness effect. Overrides cannot bypass a busy/resting player, an unconfirmed court, the one-coach limit or authorization. Change a player's/court's real state explicitly first. Expire stale proposals/reservations, and avoid indefinite resource holds.

## 9. Coach-assisted unranked play

Default: disabled until enabled by the organizer per session. Each participating player must opt in. Coaching consent never implies consent to ranked recovery penalties.

In this organizer-controlled pilot, the organizer records per-session consent after confirming it with each player, including timestamp/source and any withdrawal. Consent is not assumed from RSVP, roster membership or a past session. Withdrawal before start releases a coaching reservation; during play it requires an explicit stop/participation transition. Participant self-service write/auth flows are outside v1 scope.

Standby recommendation requires exactly three ready, consenting players, an available coach and a confirmed eligible court. If a feasible ranked foursome is ready, rank-first dispatch takes priority. Never remove three from a ready ranked foursome merely to fill an extra court.

Even with only three ready players, a coach set can block a ranked opportunity when another court finishes. Show that tradeoff and a comparison of projected ranked output with/without the proposed coach set. Require an intentional organizer start; do not auto-dispatch coaching.

Coach matches affect actual time and resource occupancy but never ranked wins, losses, match denominator, result bands or ranked partner/opponent histories. Their actual player-time is excluded from ranked credit accrual. Keep separate coach-participation history.

If a full development court is reserved, deduct it from ranked capacity explicitly. Do not describe a development reservation as free standby capacity.

## 10. Booking boundaries, interruption and relocation

- Court/player departure start buffers are checked when recommending, accepting and starting.
- A buffer reduces overrun risk; it is never labeled a full-set completion guarantee.
- Warn about approaching hard boundaries and show ongoing matches needing organizer attention.
- At a hard boundary without recorded permission or a valid relocation, end authorization and flag the match “Boundary attention: confirm physical state.” Stop new starts on that court. Players/coach remain locked to the current match until the organizer confirms actual stop, relocation or completion; never silently mark them Ready because a timer expired. The default eventual stopped-set resolution is interruption with no ranked result.
- If the actual stoppage is entered late, store the actual end/occurred-at and the entry/recorded-at times. Do not pretend the software observed a physical stop it did not observe.
- Allow truthful entry of an actual overrun as a flagged incident with actual timestamps. Booking authorization and observed physical occupancy are separate records. Do not manufacture retroactive permission, truncate physical minutes or validate an unauthorized late result simply to make the schedule look clean. Keep time projections provisional until the physical-state incident is resolved, then replay the actual interval.
- Completion exactly at the boundary is valid. Resolve same-timestamp events deterministically: valid completion before ordinary closure; explicit earlier withdrawal still takes precedence at its actual effective time.
- A relocation requires a destination confirmed open and available at that instant, atomic resource transfer, continuation of the same match ID, preserved teams and score, and separate occupancy segments. It must not create a second match/result/opportunity.
- Grace time requires an explicit approved extension/window with a reason. It cannot overlap a confirmed private booking unless an organizer records the venue's actual permission/change.
- Sudden court withdrawal invalidates pending offers. For an active match, show an urgent interruption/relocation/approved-finish action. No further matches start on that court.

Interruption reason, elapsed playing minutes and any recovery/rest choice remain auditable. Completed historical results survive a later court loss.

## 11. Season standings and performance

Only validated results from completed ranked full sets affect the main standings. A ranked completed set has four distinct league players and exactly two winners; each earns one win. Each of the four receives one standings appearance. Coach, cancelled and unfinished matches contribute zero ranked wins/appearances.

Main default: sort by total wins descending, assign shared competition ranks. Example wins 7, 7, 5 → ranks 1, 1, 3. Display-sort tied rows by display name then stable ID without implying a tiebreak. A player with validated appearances and zero wins can have a numeric rank. A player without validated appearances displays “No ranked results.”

Show attendance, ranked wins/losses, validated appearances, raw rate, adjusted rate, delivered opportunities and ranked court minutes separately.

```text
raw rate = W / M, unavailable when M = 0
adjusted rate = (W + 0.5*k) / (M + k)
pilot common k = 4, frozen before ranked play
```

For zero results show adjusted rate as “No evidence” rather than advertising a 50% competitive standing. Do not divide by total court games, coach sets, RSVP counts or forecast opportunities.

The simulation also tested a common capacity-derived k. That is not the v1 default because a moving parameter changes scores without a player's new result. If added later, define its freeze/provisional behavior before use. Do not make k player-specific based on voluntary rests or attendance.

Losses do not subtract total wins. Rivals can still overtake an inactive player. If wins + raw-rate tiebreak is explicitly chosen, disclose that an extra loss can lower the rate and tied rank. Never describe any formula as proven to increase real attendance.

Corrections rebuild standings from validated result revisions, not incremental counters that can drift. Reconcile wins = 2 × completed validated ranked results and appearances = 4 × such results. Delivered opportunities may differ from validated appearances after a void; explain the difference.

## 12. Capacity forecasting

Provide forecasts as ranges, with input assumptions and a generated-at timestamp. Distinguish court-only gross capacity, player-constrained ranked capacity, provisional scenarios and actual completed results.

Use seeded event-driven Monte Carlo trajectories that include:

- Confirmed court windows, private-booking gaps and start buffers.
- Player arrival/departure plans and the fact that only four players can fill a ranked court.
- Simultaneous occupancy, variable full-set lengths, transition time if configured and voluntary rests.
- The active scheduler, coach policy and any holding policy, with resource limits.
- A clearly labeled uncalibrated duration model until actual venue data exists.

Do not calculate final usable ranked capacity solely as court-minutes divided by average set duration. Twelve players cannot fill five ranked doubles courts simultaneously. Short availability fragments may be unusable for full sets.

Use a configurable number of trajectories and report empirical forecast quantiles as prediction ranges, not confidence intervals for the mean. The reference used 16 per week and undercovered its nominal 90% range; do not inherit that count as an accuracy guarantee. A practical initial app target is 200 trajectories with a measured computation budget, cancellation/debouncing and no blocking of live organizer actions. Document the measured performance on the actual implementation; reduce/queue work transparently if needed.

No trajectory can see actual future set durations or unannounced court loss. Distinguish changes to known plans from uncertainty scenarios. Include policy variants in the forecast when they are enabled; no hidden assumption that holding/coaching costs zero capacity.

Use recent completed full-set durations for a proposed calibration update. Exclude truncated durations from ordinary completion-duration samples or use a documented censored-data method. Do not retroactively alter accrued credits. Keep sample count, model version and assumptions visible. With few sets, retain the stated prior model rather than invent precise calibration.

## 13. Data model and backend requirements

Use a relational database with migrations and foreign keys. A compact schema is preferable to unnecessary services. At minimum represent:

| Entity | Required meaning |
|---|---|
| League and organizer membership | Authorization scope |
| Player | Stable ID, display name, active/archive status |
| Season / SeasonPlayer | Dates, enrollment, frozen scoring rules |
| RuleVersion | Effective time, immutable settings, author and reason |
| Session | Local date/timezone, status, actual times, version |
| RSVP / Participation | Expected plans and actual attendance state |
| Court / CourtWindow | Confirmed/provisional windows, purpose, revision |
| Coach / CoachAvailability | One shared schedulable resource |
| Proposal / Reservation | Snapshot revision, players, expiry, status |
| Match / MatchPlayer | Ranked/coach type, teams, lifecycle, actual participants |
| OccupancySegment | Court/player/coach occupancy across interruptions/relocations |
| ResultRevision | Score/winner revisions, validation, reason and author |
| DomainEvent / AuditEntry | Occurred-at, recorded-at, event ID, sequence, payload version |
| OpportunityProjection | Rebuildable credit/debit and eligibility projection |

Derived projections/caches are allowed but must be rebuildable and reconciled. Do not build a heavyweight event-stream platform for one club; a relational event/audit table plus deterministic domain reducer is sufficient.

Required backend behavior:

- Server authorization for every organizer command; no trusted browser-only restrictions.
- Transactional resource reservation with uniqueness/locking sufficient to prevent concurrent overlap.
- Accepting a proposal rechecks player state, court windows, booking revision, time remaining, coach availability and rule version. Return “Availability changed—refresh” on conflict.
- Idempotency keys for reserve/start/complete/cancel/correct commands. Retrying a request never adds another win or opportunity.
- Server-generated authoritative sequence/version and stable tie ordering.
- Version-aware mutations: stale clients refresh rather than overwrite newer state.
- Persist reservation expiry; enforce expiry on commands and reconcile it after restart without relying exclusively on a browser timer.
- Validate full-set scores against the season's published set rules. Default demo format: first to six games with two-game margin, tiebreak at 6–6; completed set scores 6–0…6–4, 7–5 or 7–6 (and reverse). If a different venue format is chosen, freeze its validation rules explicitly.
- Retain originals for corrections. A result update cannot rewrite teams or physical history without a separate explicit participation correction.
- Reconnect/refetch produces the persisted current state. Realtime subscription/polling is transport, not the source of truth.
- Secrets stay server-side. No production admin bypass, credentials in source, or anonymous write endpoints.

Prefer the existing app's framework, database, auth and design system. If no app exists, a reasonable default is a TypeScript responsive web application, PostgreSQL, a conventional migration/ORM layer, established authentication, schema validation, unit/integration tests and browser acceptance tests. Choose supported compatible versions from the actual environment and official documentation; do not invent version numbers or install unrelated infrastructure.

## 14. Correction and replay rules

Preview the affected attendance intervals, opportunity balances and standings before an organizer commits a correction. Require a reason and preserve original data.

Examples:

- Check-in corrected from 10:30 to 10:00: accrue only the eligible additional past interval using the capacity and rules that were active then. Do not grant future time or reschedule historical matches.
- Late-entered rest: remove eligibility credit and ready waiting only during the corrected interval. If it conflicts with actual play, require explicit conflict resolution; never make the same player resting and playing.
- Winner corrected: update validated wins/losses, not delivered opportunities or physical minutes.
- A fully played ranked set is voided: remove its result effect while retaining the delivered opportunity and physical time, with the reason displayed.
- A cancelled reservation: no play minutes and no final opportunity/result; reverse exactly one provisional debit.
- An interrupted set: retain minutes, refund the full-set provisional debit by the pilot rule, no standings result.

An attendance/rest correction can change historical `N_eligible` and the player-supply court cap. Replay the entire affected timeline for all simultaneously eligible players, not merely the corrected player's balance. Preview all affected balances and standings. Preserve actual assignment history, original recommendation snapshots and the explanations that were valid when those decisions were made; add the correction's later accounting impact separately.

Replaying an event history twice must produce identical projections. Corrections change accounting of actual history, not who actually played in the past. Later scheduler decisions use the corrected balance prospectively.

## 15. Required screens and UX

Build for an organizer using a phone courtside. Use clear labels, large touch targets, accessible contrast, visible loading/error states and color-independent status cues.

1. **Season overview:** sessions, standings, concise frozen rules, pilot status.
2. **Session setup:** RSVP plans, court-window editor, confirmation statuses, forecasts, coach settings, required launch choices.
3. **Live dashboard:** active courts with elapsed time and booking end, ready queue, resting players, next suggested match, concise explanation, and an exception list. Show only actionable details first.
4. **Match review/start:** teams, ranked/coach label, fairness explanation, cutoff status, confirmation/reservation expiry.
5. **Result entry:** valid full-set score, winner confirmation, completion time, safe retry handling.
6. **Player history:** attendance, opportunities, ranked/coach minutes, waiting, results, partners, corrections.
7. **Standings:** achievement ranking and performance columns with shared-rank explanation. No exaggerated skill claims.
8. **Fairness/pilot review:** match counts, comparable cohorts, wait distribution, repeated partnerships, interruptions, forecast error and actual attendance return.
9. **Audit/corrections:** understandable timeline, authors, reasons, impact preview and export.

Avoid decorative complexity and dense scientific metrics on the live screen. Put formula details and historical analysis in expandable explanations/review screens. Do not expose database/transaction jargon to ordinary organizers.

## 16. Pilot metrics and interpretation

Required exports and review metrics:

- Completed ranked sets and player appearances; unranked coaching separately.
- Rank-eligible minutes, ready wait, reservation wait, rest and ranked/coach/partial playing minutes.
- Opportunity balance and delivered/provisional assignments.
- Daily max–min match gap within a strictly comparable full-session cohort; show cohort definition and size. Fewer than two players → unavailable, not zero.
- Season cohort gaps only when valid; retain sample counts.
- Gini of completed ranked appearances per eligible hour, with numerator/denominator definition.
- P50/P90/max waiting spells including terminal waits; do not confuse pooled wait quantiles with averages of session/season quantiles.
- Partner novelty/repeat rate; same-result-group rate with denominator and first-match exclusion explained.
- Interrupted starts, reason and lost minutes.
- Forecast error and observed prediction-range coverage, separated from Monte Carlo error.
- Return attendance and a simple optional player-experience response; do not turn these into automatic ranking points.

No hard universal pilot pass/fail threshold has been established. Seed dashboards with reference values as comparisons, not promises. Surface outliers and practical explanations. Organizer warnings should be based on current inputs and actual history rather than arbitrary decorative red/green scores.

## 17. Automated acceptance cases

Each critical case must have a domain/integration test; use browser tests for the representative end-to-end journeys.

### Availability and reservations

- A provisional Court 5 never receives an actual reservation.
- A court opening at 11:00 is unusable at 10:59 and usable at 11:00.
- Court 5 has two windows separated by a private booking: no new assignment may be authorized across the gap without explicit valid relocation/permission. An actual overrun can still be recorded truthfully as a flagged incident without retroactive permission or a ranked result.
- More than five physical courts and overlapping contradictory windows are rejected.
- Two organizers accept overlapping recommendations simultaneously: exactly one succeeds; the other receives a refresh conflict.
- A player/coach/court cannot be reserved or playing in two assignments, including across sessions that overlap in time.
- A stale offer after a rest or booking change is rejected/recomputed.
- An expired reservation releases resources once; refresh/restart does not preserve an eternal hold.
- Start/finish requests retried twice produce one transition/result.
- A valid unexpired reservation can start using its own reserved resources; another reservation cannot use those resources.

### Opportunity and time accounting

- Previewing a recommendation changes no permanent opportunities/results.
- Reservation adds one provisional debit; start adds zero more; completion converts to one final delivered debit; no double debit.
- Cancellation before start reverses the provisional debit with zero minutes/results.
- Resting, left, absent and coach-playing players accrue zero ranked credit.
- Ranked-playing and ranked-reserved players remain eligible for target credit, but cannot be selected again.
- Capacity credit with zero eligible players is zero; with 12 players/five courts it is capped at three simultaneous ranked groups.
- Future RSVP hours never enter elapsed fairness calculations.
- Court openings, private closures, coach occupancy and start cutoffs split integration intervals correctly.
- A versioned mean-duration change affects future intervals only.
- Terminal waiting is recorded for a player who never plays again before closing.
- Time totals reconcile to actual attendance intervals within a stated rounding tolerance.
- Same history + same rules produces identical recommendation and replayed projection.

### Selection and pairing

- The most-owed eligible player is included in a normal flexible recommendation.
- Selected alternatives are within the tolerance, or the strict fallback is explicitly identified.
- Initial result bands are empty and reset each Monday; season partner history persists.
- A feasible four-winner group splits immediate former partners when other hard constraints permit.
- With two winners/two losers, otherwise equal costs, pair one winner with one loser on each team.
- Immediate partner repeats are avoided when a valid partition exists.
- Exact ties are deterministic, not dependent on database retrieval order.
- A manual override has an author/reason and cannot silently bypass a busy/resting player or closed court.

### Coaching and boundary cases

- Four ready ranked players do not get diverted into a three-player coach match.
- Exactly three consenting ready players can receive a coach proposal if the coach/court are available and the organizer enabled it.
- Declining coaching creates no ranked refusal or negative score.
- A coach already playing/reserved cannot be scheduled elsewhere.
- Coach play creates no ranked appearances, wins, losses or result bands.
- Finish exactly at a hard boundary counts; finish after it without permission does not create a full-set ranked result.
- Sudden court loss preserves completed results and prevents new assignments there.
- A booking boundary passes without organizer input: the active players/coach stay locked, the court shows boundary attention, and no new match or invented physical stop/result is created.
- Relocation preserves one match ID, one result and four delivered opportunities, with no destination overlap.

### Results, standings and corrections

- One validated ranked set yields four appearances and two wins.
- Interrupted/cancelled/coach matches yield no ranked results.
- Wins 7,7,5 display ranks 1,1,3 regardless of alphabetical display order.
- A zero-result player has unavailable raw rate and no numeric championship rank.
- An extra loss leaves shared-wins rank unchanged with other records fixed; a raw-rate tiebreak configuration demonstrates the acknowledged possible rank drop.
- Winner correction changes wins only; full-set delivered opportunities and minutes stay unchanged.
- Preview/cancelled reservations create no partner encounter; actual starts create exactly one, including played interruptions; a result void retains that encounter and removes/replays the applicable result band.
- Voiding a completed result retains physical opportunity history.
- Backdated check-in/rest corrections replay applicable historical intervals without rescheduling the past.
- Backdated eligibility that changes the historical denominator/court cap updates every affected player's credit, with original proposal/assignment snapshots preserved.
- User input cannot validate an impossible completed set score under the frozen set rules.
- Export/replay reconciles every result, appearance, win and time interval.

### Forecasts and UI

- Twelve players cannot simultaneously fill five ranked doubles courts in a forecast.
- A 60-minute isolated court window is not counted as a feasible start with a 65-minute buffer.
- Actual future duration samples are generated only after simulated dispatch; no look-ahead filtering.
- Longer buffers trade output against interruption risk; do not force every simulation to be monotonic in a single replicate.
- Coach/holding policies affect the forecast when enabled.
- Forecast runs are seeded; same inputs/seed reproduce results; observed outcomes and forecasts have separate data paths.
- Production matchmaker never receives synthetic latent player ability.
- A 390-pixel-wide phone view supports check-in, rest/return, suggestion, reservation/start, result entry and court loss without horizontal page scrolling.
- Unauthorized/read-only users cannot invoke organizer mutations, even by sending direct requests.
- Refresh/reconnect and a second organizer device show the persisted current state without duplicate effects.

## 18. Reference evidence and regression approach

The adjacent `evidence/` folder contains the corrected v2 simulator, report, configuration, results and independent event-log validator. The v1/older three-court simulation is superseded and must not drive implementation.

Reference: 21,000 four-week seasons, 42 scenarios, 500 per scenario, seed 20261110. Read `evidence/REPORT.md` and the simulator before translating the rules.

Selected evidence, conditional on the reference assumptions:

- At 25 players/four courts, flexible selection improved same-result groups from 2.4% to 49.2%, reduced repeated partnerships from 10.1% to 1.3%, kept throughput ~71.7 ranked sets, and changed average daily comparable gap from 1.02 to 1.45.
- At 25 players, three/four/five courts produced capacity benchmarks ~8.6/11.5/13.8 sets per regular four-week attendance, under the tested live policies.
- At 20 players/five courts, disabling automatic standby coaching raised ranked output from 66.5 to 74.2 sets per season. Intentional coaching can still be chosen for development.
- An eight-minute holding policy had limited benefit at 25 players and reduced throughput. It remains optional.
- Surprise loss of two extra courts interrupted ~10.7% of starts in that stress case.
- A naive court-only forecast overstated 12-player/five-court output by ~9 sets per Monday; a player-aware forecast reduced error to ~1.
- Full-set duration and booking assumptions materially change all these values. They are not fixture numbers for a UI to hardcode.

Run a fast deterministic simulation suite in normal development/CI. Provide a separate command for the full reference-scale stress suite. Compare the actual application domain engine, not only the reference script, on 12/15/20/25/30 players, 3/4/5 courts, mixed weeks, partial windows, late arrivals, rests, coach-on/off, long sets, withdrawal, buffer sensitivity and concurrency.

The production specification adds reservation integrity, correction replay, consent, result validation and mixed-band team balancing. Document intentional differences and rerun relevant scenarios. Never tune/hardcode results merely to match published means or label a reference-only run as validation of the application implementation.

## 19. Implementation sequence and completion standard

1. Inspect the actual repository, its instructions, architecture and current tests. Preserve unrelated work. Record a short plan and requirements traceability table, then implement.
2. Build the pure domain rules and event/time accounting, migrations and seed fixtures. Cover hard invariants early.
3. Implement authenticated transactional commands and read projections. Prove concurrency/idempotency and replay.
4. Build the organizer flows and read-only standings; wire real persisted data end to end.
5. Add forecasts, explanations, fairness review, exports and seeded simulations using the same domain engine.
6. Exercise the mobile end-to-end flow, multiple organizer requests, boundary cases and seed scenarios. Fix confirmed defects.
7. Deliver local run/setup instructions, environment example, migration/seed commands, demo organizer access instructions, test commands/results, screenshots if available and an honest remaining-issues list.

Do not stop at a plan, mockup, schema, static dashboard or simulation-only proof. A completed pilot implementation must run locally, persist a whole season, support live operations, and pass the applicable acceptance checks. If environment credentials or services are missing, complete independent work, provide a concrete setup path and state precisely what was not run. Do not fabricate screenshots, test passes, deployed URLs or forecast accuracy.

Deployment, paid services and external venue communication require the owner's separate authorization. Finish a reviewable local implementation before requesting those actions. Use ordinary existing app services where already authorized; do not introduce extra services simply to make the architecture look sophisticated.
