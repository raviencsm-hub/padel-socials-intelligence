# MMC design system and UI implementation plan

Status: design system foundation is built and live. New player-facing screens are planned below and wait on the decisions in section 7.

Sources, in order of authority:

1. `docs/mmc/PRRD.md` — product rules, mathematics, operations. Governs behaviour.
2. `design/` — the UI/UX Design Reference V2.0 (spec, PDF, six corrected reference sheets, `design-tokens.json`). Governs appearance.
3. The two original concept boards in `design/assets/01-*` and `02-*` — inspiration only. Their account screens, multi-set score columns, synchronized rounds and radar traits are not built.

The design package also cites a "Product & Engineering Blueprint V2.0", a "V2 Mathematical Edition", a `CLAUDE.md`, and a competition rulebook. **None of these are in this repository.** Until they are added, the PRRD is the only rule source, and anything the design shows that the PRRD does not define is listed in section 7 and not built.

## 1. What is built now

| Piece | Where | Check |
|---|---|---|
| Tokens as the single source of colour, radius and spacing | `design/design-tokens.json` → `scripts/build-tokens.mjs` → `src/web/tokens.css` | `npm run tokens:check` runs on every deploy and fails if the CSS drifts from the JSON |
| Contrast for every text/background pair in both themes | `scripts/build-tokens.mjs` (`pairs()`) | 40 pairs, text ≥ 4.5:1, control outlines ≥ 3:1 |
| Light and dark themes with identical hierarchy | `src/web/tokens.css`, `ThemeToggle` in `src/web/ui.tsx` | Light by default (outdoor, courtside); the choice is remembered on the device |
| Type | Barlow Condensed (display, 600/700) and Inter (text), both open-licence and bundled; tabular numbers everywhere | No network font requests |
| Shape | 8px controls, 12px cards, 16px panels, 44px minimum touch target | `npm run audit:personal` measures every control |
| Existing screens re-themed | all of `src/web/pages/*` | 23 + 10 browser checks, 5 end-to-end tests |

### Token roles

Components use roles, never raw colours.

| Role (CSS variable) | Token | Use |
|---|---|---|
| `--page` | background | Page |
| `--panel`, `--card` | surface | Bars, sheets, cards |
| `--card-2` | derived | Quiet fills: secondary buttons, team tiles |
| `--border` | border | Decorative dividers only |
| `--border-strong` | derived | Field and outline-button edges (must reach 3:1) |
| `--text`, `--text-2` | text, muted | Body and secondary text |
| `--accent` / `--accent-ink` | primaryButton / primaryButtonText | Volt fill with dark ink: the one primary action |
| `--accent-text` | accentText | Eyebrows, court labels, selected-tab marker |
| `--ok-text` / `--ok-surface` | positive | Live, confirmed, won |
| `--bad-text` / `--bad-surface` | negative | Lost, stale, refresh required |
| `--reject` / `--reject-ink` | derived from negative | Armed delete or stop button |

Two findings from checking the proposed tokens:

- The `border` token is too faint to mark the edge of a field (1.28:1 light, 1.85:1 dark). It is kept for dividers; fields use the derived `--border-strong`.
- Volt as text on a light surface is 1.19:1 and court green is 4.12:1. Neither is used as text in light mode; `accentText` is.

## 2. Component architecture

Rules: presentation components receive plain data and callbacks. They never import `src/domain`. All mathematics stays in `src/domain` and the read models in `src/server/views.ts`.

| Component (design spec) | Status | Location |
|---|---|---|
| Navigation: top bar, bottom tabs, action bar | Built | `main.tsx` (`AppTabs`), `ui.tsx` (`ActionBar`) |
| Status indicator | Built | `ui.tsx` (`StatusPill`, `.pill.live/.ok/.bad`) |
| Confirmation dialog | Built | `ui.tsx` (`ConfirmButton`), sheets |
| Alert: refusal, fault, attention | Built | `.banner`, `.banner.attn`, `.banner.bad`, toasts |
| Court card | Built, organizer only | `pages/Live.tsx` (`CourtCard`) |
| Score-entry sheet | Built | `pages/Live.tsx` |
| Proposal card | Built | `pages/Live.tsx` (`SuggestionCard`) |
| Stat metric | Partial (`.kpi`) | to extract |
| Ranking table / rank row | Partial | `pages/Standings.tsx`, to extract |
| Form chips (W / L) | Styles only (`.form .chip`) | to build |
| Rating trend | Not built | blocked, see 7.2 |
| Public court card (read-only) | Not built | milestone M2 |

Planned layout: move shared pieces into `src/web/components/` (`CourtCard`, `ProposalCard`, `ScoreSheet`, `RankRow`, `StatMetric`, `FormChips`, `StateNotice`) so the organizer and public screens share them. This is M1 below.

## 3. Routes

| Route | Audience | Status |
|---|---|---|
| Home (next session / live / finished) | Organizer today; public in M2 | Built for organizer |
| Live court control, attendance | Organizer | Built |
| Rankings (Victories; Win rate) | Both | Victories built as "Standings"; tabs in M1 |
| Players, Player profile | Both | List and match history built; profile layout in M3 |
| History and corrections | Organizer | Built |
| Fairness review (report) | Organizer | Built |
| Methodology | Public | Built as "Rules"; rename and expand in M3 |
| Public Home / Live / Rankings without sign-in | Players | M2, needs decision 7.4 |
| Court TV | Venue screen | M4 |
| Skill ranking, rating trend | Both | Blocked, see 7.2 |
| Owner governance | Owner | Not in the PRRD, see 7.1 |

## 4. Layouts

- **Phone, 320–430px:** one column, bottom tabs, one primary action in the bottom bar.
- **Tablet, 768px:** one column at a wider measure; three-up stat tiles and court cards.
- **Desktop, 980px and up:** second column for context (courts beside the next-up card; leaders beside courts).
- **TV, 1920×1080:** no controls, no scrolling, large type, courts grid plus today's leaders, refreshes itself, shows "updated" time and a stale notice.

## 5. States

Every data view shows one of these with a label, the last update time where relevant, and a safe next step. Colour is never the only signal.

| State | Shown as | Status |
|---|---|---|
| Loading | "Opening …" | Built |
| Empty | Explains why and what to do | Built |
| Refusal | Plain message | Built |
| Fault | "Something went wrong." plus what is still safe | Built |
| Stale proposal | "This changed while you were looking." and refresh | Built |
| Provisional court | "Not confirmed yet" | Built |
| Corrected result | "Result corrected to …" in history | Built; "Revised" chip on public views in M2 |
| Court free, no four ready | Reason shown; no invented next match or time | Built |
| Court live | Real start time and minutes elapsed; no score until recorded | Built |
| Offline | Personal app works offline by design; published views show "last updated" | M2 |
| Rating pending / provisional 1.00 | — | Blocked, see 7.2 |

## 6. Roadmap

| Milestone | Scope | Depends on |
|---|---|---|
| **M0 Design foundation** (done) | Tokens, themes, type, contrast checks, existing screens re-themed | — |
| **M1 Component library and Rankings** | Extract shared components; Rankings with Victories and qualified Win rate tabs; current-leader header; "find me"; W/L form chips; rename "wins" to "victories" | Decision 7.3 |
| **M2 Public read-only pages** | Home in three states, Live courts, Rankings, opened from one link with no account; published snapshot with "updated" time and stale notice | Decision 7.4 |
| **M3 Player profile and Methodology** | Overview, Matches, Partnerships, Activity tabs from recorded data only | M1 |
| **M4 Court TV** | 1080p display of M2 data | M2 |
| **M5 Skill rating (ACR)** | Skill tab, rating trend, Progression tab, provisional and pending states | Decision 7.2 |

Organizer flow (score → review → approve/reserve, start recorded separately) already matches the reference sheet and stays as is.

### Acceptance checks added per milestone

- 320, 360, 390 and 430px: no sideways scroll; one primary action; every target ≥ 44px.
- 768px and 1280px: second column appears; nothing stretches past a readable measure.
- 1920×1080 TV: all live courts and the top eight visible without scrolling; readable from 5m (body text ≥ 28px).
- Both themes: every rendered text/background pair ≥ 4.5:1 (measured in the browser, not only from tokens).
- Keyboard: every action reachable, focus ring visible.
- Reduced motion respected.
- Public pages: no control changes anything; no sign-in asked; nothing shown that is not recorded.

## 7. Conflicts and decisions needed

Nothing below has been changed in the product rules. Each needs the owner's decision.

1. **Missing governing documents.** Blueprint V2.0, the V2 Mathematical Edition, `CLAUDE.md` and the competition rulebook are cited by the design package but are not in the repository. "Owner governance" and "community visibility rules" come from them. Please add them; until then the PRRD governs.
2. **Skill rating (ACR).** The design shows a competitive rating starting at 1.00 with provisional and pending states, a Skill ranking and a rating trend. The PRRD excludes skill ratings ("Elo/Glicko skill claims" are out of scope; neither measure "is advertised as an authoritative underlying-skill rating"). No ACR formula exists here, so nothing is shown rather than inventing one.
3. **Tie-breakers.** The design says to use "the competition rulebook's tie-breakers". The PRRD default is shared places with no tie-break, with an optional win-rate tie-break chosen before play.
4. **Public pages need published data.** The app currently keeps the league on the organizer's device. Public pages require publishing a read-only snapshot (first names, victories, sets, court assignments) to the existing Supabase project, readable by anyone with the link. That puts player names online and needs explicit approval.
5. **Period filters.** Day, week, month and lifetime views are shown; the PRRD defines a four-Monday season. Proposed: Today and Season only, until more seasons exist.
6. **"Score saved locally" offline state.** The PRRD says offline writes must clearly fail in the multi-organizer version. The personal app is local-first and already works offline, so the state applies to the published copy ("last updated"), not to score entry.
7. **Colour rule.** The earlier brief reserved green and red for approve and delete. The design reference uses green for live/confirmed/won and red for lost/stale. The reference is followed, always with a text label.
8. **Brand.** "MMC.", "THE MONDAY CLUB." and "PLAY. COMPETE. EVOLVE." are marked illustrative in the reference. The app keeps the league's own name until a wordmark is approved.
9. **Display font.** The reference says "subject to font licensing". Barlow Condensed (SIL Open Font Licence) is bundled; it can be swapped in one line.

## 8. Update: Level is built (interim formula)

Decision 7.2 was answered by the organizer: build the level now. Because the document defining the official rating has not been provided, the app uses its own clearly stated method (`src/domain/rating.ts`): team Elo on a 1.00 baseline, win or loss only, larger steps for a player's first 8 sets (provisional), recomputed from the full validated history on every read. It appears as the Level tab in Standings and a level card with trend on the player page. It never affects selection, team splits or the championship. If the official formula differs, only `rating.ts` changes and every level is recalculated from the same match history.

## 9. Update, 2 December 2026: interim Level withdrawn

Section 8 is superseded. The blueprint arrived and confirmed the interim method is not the ACR, so the Level tab and player level card were removed from the app. `src/domain/rating.ts` remains only as an unused baseline comparator. See `docs/v2/GAP_ANALYSIS.md` and `docs/v2/REMEDIATION_ROADMAP.md`.
