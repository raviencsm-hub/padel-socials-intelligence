# MMC — Live Operations & Production Readiness Addendum

**Supplement to Product & Engineering Blueprint V2.0.** This documents the latest attendance and demo-cleanup discussion. It does not replace the constitution, algorithm specifications or release gates. Reported deployment status is not independently verified. All visual examples use illustrative data; do not seed those records into production.

## 1. Audit of new functionality

| Functionality | Reported status | Assessment |
|---|---|---|
| New player during live session | Implemented | Correct |
| Immediate check-in | Implemented | Correct |
| Late arrival | Implemented | Correct |
| Retroactive arrival time | Implemented | Needs fairness verification |
| Voluntary rest | Implemented | Correct in principle |
| Return from rest | Implemented | Needs fairness verification |
| Early departure | Implemented | Correct |
| Planned departure | Implemented | Useful addition |
| Interrupted match | Implemented | Correct |
| Retroactive rest correction | Implemented | Useful addition |
| Duplicate name detection | Implemented | Needs refinement |
| Automatic fairness recalculation | Unverified | Important |

## 2. Late arrivals and playing entitlement

![Live attendance timeline](assets/01-attendance-timeline.png)

![Entitlement calculator](assets/02-entitlement-calculator.png)

At each interval, N is the entire eligible attendance population, including playing players; C is usable courts. If N > 0, share = min(4C, 4 floor(N/4))/N; otherwise share = 0. Multiply share by eligible interval length. Recalculate on attendance/capacity changes; no retroactive entitlement before actual arrival. The PDF includes static numerical examples.

## 3. Voluntary rest

|  | Player A | Player B |
|---|---|---|
| Arrival | 10:00 | 10:00 |
| Matches played before 11:00 | 2 | 2 |
| 11:00–11:40 | Voluntary rest | Available and waiting |
| Status at 11:40 | Returns | Still waiting |

Player B receives priority in this example, all else equal. Freeze existing debt while resting: no additional entitlement, waiting priority or bypass counts. Resume on return without resetting history.

## 4. New players and competitive ratings

![New-player metrics](assets/03-new-player-metrics.png)

A genuinely new player starts with ACR 1.00 (when officially enabled), zero session points and zero initial fairness debt; skill confidence is provisional. Returning existing players retain their identity and history. Pilot data must stay separate from official competition.

## 5. Operational exceptions

| Scenario | Expected behavior |
|---|---|
| Player checks in accidentally | Undo with an audit record. |
| Player leaves and returns later | Resume eligibility without resetting prior statistics. |
| Assigned player suddenly needs rest | Cancel or replace reservation safely. |
| Player gets injured mid-match | Record actual time; no ranked result. |
| Court finishes earlier than others | Independently generate the next match. |
| Court becomes unavailable | Recalculate available capacity. |
| Two courts finish simultaneously | Recommend compatible assignments without duplicating players. |
| Player declines a proposed match | Suspend or reconfirm eligibility; no unfair priority. |
| Two different players have identical names | Allow separate identities using permanent player IDs. |
| Organizer accidentally closes app | Restore the exact session state. |
| Phone loses internet connection | Continue recording safely; reconcile on recovery. |
| Insufficient time for another set | Prevent or warn according to active cutoff policy. |

Names are not unique identities. Use permanent IDs; duplicate warning must permit legitimately identical names. A completed early match is recorded normally; an interrupted set preserves actual time with no ranked points or evidence. On-court players must finish or stop before leaving/resting. Active legacy booking policy may warn until the V2 rotation engine and cutoff are switched on.

## 6. Live attendance control panel

![Proposed attendance panel](assets/04-attendance-control-panel.png)

Dark theme concept. Show counts, add/check-in, waiting duration, rest, return and contextual actions. Show protected priority only once supported by the actual engine. Invalidate stale proposals after attendance changes. Retain asynchronous court operation. Colors: #101512, #1C251F, #D5FA53, #A9B6AB.

## 7. Claude Code attendance prompt

See [CLAUDE_ATTENDANCE_PROMPT.md](CLAUDE_ATTENDANCE_PROMPT.md).

## Production cleanup — 1. Data policy

| Data | Required action |
|---|---|
| Demo players | Remove from live environment |
| Demo sessions | Remove |
| Demo matches and results | Remove |
| Demo rankings | Remove |
| Sample player statistics | Remove |
| Demo attendance records | Remove |
| Real registered players | Preserve |
| Real match history | Preserve |
| Application settings | Preserve |
| Mathematical test fixtures | Retain in development only |
| Demo data generation | Disable in production |

Back up first; identify proven demo records and seek approval for ambiguous records. Check existing device data and any Supabase backup. Remove auto-seeding in production and fake fallback metrics; prevent recontamination during backup restore or upgrades. Preserve real history, settings, pilot/official separation.

## Production cleanup — 2. Clean production UI

![Clean production state](assets/05-clean-production-state.png)

Display real counts, no active session if applicable, and a clear create-session action. Zero is correct only when there are zero genuine records; no reset is implied by the illustration.

## Production cleanup — 3. Claude Code prompt

See [CLAUDE_PRODUCTION_CLEANUP_PROMPT.md](CLAUDE_PRODUCTION_CLEANUP_PROMPT.md).

## Production cleanup — 4. Environment separation

| Environment | Purpose |
|---|---|
| Development | Demo players, synthetic matches and feature development. |
| Staging | Test new releases before deployment; use isolated data. |
| Production | Genuine Monday Morning Crew players and sessions only. |

Development and staging must not write to production. Verify backup/restore, real record preservation, no reseed, isolation of pilot/official data, regression tests and deployed device state before relying on the app for genuine sessions.
