# 07 | UI/UX specification

Visual direction: premium, clean modern sports analytics; light and dark themes, responsive first for phone courtside use, laptop admin and fullscreen venue screen. Design system with accessible contrast, clear hierarchy, consistent typography and touch targets >=44 px; use status text/icons in addition to color. Avoid leaderboard-heavy homepage during live play. Loading, empty, error, offline, stale and provisional states explicit. Use local timezone and show last update. No fake live data; demo environment labeled.

| Screen | Primary content and actions |
|---|---|
| Home | next/current session, live CTA, previous champion, monthly leaders, latest results/movements, methodology |
| Live | active/free courts, match teams and status, upcoming confirmed players, waiting/rest statuses, live competition ranking, session time; no unapproved match publicly shown |
| Rankings | session/day/week/month/season/lifetime skill tabs; separate competition, performance and skill; filters and eligibility rules; revised/provisional/disconnected labels |
| Players | search display name, rating/status/rank, last result; public visibility rules |
| Profile | rating trend, rank movement, recent results, match/partner/opponent history, minutes played, W/L, game diff, official timestamp, evidence explanation and uncertainty status |
| History | past sessions with participants, matches, final/revised standings and rules |
| Methodology | 1.00 baseline, relative rating, wins vs skill, indirect change, provisional status, fairness priority, scoring rules/dispute path |
| Court TV | large live teams/courts/next assignments; auto refresh, timestamp, no sensitive details |
| Organizer overview | session creation/edit, select participants, actual check-in, court windows, available/rest/departed, start/pause/close |
| Organizer live | court cards, score quick input, next match suggestions, fairness reasons and queue, alternative/override reason, confirm/start, cancel, rest/return, close court |
| Admin governance | owner members/permissions, rule versions, rating jobs, audit, dispute/corrections, data export |
| Session report | utilization (booked and usable), starts/completions/incomplete, playing opportunity distribution, longest eligible waits/skips, close sets, repeated partners, overrides, warnings, solver status |

## Key flow
Organizer confirms attending list, enters booking windows, starts session. Proposal batch shows court, teams, priority explanation (e.g. waiting for first match, no repeated winning pair), expected difficulty internally and any relaxed constraint. Confirm reserves players; actual start records time (fast combined confirm/start only if physically starting). Score entry presents legal scores/tiebreak and team orientation, verifies final winner, submits result; court releases and new proposal appears. Three primary steps score → review → confirm/start, with explicit separate actual start if delayed. If stale, refresh. Undo requires correction not deletion. If no eligible quartet, state why. Never silently assign a resting or already-playing person. Grace expiry/reassign and manual fallback easily reachable. At close resolve all matches and show official points, rating pending until job succeeds; failed job retry visible to organizer.

## Accessibility and privacy
Keyboard and screen reader support, readable score contrast, not color-only ranking moves, responsive tables with sorting, clear focus, no forced animation, no public opponent win probability before match. Show provisional 1.00, not beginner. Rating changes without play label “network reassessment” and distinguish from rank movement due to other players. Show actual results; don't fabricate future assignment or exact ETA. Public only approved display names, scores, optional photos and public stats. Offer unlisted/private community modes as defined by security spec. Future milestones can use hours, first 6–0, streaks, sessions, improvement without influencing competitive ranking.
