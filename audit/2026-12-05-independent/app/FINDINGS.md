# Independent browser audit: organizer running a four-hour social with V2 rotation ON

Auditor: independent QA subagent. Date of work: 2026-12-05. Repo `/home/user`, branch `v2-integration`, commit 5018136.
Everything below was actually executed unless marked "not tested" or "inferred". Nothing in `src/`, tests or docs was edited; no commit or push was made by me.

## 1. What was tested and how

- Built the personal (on-device) app locally and served `site/` from a small node HTTP server on localhost. Every non-localhost request was blocked and logged by the Playwright context; none occurred. No account sign-in, no backup/restore, no Supabase, no GitHub Pages.
- Browser: Playwright Chromium with `devices['iPhone 13']` emulation (390 px wide, touch). Real WebKit/iOS Safari was not available (section 8).
- Clock: Playwright fake clock installed at Mon 7 Dec 2026 09:30 Asia/Manila and fast-forwarded through the session; the app's own displayed times confirmed it.
- Only invented names: "Tester 01" to "Tester 16" plus "Tester 17 New" added mid-session.
- An independent ledger (`session.mjs`) recorded every reservation, start, finish, score, correction and every player status interval from what I did, not from app storage. `recount.mjs` compared it with every number the app showed or exported.

### Commands

```
npm run build:pages                      # exit 0, "Wrote site/ (live 726 KB) and site/practice/ (practice 716 KB)"; see build.log
cd audit/2026-12-05-independent/app
node explore.mjs                         # first look
node run-v2.mjs > run-v2.out             # full V2 scenario 09:30 -> 14:05 plus post-close phase; no step errors
node recount.mjs v2                      # -> recount-v2.json
node fairness.mjs v2                     # per-assignment fairness listing
node probe-rules-and-invalid.mjs         # reload/rule-version probe, two-tab and invalid-action probes
node probe-history.mjs                   # player page overflow probe
node probe-tabs.mjs                      # two-tab suggestion comparison
node run-legacy.mjs > run-legacy.out     # shorter legacy-rotation run
```

Page errors and console errors in all runs: 0. External requests: 0.

### Scenario actually run (V2)

4 courts (court 4 window 10:30-13:00, others 10:00-14:00), 17 players, 22 sets started. Covered: "Check in all 10", individual check-ins, late arrivals (10:20, 10:30), planned departure (12:30), rest and return, early departure, new player added mid-session (with duplicate-name warning), two courts free at once, pair change, swap on a reserved court, one manual override with reason, interrupted set (injury stop), court 3 withdrawn by the venue mid-set, late score entry ("finished earlier than now"), "Finished, score later" then late score, same-winner correction, winner-flip correction, court-4 and end-of-session start cutoffs, set still on court at 14:00, close refused then close, reopen with reason, post-close winner flip and void, close again, page reload mid-session, offline and back online, delete-session safeguards, player (view-only) view, TV screen, dark mode, Your data page, all exports.

### Legacy run (what it covered)

Legacy rotation (the default): 14 players, 11 sets started, 9 counted, check-ins, suggestions, reload mid-session, late-start warning with "reserve anyway", scores, close, standings recount. It did NOT repeat the offline, correction, player-page, two-tab or double-tap tests. This limits the "legacy too?" statements below; each one says whether it was tested or inferred.

## 2. Ledger versus app recount

Result: **points and standings are correct**. 696 comparisons, 4 mismatches, all in one derived figure (waiting minutes).

- Sets: 22 started, 18 counted, 3 interrupted (injury, court withdrawn, booking end), 1 voided after close. 36 victories from 18 counted sets. The app's own check line agrees ("36 wins from 18 counted sets... 1 played set(s) have no counted result").
- Matching my ledger exactly: victories, rank and order, shared places, win rate, games per set, session / season / month boards, full table, all 17 player pages (won/lost rows, court minutes, rest minutes), `mmc-players.csv`, `mmc-matches.csv`, player view and TV standings.
- Mismatches: "ready waiting" minutes for Tester 02, 05, 06 and 16 (app 98/85/98/98, mine 94.6/81.6/94.6/94.7). These are exactly the four players held on a reservation for about 3.4 minutes during the hold-timer test. Consistent with the app counting held-on-reservation time as waiting while my ledger stops the wait at reservation. Not traced in the code; treat as a definition difference, not a demonstrated app error.
- Definitions that differ between screens (not wrong, but unlabelled): "sets" in the waiting queue and "Sets played" in the table exclude interrupted sets; a voided set still counts as "delivered" (Tester 07: 6 started, 4 "sets", 3 counted). The delete list said "19 sets" where 18 counted.
- Publications: published once at close; the two post-close corrections made in one reopen produced one revision.
- Legacy run: 11 started, 9 counted, 14 board rows, 0 mismatches.
- Forecast shown in review: 12-17 sets, actual 19, flagged "No" (outside range).

Files: `ledger-v2.json`, `ledger-v2.csv`, `ledger-legacy.*`, `recount-v2.json`, `scraped-v2.json`, `exports-v2/`.

## 3. Defects

Severity: HIGH = wrong behaviour an organizer will hit in normal use; MEDIUM = confusing or blocks a task with a workaround; LOW = cosmetic or rare.
"Legacy?" states whether the defect also occurs with the legacy rotation (default in the live app) and whether that is tested or inferred.

### D-01 HIGH: reloading the app with V2 on silently changes the rules
- Steps: 1) More > Rules > "Switch to V2 fair rotation (preview)", confirm. 2) Go live, check in 4+ players, tap "Reserve Court N"; the card reads "Held for these players until HH:MM". 3) Reload the page. 4) Reserve again; open More > Rules.
- Observed: after reload a new rule version "Simple time rules: late starts warn instead of block; reservations do not time out" exists, recorded as made by the organizer. The hold reads "Held for these players." and is still reserved 3 minutes later (before reload it was cancelled after 2 minutes). The Rules screen shows both "you are warned... You can still start it" and "No new set is suggested with under 38 minutes... held for 2 minutes". V2 suggestions still respected the 38-minute cutoff.
- Expected: reload changes nothing; no rule version is created without an organizer action.
- Likely cause (read only): start-up migration in the local store fires whenever `bufferMode !== 'warn'`.
- Script: `node probe-rules-and-invalid.mjs`.
- Screenshots: `probe-v2-hold-timed-before-reload.png`, `probe-v2-hold-expired-after-2min.png`, `probe-v2-hold-not-timed-after-reload.png`, `probe-v2-rules-screen-after-reload.png`.
- Legacy? V2 only, INFERRED: legacy rules already use the "warn" mode so the migration condition is not met. The legacy run reloaded mid-session with no visible change, but I did not count rule versions there.

### D-02 MEDIUM: V2 suggestion changes on reload with nothing changed
- Steps: V2 on, 12 players waiting, courts open at 10:00. Note the "Next up" card. Reload (or open a second tab on the same data).
- Observed: before "Tester 10 & Tester 12 vs Tester 07 & Tester 06"; after reload "Tester 10 & Tester 09 vs Tester 05 & Tester 02" (different four). Two tabs showed different fours. Stable across polls inside one tab.
- Expected: same state gives the same suggestion.
- Script: `node run-v2.mjs` (`tests-v2.json` key `suggestionAfterReload`), `node probe-tabs.mjs`.
- Screenshots: `v2-13-now-first-suggestion.png`, `v2-25-after-reload-mid-session.png`, `probe-v2-suggestion-poll-a.png`, `probe-v2-stale-reserve-tab-b.png`.
- Legacy? V2 only, TESTED: the legacy run gave the identical suggestion after reload (`tests-legacy.json`).

### D-03 MEDIUM: player page overflows sideways and loses the tab bar
- Steps: correct a set with a long reason (about 60+ characters without a break opportunity), then Players > tap a player in that set.
- Observed: page 445-470 px wide on a 390 px screen; bottom tab bar top at 698-741 px with 664 px visible, so navigation is off-screen.
- Expected: page fits the screen width; tab bar stays visible.
- Script: `node probe-history.mjs`; measurement in `tests-v2.json` key `playerPageOverflow`.
- Screenshots: `probe-player-history-viewport.png`, `v2-81-player-history-overflow-tab-bar-off-screen.png`.
- Legacy? Expected in both, INFERRED (page layout is not rotation-specific); tested with V2 only.

### D-04 MEDIUM: second correction of the same set refused
- Steps: More > History and corrections > select a finished set > change score, reason, Preview, Commit. Without leaving, change the score of the same set again, Preview, Commit.
- Observed: "This request key was already used for a different action." Works after selecting another match and coming back.
- Expected: second correction is accepted.
- Screenshot: `v2-39-history-second-correction-same-set.png`.
- Legacy? Expected in both, INFERRED (correction form is not rotation-specific); tested with V2 only.

### D-05 MEDIUM: double tap on "Reserve Court N" starts the set
- Steps: with a suggestion showing, double tap "Reserve Court N".
- Observed: first tap reserves, second lands on "Start Court N" in the same position; the set is running before players are on court.
- Expected: second tap ignored, or Start placed elsewhere / briefly disabled.
- Screenshot: `v2-16-double-tap-reserve-started-the-set.png`.
- Legacy? Expected in both, INFERRED (same action bar; the legacy run used the same Reserve then Start buttons in the same place); double tap tested with V2 only.
- Passed alongside: double tap on "Confirm result" and on the late-score button records one result.

### D-06 MEDIUM: nothing can be recorded while offline, although data is on the device
- Steps: live session, turn the network off, tap Rest on a waiting player or confirm a set result.
- Observed: "You are offline. This change was not sent." No offline banner, nothing queued, 0 events written; nothing replayed when back online. Page reload offline works.
- Expected: on-device mode records locally (README says it works offline), or a persistent banner explains that it cannot.
- Screenshots: `v2-60-offline-now-tab.png`, `v2-61-offline-action-refused.png`, `v2-62-offline-score-refused.png`, `v2-63-offline-after-reload.png`.
- Legacy? Expected in both, INFERRED (the check is in the shared command sender); tested with V2 only.

### D-07 LOW/MEDIUM: refusals look like successes
- Steps: try to close with a set on court, or delete a live session, or act offline.
- Observed: refusal appears in the same toast style as a confirmation and disappears after about 3.5 seconds.
- Expected: distinct error style that stays until dismissed.
- Screenshots: `v2-67-close-refused-set-on-court.png`, `v2-41-delete-live-session-refused.png`.
- Legacy? Expected in both, INFERRED (shared toast component); tested with V2 only.

### D-08 LOW: player page shows scores from team A's side
- Steps: after results exist, Players > any player who played as team B.
- Observed: rows such as "Won 6-7", "Lost 7-5", "Won 4-6" (36 rows in this run). Win/loss is right.
- Expected: the player's own games first ("Won 7-6").
- Screenshot: `v2-82-player-history-page.png`.
- Legacy? Expected in both, INFERRED; player pages were recounted only in the V2 run.

### D-09 LOW: start right after a reservation made in another tab is refused
- Steps: two tabs on the same data. Reserve in tab B; within about 300 ms press Start in tab A.
- Observed: "This change conflicts with recorded history: That match no longer exists." Works after the next 4-second poll.
- Expected: start succeeds, or a clear "refreshing, try again" message.
- Screenshots: `probe-v2-two-tabs-start-refused.png`, `probe-v2-start-from-other-tab.png`.
- Legacy? Not tested with legacy; unknown.
- Passed alongside: simultaneous Reserve taps in two tabs stored one reservation.

### D-10 LOW: Rules page still describes the old picking rule after V2 is on
- Steps: switch to V2, read "How a Monday works" on the Rules page.
- Observed: text unchanged from the legacy description. Expected: describes the active rotation.
- Screenshot: `v2-04-rules-after-v2-switch.png`.
- Legacy? V2 only by definition (tested).

### D-11 LOW: misleading idle-court reasons
- Steps and observed: (a) about 12:00 with four waiting, one of them due to leave at 12:30: "Court 2 is free, but fewer than four players are waiting"; the planned-departure exclusion is not mentioned. (b) After "The venue took this court back" on court 3: "Court 3 is outside its booking" and "Court 3: the booking time has passed", next to the correct "Court 3 was taken back during a set." (c) The reasons list does not always name every idle court.
- Expected: reason names the excluded player and the real cause.
- Screenshots: `v2-45-now-court3-needs-you.png`, `v2-59-courts-1223-court4-cutoff.png`, `v2-44-courts-after-court3-withdrawn.png`.
- Legacy? (a) involves the V2 38-minute departure exclusion: V2 only, INFERRED. (b) court withdrawal wording: not tested with legacy; unknown.

### D-12 LOW: trade between running courts is offered but was never possible
- Steps: Courts > running court > "Swap a player" > pick a player on another running court.
- Observed: every attempt refused ("X was not free when the set on Court N started, so cannot have played it"). Expected: only feasible trades are offered. A successful trade was not tested (none existed).
- Screenshot: `v2-32-swap-sheet-trade-between-courts.png`.
- Legacy? Not tested with legacy; unknown.

### Observations (not classed as defects)
- The V2 2-minute hold expires silently; the card just returns to a suggestion.
- A voided set stays `completed` with an empty score in `mmc-matches.csv`.
- Finishing a set after the booking end is recorded as an overrun with no ranked result; the sheet says so before confirming (`v2-70-result-sheet-after-booking-end-overrun-warning.png`).
- Deleting a played session needs a reason of 3+ characters and two taps; an unplayed session can be deleted without a reason. After delete: 0 sessions, 0 events, 0 publications in storage; two tombstones kept and listed in History.
- Player page jargon: "Opportunity credit earned 4.27", "Rank-eligible minutes", ISO dates.

## 4. Checks that passed

- Impossible scores refused with a clear message: 6-6, 7-7, 5-3, 8-6, 6-5, 7-4, 0-0, -1-6, 6.5-3, 7-0. The result sheet only offers legal scores.
- Second result for the same set from another tab refused: "This match is already completed."
- Stale override containing a player who has since gone to rest refused: "This changed while you were looking. Tester 02 is no longer ready (resting)...".
- Resting and departed players are not offered in override or swap lists.
- Override requires a reason and shows the fairness effect ("skips Tester 04 (ahead 0.8) in favour of Tester 16 (ahead 0.5)").
- Close refused with sets on court ("Resolve 2 match(es) in progress first"); delete refused with a set on court.
- Reload mid-session kept all state and returned to the live screen.
- Court withdrawal and the 14:00 boundary both raise "Court N needs you" with finish / stop / move / extra-time choices.
- Corrections show a preview of standings changes before commit; originals kept; a closed session is read-only until reopened with a reason.
- No horizontal overflow on the other screens checked.

## 5. Fairness observations (my ledger, V2, 22 assignments)

- Winning partners kept together by the app: **0**. Drawn into the same next match and placed on opposite sides: 7 times (10:31, 11:00, 11:05, 11:12, 11:33, 11:59, 12:51).
- 8 assignments where someone with fewer sets (or the same sets and a longer wait) was left out: 11:00, 11:33, 12:08, 12:13, 12:36, 12:51, 13:07, 13:19. Most are explained by V2 measuring "sets owed for time present" (late arrivals, rested players), two courts being filled together (11:33), or the planned-departure exclusion (Tester 15 at 12:08 and 12:13). The ones an organizer would be asked about:
  - 12:51 court 2: Tester 14 (4 sets, waited 23 min) left out while Tester 02 and Tester 06 (5 sets, waited 6 min) played; the card said "next by fair share".
  - 11:00 court 2: Tester 04 (third in the app's own queue) passed over for Tester 01.
  - 12:36 court 1: Tester 14 (4 sets) left out while Tester 04 (5 sets, same wait) played.
  - 13:19 court 2: Tester 17 New (3 sets) left out while 5-set players played; he arrived at 11:05, so by time present he was level, but the screen does not say so.
- Longest waits in my ledger: Tester 16 37 min (to 12:36), Tester 14 39 min (to 13:07), Tester 03 42 min (to 13:19), once court 3 and court 4 were gone and 11 players shared two courts. App review: wait P50 5 min, P90 34 min, longest 58 min including end of session.
- Idle courts while four or more were ready: 12:00-12:23 court 3 withdrawn; 12:28-12:51 court 4 inside its 38-minute cutoff; from 13:00 court 4 window ended; last start 13:19; from 13:23 seven and from 13:46 eleven ready players had no match until 14:00. All rule or capacity constraints, not rotation errors, apart from the D-11 wording. The final 38 minutes is the largest loss of play in the session.
- Legacy run (11 assignments): 2 minor ordering issues, winners kept together 0, opposed 4.

Full listing: `node fairness.mjs v2`.

## 6. Skill rating check

A scan of every captured screen text and export name for rating / ACR / skill / Elo / "1.00"-style numbers found no per-player rating anywhere. Matches found:
- Player view, Rankings and player page: "Skill ratings are not published yet. When they launch, everyone starts at 1.00." (a notice, not a rating).
- Home: "kept apart from ... any future ratings."
- Suggestion card: "No ratings are used."; export "V2 rating check JSON (no ratings)".
- Decimals found are opportunity credit (for example 1.82) and the duration model note, not skill.

## 7. Tap counts and UX problems, ranked

Tap counts measured: check-in 2 (tile, Check in; 1 with "Check in all 10"); approve a match 2 (Reserve, Start); enter a score 3 (Set finished, score, Confirm); manual override 4 plus a typed reason; add a new player 2 plus typing; correct a score about 11 taps plus typing (leave live, Home, More, History, select match, two numbers, reason, Preview, Commit); close 2; delete 2 plus select and reason.

1. Make on-device mode usable offline, or show a permanent offline banner (D-06).
2. Stop the reload migration from rewriting rules; show the active rule set on the live screen (D-01).
3. Make the suggestion deterministic for a given state (D-02).
4. Style refusals differently and keep them until dismissed (D-07).
5. Separate Reserve and Start, or ignore a second tap for a second (D-05).
6. Score correction is too far away (about 11 taps, leaves the live screen). Add "Correct" on each row of "Finished today".
7. Explain exclusions on the suggestion card ("Tester 15 leaves 12:30, not enough time") and say why a lower-set player waits (D-11, section 5).
8. The 38-minute cutoff empties the end of the session; at the last possible start tell the organizer it is the last, and how many players will not play again.
9. Small tap targets: player names in Standings and Players are links 67-109 x 20 px; Rules radio buttons are 24 x 24 px. Raise to about 44 px.
10. Fix score orientation on player pages (D-08) and the sideways overflow (D-03).
11. Announce an expired hold.
12. Scrolling: with four courts the Now tab must be scrolled to reach the third and fourth "Set finished" buttons; the fixed action bar and tab bar take roughly 240 px of a 664 px screen.
13. Replace jargon on the player page ("Opportunity credit", "Rank-eligible minutes").

Dark mode (`v2-55` to `v2-58`, `v2-91` to `v2-93`) and the view-only player view and TV screen (`v2-51` to `v2-54`, `v2-85` to `v2-90`) rendered correctly; the player view offered no editing controls. Full-page screenshots show the fixed bars in the middle of the image; that is a capture artefact, not an app fault.

## 8. Not tested, and why

- Real iPhone / iOS Safari / Android device: only Chromium phone emulation was available; `playwright install` was not allowed.
- Server mode, public share link, multi-organizer sync: needs Postgres/Supabase, out of bounds. Only the on-device "Player view" and TV screen were tested.
- Account backup / restore: forbidden by the brief.
- Successful trade between two running courts: no feasible trade existed (D-12).
- Completing a relocation to another court and a venue extra-time approval: sheets opened and captured (`v2-47-relocate-sheet.png`), not completed.
- Coach / unranked sets; a second session in the same season; multi-week season board.
- Legacy rotation: offline, corrections, player pages, two tabs, double tap, court withdrawal were not repeated (time); see the "Legacy?" lines.
- Screen-reader and contrast measurement; widths other than 390 px; landscape.
- Real-time four-hour run (the clock was simulated).
- The waiting-minute difference in section 2 was not traced in the code.

## 9. Proposed regression scenarios

1. V2 on, reserve, reload: rule version count unchanged, hold still times out, Rules text unchanged.
2. Same stored state loaded twice (and in two tabs): identical V2 suggestion.
3. Offline in on-device mode: check-in and score are recorded, or a banner is visible and nothing looks accepted.
4. Double tap on Reserve: court is reserved, not started.
5. Two corrections of the same set in one visit both succeed.
6. Player page with a 200-character correction reason: page width equals viewport, tab bar visible.
7. Player page rows always show the player's own games first.
8. Refusal toast is visually distinct and persists.
9. Full-session recount: independent ledger equals standings, player pages and CSV, including an interrupted set, a void and a winner flip after reopen.
10. Withdrawn court is described as withdrawn, not "outside its booking".
11. Four waiting with one excluded for planned departure: the reason names the exclusion.
12. Start in tab A immediately after reserve in tab B succeeds or gives a clear message.
13. No text matching a per-player rating appears in organizer, player or TV views.
14. Each of 3-8 and 12 repeated with the legacy rotation.

## 10. Files in this folder

`FINDINGS.md`, `lib.mjs`, `session.mjs`, `run-v2.mjs`, `run-legacy.mjs`, `recount.mjs`, `fairness.mjs`, `explore.mjs`, `probe-tabs.mjs`, `probe-history.mjs`, `probe-rules-and-invalid.mjs`, `probe-rules-and-invalid.json`, `ledger-v2.json`, `ledger-v2.csv`, `ledger-legacy.json`, `ledger-legacy.csv`, `recount-v2.json`, `runlog-v2.json`, `runlog-legacy.json`, `tests-v2.json`, `tests-legacy.json`, `scraped-v2.json`, `run-v2.out`, `run-legacy.out`, `build.log`, `exports-v2/`, `screenshots/` (115 files).

## 11. Legacy confirmation run

Added after the first report, at the coordinator's request. Same local build, legacy (default) rotation never switched, 14 invented players, 3 courts, simulated 09:40-10:36, Chromium iPhone 13 emulation. 0 page errors, 0 external requests.

Command: `node legacy-confirm.mjs > legacy-confirm.out` (run twice; the second run changed one score so a team-B pair won). Results: `tests-legacy-confirm.json`. Screenshots: `screenshots/legacy-confirm-*.png`.

This replaces the "inferred" statements in section 3 for D-01 and D-03 to D-08: all are now TESTED on legacy.

| Defect | Occurs on legacy | Tested result | Evidence |
|---|---|---|---|
| D-01 reload rewrites rules (control) | No | Rule versions 1 before reload, 1 after reload, 1 at end of run; only "Pilot defaults with simple time rules", mode warn | `tests-legacy-confirm.json` key `d01` |
| D-03 player page overflow | Yes | Tester 07's page after two corrections: page 843 px wide on a 390 px screen; tab bar top at 1376 px with 664 px visible. Worse than in the V2 run (445-470 px) because the reason was longer: the correction line does not wrap at all, so width grows with the reason text | `legacy-confirm-d03-player-page-viewport.png`, `legacy-confirm-d03-d08-player-page-full.png`, key `d03` |
| D-04 second correction of same set refused | Yes | First correction saved; second in the same visit: "This request key was already used for a different action."; saved after selecting another match and back | `legacy-confirm-d04-second-correction-same-set.png`, `legacy-confirm-d04-second-correction-after-reselect.png`, key `d04` |
| D-05 double tap on Reserve starts the set | Yes | Double tap on "Reserve Court 1" gave "Court 1 started. Record the score when the set ends." and court 1 was playing | `legacy-confirm-d05-before-double-tap.png`, `legacy-confirm-d05-after-double-tap.png`, key `d05` |
| D-06 offline actions refused, no banner | Yes | Rest and Confirm result both: "You are offline. This change was not sent."; no banner text on the Now tab; 0 events written offline and 0 after reconnecting | `legacy-confirm-d06-offline-now-tab-no-banner.png`, `legacy-confirm-d06-offline-rest-refused.png`, `legacy-confirm-d06-offline-score-refused.png`, key `d06` |
| D-07 refusals styled as successes | Yes | Success toast ("Tester 13 is resting (no penalty).") and refusal toast have the same class (`toast`), background rgb(16, 21, 18), text colour and role `status`. The correction refusal in D-04 is styled the same | `legacy-confirm-d07-success-toast-online.png` against `legacy-confirm-d06-offline-rest-refused.png`, key `d07` |
| D-08 score shown from team A's side | Yes | Team-B players: Tester 12 "Won 5-7", Tester 04 "Lost 6-3", Tester 07 "Lost 7-5" | key `d08`; `legacy-confirm-d08-team-b-player-page-full.png` shows Tester 04's "Lost 6-3" row (the "Won 5-7" row is recorded as text only) |

Not repeated on legacy in this run: D-09, D-11(b) court-withdrawal wording, D-12. Those remain untested on legacy.

Reproduction steps on legacy are the same as in section 3 for each defect, without the V2 switch.
