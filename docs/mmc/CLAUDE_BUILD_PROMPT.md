You are the lead engineer building the Monday Morning Crew padel league manager for ProSmash. Implement the working app described in `docs/mmc/PRRD.md`.

Read that document completely, then read `docs/mmc/evidence/REPORT.md`, `docs/mmc/evidence/config.json` and the relevant simulator/validator code. The corrected simulation evidence supports the design but is not production code. Preserve the specification's distinctions between opportunity credits, actual opportunities, physical playing time and validated standings.

Start by inspecting this repository and its instructions. Reuse its framework, database, authentication, design system and conventions. Preserve unrelated changes. If this is an empty project, choose a simple supported TypeScript web stack with PostgreSQL, migrations, established authentication, schema validation and domain/integration/browser tests. Check actual dependency APIs and compatible versions; do not guess version numbers.

Give a short implementation plan and an acceptance-criteria checklist, then proceed with implementation. Do not stop after planning or a visual mockup. Deliver a persisted, usable local app with a seeded four-Monday season and an organizer workflow that works on a phone.

Product priorities:

- Five physical courts, with external bookings taking priority. Three courts at 12+ attendees is a planning expectation, never automatic confirmation. Live dispatch uses confirmed per-court time windows.
- Live player states: checked in/ready, reserved, ranked play, coach play, resting and left. React to changes during staggered full-set finishes.
- Flexible fairness: always include the eligible player most behind in opportunity balance, then choose three similarly placed players within the documented tolerance to improve progression and rotation. Use the exact selection, fallback and pairing rules in the PRRD.
- One shared coach; coaching is off until enabled, players must consent, and the organizer chooses whether its capacity cost is worthwhile. Never automatically divert a ready ranked foursome.
- Full sets create ranked results only on completion and validation. The booking-boundary policy must be explicit. A 65-minute start buffer is a visible pilot assumption, not a guarantee.
- Championship default: total wins with shared competition ranks (1,1,3). Display raw rate and a fixed-k=4 adjusted rate separately. No invented attendance points or minimum-match qualification.
- Persist actual history, make corrections auditable, and recompute projections without changing who played in the past.
- Explain each recommendation using actual reasons and values. Give the organizer useful controls without exposing technical internals.

Engineering requirements:

- Separate pure domain rules from UI and transport. The application simulation must call the same rules as live operations.
- Reserve players/court/coach atomically. Revalidate stale proposals. Use server authorization, version checks, expiring reservations and idempotent commands.
- Start/complete retries must not duplicate wins, appearances or opportunity debits. No player, court or coach can overlap another assignment.
- Use elapsed recorded eligibility, never future RSVP hours or future set durations. Keep separate ranked/coach/partial minutes and include terminal waiting.
- Opportunity debits and standings must remain separate: a corrected winner or voided result cannot erase a physically delivered opportunity.
- Forecast courts AND people with seeded event-driven trajectories, correct time windows, rests, coach/holding policies and hidden future durations. Show ranges and model assumptions, not guaranteed match counts.
- Provide migrations, deterministic seed data, environment examples, meaningful tests, exports and a complete README. Do not use browser local storage as the production source of truth or hardcode simulation means into the app.

Use the PRRD's pilot defaults without repeatedly asking for routine choices. Demo mode must work with clearly labeled assumptions. The live setup screen must let the organizer confirm the standings and venue boundary policies before activation. Freeze scoring rules before ranked play and version operational changes prospectively.

Implement and verify the critical acceptance cases, including concurrent organizer actions, retries, stale offers, court loss mid-set, finish exactly at a booking boundary, voluntary rest, coaching consent, relocation, winner corrections, backdated attendance and deterministic replay. Run seeded stress scenarios against the actual app engine; retain a separate full-scale command. Document intentional differences from the reference simulator.

Complete independent work even if an external credential is unavailable. Do not create paid services, contact ProSmash, or deploy publicly without authorization. End with what works, exact local setup/demo commands, migrations, test and simulation results actually observed, screenshots if available, remaining issues and any precise external setup needed. Be candid about checks you could not run.
