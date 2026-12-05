# Monday Morning Crew → Padel Socials Intelligence
## Strategic roadmap, simulation laboratory and commercial expansion

Version 1.0 · 5 December 2026 · Supplemental to Product & Engineering Blueprint V2.0 Mathematical Edition.

**Status:** proposed roadmap for review and execution, not a claim that these features have been implemented or validated. The existing constitution, mathematical specifications, operational addendum and approved competition decisions remain authoritative. Resolve contradictions explicitly; do not silently replace them.

## 01 | Strategic roadmap

Monday Morning Crew is the first operating community, research laboratory and prospective first customer of a broader subscription-based padel socials management and competitive intelligence platform. Build the product around actual operating challenges, player behavior and competitive evidence, rather than assumptions. Protect the combination of fair rotation, adaptive matchmaking, dynamic individual skill estimation and accumulated operating knowledge.

| Phase | Objective | Exit evidence |
|---|---|---|
| 01 · Simulation | Four weekly sessions with existing roster in an isolated lab | Reproducible reports, engine versions and event traces |
| 02 · Failure analysis | Work backwards from failures, correct and retest | Root causes, regression tests and held-out results |
| 03 · Identity | Google sign-in, verified identity, claim/link existing profile | Approved claim lifecycle and access-control tests |
| 04 · Self-service | Move session registration off manual WhatsApp lists | Capacity, waitlist, cancellations and check-in workflow |
| 05 · Player validation | Observe real feedback on fairness, trust and usability | Feedback linked to actual evidence and fixes |
| 06 · Product & infrastructure | Refine UX/UI, migrate and harden infrastructure | Tested migration, recovery, accessible interface |
| 07 · Multi-organizer | Independent communities and scoped organizer access | Tenant isolation, RBAC and organizer pilot |
| 08 · Commercialization | Monthly subscription for organizers | Validated willingness to pay and controlled billing |

**Guardrail:** security, server authority and tenant-aware identity start early, before exposing player accounts or external organizers. A final visual redesign and broader commercial features can follow validation. Do not wait four calendar weeks to conduct the simulation; virtual time is sufficient.

## 02 | Four-week simulation laboratory

| Parameter | Proposed configuration |
|---|---|
| Roster | Copy actual registered player IDs into a sandbox; use pseudonyms in exported reports |
| Duration | Four virtual weeks, four sessions per run |
| Courts | Three courts; four hours per session (verify against current MMC configuration) |
| Scoring | Current approved MMC one-set format, including the approved deuce/tiebreak rules |
| Ratings | Equal 1.00 neutral starting point in each independent lab run |
| Attendance | Variable attendance, late arrivals, new players, rest and departure |
| Scores | Skill-dependent stochastic outcomes; legal completed scores, realistic durations |
| Isolation | Separate credentials/storage and no production mutation or restore path |
| Repetitions | At least 100 independent four-week runs; include held-out seeds |

**Do not make winners automatically win again.** Generate results from hidden synthetic abilities, not actual ACR values, standings or winning streaks. A stronger player should win more often over varied partners, while stronger opponents, weak partnerships and temporary variability can produce losses and occasional upsets. Randomly permute synthetic archetypes across roster identities between runs so no hypothetical talent is attributed to actual people. The platform must discover the hidden abilities independently.

Run two complementary tracks: (A) actual app browser-based walkthroughs in staging/practice with isolated data, exercising real UI workflows; (B) direct deterministic engine simulation with a virtual clock, enabling large numbers of matches and controlled experiment pairs. Verify the active engine versions; a legacy scheduler or Elo comparator must never be presented as V2. Retain longer 12- and 52-week benchmarks for long-term calibration and stability; four weeks is primarily an early-learning and operational test.

## 03 | Realistic player archetypes and lab interface

The simulator uses independent synthetic traits, including baseline skill, week-to-week change, match-day volatility, fatigue, partner chemistry and attendance patterns. Simulate a consistently strong player, a steadily improving player, an inconsistent player, a developing player capable of upsets and an initially unrated strong newcomer. Archetypes are not assessments of named MMC members. Model both independent game outcomes and misspecified scenarios with correlated performance and pair chemistry; match duration should vary with score and playing style rather than be a fixed constant. Use recorded aggregate duration ranges if accessible and privacy-safe, otherwise declare assumptions. No hardcoded result overrides to favor a streak.

The lab control-center concept displays four sessions, 16 simulated hours, three courts and 100 iterations; modules are rankings, matchmaking, fair rotation, ACR and performance. It is a design concept, not a production feature. The testing harness can be CLI-based first; a lab UI is optional.

## 04 | Five intelligence models

| Model | Fundamental question | Evidence |
|---|---|---|
| Competition/ranking | Who achieved the most victories? | Reconcile wins, tie order, time windows and unequal opportunities |
| Adaptive Matchmaking (AME) | Are matches competitive and diverse? | Predicted balance, actual margins, repeated partners, cross-group calibration |
| Levelling (ACR) | Is individual skill discovered accurately? | Hidden-skill rank correlation, predictive log loss/Brier, uncertainty coverage, stability |
| Performance | Who exceeds expectations? | Frozen pre-match predictions and observed results |
| Fair Rotation (FRE) | Does everyone get equitable access? | Dual debts, actual court time, starts, waiting, bypasses, utilization |

Ranking: retain one point per completed ranked victory; session champion is highest total victories, with approved tie rules. Report unequal match exposure rather than substituting a different champion definition. Compare weekly/monthly and session standings. ACR: keep official rating, live estimate and SCI separate; score-sensitive evidence can move a rating after a loss or win in either direction, and connected historical evidence can change absent players' estimates. Everyone starts 1.00, with no subjective seeding. AME: prioritize fairness, then approved winner continuation only as a fairness tie-break; split winning partners where feasible, optimize jointly across simultaneously free courts. FRE: measure actual time and match starts relative to eligible attendance, including rest, capacity changes, late arrivals and departures.

### Performance Index — proposed candidate, not a locked rule

For player i over n completed matches, `PI_i = (1/n) × sum(y_m − q_m)` where `y_m` is 1 for a win and 0 for a loss and `q_m` is that player's team's pre-match predicted set-win probability, frozen before play. With no eligible matches or missing predictions, report unavailable; never invent probabilities. Example: six wins when eight were expected gives PI −0.20; five wins when three were expected gives PI +0.20. Record actual minus expected wins and per-match PI separately. The metric measures observed team-result performance relative to expectation, not individually attributable technical skill; use varied partnerships and display sample size. Evaluate a score-aware version later, with evidence quality and uncertainty. Do not use PI to change ACR, session champion or playing entitlement.

## 05 | Failure-first refinement

Run simulation → identify failures → reproduce exact event sequence → root cause (mathematical, operational, technical or UX) → implement correction → add regression test → repeat and compare. Record each failure in a durable register with ID, severity, run/seed, input event sequence, expected and observed behavior, affected requirement, suspected and confirmed root cause, fix, regression test and retest status. Preserve pre-fix outputs. Compare candidate changes on identical scenarios, then final independent held-out scenarios. Never optimize against held-out test sets; report newly discovered failures honestly. Investigate adverse effects on other objectives, particularly fairness.

Classify hard invariants separately from aspirational targets. Zero invalid finalized scores, duplicate points, double booking, unauthorized writes, production contamination or avoidable protected-priority violations. Treat targets such as ≥90% usable court utilization and one-match opportunity disparity where feasible as candidate acceptance targets from V2, not claims of current performance. Report exceptions and infeasibility rather than forcing impossible guarantees. Include latency, seed variability, failure frequency and missing functionality. If an engine is not integrated, mark it as blocked/unverified and test the reference engine separately; do not simulate results on paper and call them app evidence.

## 06 | Google sign-in and identity linking

Players should be able to sign in using their Google account, find or request an existing permanent player profile, and receive access only after organizer/admin approval. Preserve historical identity, match history, ratings and statistics; never automatically duplicate a player or link by name alone.

**Workflow:** authenticate Google account → verify authenticated identity → submit claim for existing profile (or request a genuinely new membership) → pending approval → organizer verifies identity and approves or rejects → link to immutable player ID → approved member gains permitted access. Google sign-in proves control of an account, not ownership of the sports profile. Use stable provider subject and internal user ID, not editable email as sole identity; enforce one active authorized claim per community player and auditable recovery if account access changes. Distinct people can share a name. Pending, rejected and revoked users receive no member privileges. Avoid exposing private contact information in profile search. Require server-side authorization, session handling, tenant scoping and audited approval/revocation before member access is enabled.

This is an extension to V1's public read-only model. Determine public visibility versus members-only detail explicitly; sign-in is required for registration and private features, not necessarily every public page. Official ACR remains hidden until launch approval.

## 07 | Self-service registration

The goal is to replace manual WhatsApp registration checks with the platform as the authoritative registration source. WhatsApp remains useful for communication and reminders.

Members view upcoming sessions, court configuration, capacity, registration status, waitlist and deadlines. They can join or cancel; the organizer can manage capacity, waitlist promotion and attendance. Recommended later enhancements include registration reminders and no-show visibility. Define clear capacity, waitlist promotion, cancellation windows and conflict handling before implementation. Use atomic registration requests to avoid overselling slots.

**Registration is not check-in.** Registering does not accrue playing entitlement. The organizer confirms physical presence, including late arrivals and actual check-in time. Session participation and player history remain distinct from authentication and account status. No automatic creation of attendance from a registration or reminder.

Illustrative member dashboard: next Monday session at ProSmash Makati, 10:00–14:00, 3 courts, 16/20 registered; join/cancel controls and current competition summary. All values shown in visuals are synthetic. ACR only shown when authorized and available.

## 08 | Real-world player validation

Collect structured optional feedback after actual sessions across fairness, competitiveness, trust, usability and enjoyment. Feedback informs product and algorithm evaluation but never directly changes competitive skill estimates or awards points. Use short surveys, observation and interviews; protect private responses and avoid unnecessary personal data. Distinguish bugs, preference differences and genuine unfairness.

| Player criticism | Evidence to investigate |
|---|---|
| I barely played | Actual playing time, eligible attendance, match debt, wait time |
| I always play with the same people | Partnership/opponent diversity |
| Matches are too easy | Predicted vs observed competitiveness and individual skill gaps |
| My rating makes no sense | Evidence, uncertainty, historical recalibration and model version |
| I won more but rank lower | Distinguish competition wins from ACR and qualified win rate |
| Signing up is complicated | Registration completion and abandonment |
| I do not know when I am playing | Queue and confirmed assignment visibility |

Define a feedback loop: capture → compare with event evidence → prioritize → fix → observe again. Track organizer time to complete a turnover, registration completion rate, reported ease and trust alongside fairness metrics. Do not publish unsupported technical ability or teamwork scores.

## 09 | Multi-organizer platform and permissions

The parent platform (Padel Socials Intelligence) hosts independent communities, each with its own players, sessions, standings and rating network. MMC is the first community; future independent organizers operate their own socials using shared engines. A single Google account can be a member of multiple communities, but membership and ratings stay community-specific. Cross-community comparability is not assumed and would require separate validation. Include a community ID in authoritative data access, enforce scope server-side, and test cross-tenant access denial. An organizer cannot manipulate the global mathematical rules or inspect another community's private records.

| Capability | Platform owner | Community organizer | Scorekeeper | Player |
|---|---|---|---|---|
| Manage platform | Yes | No | No | No |
| Manage subscription | Yes | Own | No | No |
| Create communities | Yes | Authorized | No | No |
| Create sessions | Yes | Own | No | No |
| Approve members | Yes | Own | No | No |
| Confirm attendance | Yes | Own | Delegated | No |
| Approve matches | Yes | Own | Delegated | No |
| Enter scores | Yes | Own | Delegated | No |
| Register for sessions | Member | Member | Member | Member |
| View community rankings | Scoped | Own | Scoped | Authorized |
| Manually change ACR | No | No | No | No |

Owner access is purpose-limited, audited and not a blanket justification to expose private user information. Organizer accounts are granted by the platform owner; delegated roles are scoped to community/session and revocable. The organizer's core operational role is attendance confirmation, match approval and results, with management functions only where authorized.

## 10 | Commercialization and infrastructure

Subscription SaaS: independent organizers pay monthly for a hosted community; players can initially use their approved member accounts without a separate fee. Pricing is unvalidated. Recruit a small number of organizers as design partners, test willingness to pay, and estimate support/infrastructure costs before introducing billing. Example at PHP 1,499 per community monthly: 20 communities = PHP 29,980/month or PHP 359,760/year; 50 = PHP 74,950/month or PHP 899,400/year; 100 = PHP 149,900/month or PHP 1,798,800/year. These are gross revenue scenarios, not forecasts or profit. Account for taxes, payment fees, customer support, infrastructure and churn. Test alternative pricing (e.g. PHP 499–3,999) before choosing a plan.

| Build early | Refine later |
|---|---|
| Secure authentication and role-based permissions | Premium brand and advanced animations |
| Authoritative server-side storage and safe migration | Expanded analytics and marketing site |
| Community isolation and player identity protection | Custom community branding |
| Backup, restore, offline reconciliation | Subscription checkout and billing |
| Basic usable and accessible interfaces | Full visual redesign |

Server authority, access controls and tenant isolation are prerequisites before real player/organizer access; not a final-stage security patch. Preserve live/pilot data, take verified backups, stage migrations, require approval for irreversible changes, paid infrastructure and official publication. Protect live operations with feature flags and staging. Plan privacy, retention, incident response and user data rights; no secrets in repository or report.

## 11 | Immediate execution and release gates

Four parallel workstreams: (1) intelligence — complete and validate ACR, FRE, AME, competition and proposed performance model; (2) simulation — realistic four-week lab and failure register; (3) identity — design Google authentication and profile linking; (4) architecture — authoritative server and multi-community readiness. Before evaluating integrated V2, confirm the intended engines are active. The lab may expose gaps in the legacy app, but must label them honestly. No changes to production during simulation or active sessions; no unvalidated ACR exposure.

Product evolution: internal competitive platform → player-centric community platform → commercial padel intelligence SaaS. MMC is the validation community. Confirm each milestone with measurable evidence and explicit release gates. Retain the approved constitution: equal starting ACR 1.00, independent competitive points, assisted organizer approval, fairness first, winner continuation only as fairness tie-breaker, no mixing synthetic/pilot data into official launch. Pilot history stays separate. Official launch requires owner approval after V2 validation, infrastructure and recovery checks.

**Source basis:** strategic discussion of 5 December 2026 and existing V2 project decisions. The visual concepts are illustrative reconstructions of that discussion. This addendum proposes a roadmap; it does not verify the current code, deploy changes, or run the simulation. The standalone Cowork and Code prompts accompany this document.
