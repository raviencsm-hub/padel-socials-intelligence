# 01 | Product requirements

## Purpose
A recurring padel socials operating system. Organizers select attendees and court booking windows, approve proposed doubles matches and enter results. The platform distributes opportunities fairly, discovers individual relative competitive ability from set scores, creates adaptive King of the Court challenges and publishes session/weekly/monthly/season rankings and player histories. Initial operating context: Monday Morning Crew, typically 18–20 players and three courts, 10:00–14:00 Asia/Manila; not a permanent constraint. One full set with one advantage opportunity then golden point; no forced normal match time limit. Booking windows are hard limits unless organizer explicitly extends them with permission.

## Personas and journeys
| Persona | Journey | Outcome |
|---|---|---|
| Owner | Configure community, authorize organizers, review rules, inspect audit and approve changes | Safe governance |
| Organizer (also playing) | Pick existing players → check in → open courts → approve batch → start/score → approve next → close session | Minimal phone interaction |
| Scorekeeper | Open assigned live session/court → submit validated score | No authority to allocate or alter finalized results |
| Public player/viewer | Open link → current court/status/standings → profile/history | No account required; approved public information only |

## Requirements (M = mandatory for V1; S = should; L = later)
| ID | Priority | Requirement / acceptance |
|---|---|---|
| PRD-001 | M | Create community-scoped persistent player profiles; duplicate detection, merge audited without losing match history. New player ACR exactly 1.00. |
| PRD-002 | M | Create scheduled/draft sessions with unique timezone, multiple court windows, player availability and explicit ranked/unranked format. |
| PRD-003 | M | Check-in, late arrival, planned departure, voluntary rest, withdrawal, resume; availability updates immediately. |
| PRD-004 | M | Assisted matching: propose/confirm/start separately; atomic reservation; review alternatives, reasons and fallback; do not require approval to merely view proposal. |
| PRD-005 | M | Record score with legal set validation, actual start/end, author and format; match participants immutable after start except documented abandonment. |
| PRD-006 | M | Operate asynchronous courts; multiple simultaneous openings solved jointly, no double assignments. |
| PRD-007 | M | Publish live competition points/results/courts; official skill only after successful recalibration. |
| PRD-008 | M | Session, calendar day, week, month, season and current skill boards; distinguish period points from official skill. |
| PRD-009 | M | Player profile: official rating, provisional status, uncertainty, match history, form, time, movements, partnerships; historical snapshots and explanation. |
| PRD-010 | M | Score dispute/correction workflow with original result, reason, actor, revision; replay and publish revised boards. |
| PRD-011 | M | Admin access server-enforced, tenant isolation, public read model, optional unlisted/private mode. |
| PRD-012 | M | Graceful fallback, locally queued score drafts, audit log, exports, backups and recovery. |
| PRD-013 | S | Fullscreen court display; session report (fairness, utilization, score distribution, incomplete matches). |
| PRD-014 | S | Responsive light/dark themes; accessibility; public methodology and limitations page. |
| PRD-015 | L | Player accounts, optional notifications, payment, public signup, achievements and XP, advanced partner analytics, cross-community comparisons. Collect necessary timestamps now. |

## Non-goals
No absolute global rating, manual ability overrides, medical details, external rating equivalence, tournament bracket, paid registration, or automatic promotion to higher court privileges in V1. Multi-community schema yes; one active community initially. No generative AI required at runtime. No forced synchronization between active courts. Do not imply mathematical precision beyond evidence.

## Product success
Track court minutes/booked minutes and separately usable-capacity minutes, actual vs expected ranked opportunities, longest eligible wait and protected skips, close set rate, predicted calibration, correction count, model runtime/failures, organizer turnover time, participant feedback and share of assignments accepted without override. Target under 30 seconds organizer interaction per turnover, zero integrity breaches, near equal opportunities among comparable windows. Numeric algorithm targets in validation spec are release hypotheses, not guarantees. Provide pilot after tests with real-world data; permission to use synthetic data does not authorize publishing club identities.
