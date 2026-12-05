# ADR-006: Strategic supplement (lab, Performance Index, identity, registration, multi-community)

Status: PROPOSED. Date: 5 December 2026. Branch `v2-integration`. Nothing here is deployed.

## Context

The owner added a strategic roadmap (`docs/strategy/source/`) to Blueprint V2.0: a four-week simulation lab, failure-first refinement, a candidate Performance Index, Google sign-in with profile claims, self-service registration, a feedback loop, server authority, multi-community roles and later subscriptions. The supplement says the constitution, mathematical specifications and approved decisions stay authoritative and that contradictions must be resolved openly.

## Decisions taken (reversible, isolated, none changes a locked rule)

1. **The lab drives the real engines; it is not a second implementation.** `lab/` calls `decide`, `recommend`, the session engine, season replay, competition, the rating candidate and the Performance Index. Two small hooks were added to the existing trajectory runner (`planSet`, `onDispatch`) and one to the matchmaking adviser (`configureAmeRuntime`); the app never calls them and its behaviour is unchanged (400 app tests pass).
2. **No real identifier enters the lab.** The supplement asks for a copy of the real player ids under pseudonyms. Only the roster size (16) is used; aliases are generated. This is stricter than asked and removes the question of personal data in a sandbox. If per-person attendance patterns are ever wanted, that needs the owner's permission first.
3. **Reproducibility over wall-clock realism.** In the lab the matchmaking search stops after 30,000 clock readings instead of 300 ms, so a run depends only on its seed. Latency is still measured and reported separately.
4. **Two arms on the same seeds.** `v2` uses exactly the rules the app applies when V2 is switched on; `legacy` uses the live app's rules. People, attendance and hidden abilities are identical across arms; the sets differ because the assignments differ. Rating parameters are compared on identical recorded sets, because the rating is in shadow.
5. **Development and held-out seeds.** Fixes may use development seeds only. Held-out seeds were run once on 5 December.
6. **Hard invariants and targets are separate.** A hard-invariant failure always keeps its full event trace. "Usable court time" is defined in the lab as a candidate, because docs/08 names the target without a definition.
7. **Performance Index is an offline experimental metric.** Specified in `docs/strategy/PERFORMANCE_INDEX.md`, implemented twice with parity, connected to no screen and no engine.
8. **Rating parameters are not changed.** A matched experiment (larger match variance) improved accuracy on development seeds but is not adopted; the registry value stands and the candidate stays hidden.
9. **Workstreams 3 to 7 are designs only**, in `docs/strategy/`. No sign-in, registration, feedback, migration or billing code was written.

## Contradictions with existing rules, and the proposed resolution

| # | Existing rule | Supplement | Proposed resolution (owner to decide) |
|---|---|---|---|
| 1 | `CLAUDE.md`: "public read-only"; "No data mutation from public users" | Members sign in, claim a profile, register and give feedback | Treat an approved, signed-in member as a new role, not as "public". Public pages stay read-only. A member may write only their own claim, registration and feedback; never attendance, scores, points or ratings. Needs owner approval (D32). |
| 2 | `docs/20` Gate 5: accounts and payments after official launch; stop scope expansion | Identity and registration are phases 03 and 04, before official launch | Either re-order Gate 5 or keep accounts after launch (D33). Until decided, only design and isolated work proceed. |
| 3 | `docs/19`: scorekeeper enters scores only | Matrix delegates attendance and match approval too | Keep scores-only until the owner widens it (D34). |
| 4 | ADR-003 Q1: data moves to the server at R8, after engines | Sign-in and registration need the server earlier | Staging server work can start now; no real data moves without approval (D37). |
| 5 | Roadmap: platform owner "Yes" on operations, yet "purpose-limited, audited" | — | Platform-owner access to a community's records is time-limited with a stated reason and logged (D35). |
| 6 | `CLAUDE.md`: "No autoplay/auto assignments" | Waitlist promotion is automatic | Compatible: promotion changes a registration only; court assignments still need the organizer. |
| 7 | `CLAUDE.md`: "No simulated data in real club environment" | Lab uses the real roster | Resolved by decision 2: no real ids, no path from lab output into the app. |
| 8 | Supplement: "winner continuation only as a fairness tie-break" | Same as the locked rule | No contradiction; the lab shows 0 winning pairs kept together. |
| 9 | Supplement: three courts, four hours "verify against current MMC configuration" | The app's default for a new session is three courts, 10:00 to 14:00 | Lab uses that. Owner to confirm it is the standing booking. |

## Owner decisions raised

Recorded in `docs/10-decision-register.md` as D32 to D41.

## Consequences

- The lab gives evidence for the release gates but is not validation on real play.
- F01 and F02 confirm that the rating candidate must not be released or shown; the existing gate decision stands.
- The live app is untouched.
