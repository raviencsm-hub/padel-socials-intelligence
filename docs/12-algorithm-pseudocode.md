# 12 | Algorithm pseudocode and contracts

All operations have typed inputs, versioned outputs and error states. Math authority: 11; policy: 00/05; parameters: 13. No direct writes from intelligence code.

## 12.1 Event ledger and proposals

```text
on_event(event, expected_version, idempotency_key):
  authenticate and authorize scope
  transaction: lock session, check version and idempotency
  advance fairness ledger from last effective timestamp
  validate transition; append event; increment version
  enqueue outbox event; commit
  rebuild projections/reconcile if a historical effective time changed
```

```text
propose(session_snapshot, free_courts):
  validate snapshot and rules; update ledger preview (no mutation)
  eligible = waiting AND checked_in AND willing AND not reserved
  compute feasible court windows / player remaining availability
  compute protected tiers and fairness buckets (no skill inputs)
  enumerate eligible quartets per court and 3 unordered pairings
  score all legal side assignments; retain best per pairing
  evaluate exact lexicographic objective in 11.8 across all courts
  if time budget exceeded: return best feasible or deterministic fallback
  return proposal(version, expiration, assignments, explanation,
                  fairness vector, scores, relaxations, prediction version)
```

A candidate pool may prune low-priority players only after proving it preserves all protected and higher-order fairness options, or flag approximation and use fallback. Hard infeasibility differs from timeout. Fallback: choose protected first, then fairness tiers; pick legal court and four, enumerate three pairings, split winners if possible, use continuation only at fairness tie; iterate remaining courts, revalidate full batch. Avoid dropping protected players merely because greedy choice consumed their only feasible court; use small bipartite/window feasibility check or backtracking. Manual proposal follows same hard constraints. Return alternatives only if same higher-order fairness, or explicitly flag override reason and require authorization. No automatic assignment in V1.

```text
confirm(proposal_id, expected_version, request_key):
  transaction: verify organizer, version, TTL, eligibility, court windows
  reject stale or conflicting; never partly commit a joint batch
  create confirmed reservations, snapshot reasons; increment version
  publish only confirmed assignments
start(match, actual_time):
  validate reservations and actual start; freeze teams, ranked flag, rules
  freeze official/live skill, uncertainty, predictions, model/config, rationale
  debit ranked starts once; open play intervals; reset wait for starters
  update bypass counts only for waiting eligible feasible nonstarters
  reset served skip counts; keep protected unserved priority
finish(match, score, actual_end, request_key):
  validate format, orientation, actual times, state, idempotency
  close intervals; finalize authoritative revision, release reservations
  update competition and queue projections, enqueue live estimate job
  do not wait for statistical engine to finish before next proposal
```

Protected bypass: increment once per committed start dispatch batch when waiting player could feasibly be included under hard constraints and ranked slot existed. Busy, resting, too-late-for-full-set, or only canceled proposals do not count. With simultaneous starts count one bypass event, not k. If unselected despite protection due to insufficient slots, retain counter and log. If retrospective event correction, replay ledger from earliest affected event; don't change actual assignments.

## 12.2 Rating pipeline

```text
fit(as_of, data_watermark, model_version, config):
  canonicalize players and result revisions; filter official valid ranked
  sort by effective session week, match id, revision id
  build weekly player states only from entry; construct sparse contrasts
  construct objective and derivatives; deterministic initialization
  optimize; check convergence, finite values, gradient, rank and stability
  estimate covariance/contrasts; validate uncertainty diagnostics
  compute predictions / snapshots; store run metadata and checksum
  transaction: compare current authoritative watermark; if stale, supersede
  publish validated official snapshot atomically OR retain previous and alert
```

Live approximate fit may use same session prefix with no duplicate evidence. SCI uses own direct session result delta from opening baseline, no adding to live. At match start freeze the actual available prediction snapshot; if unavailable use last valid baseline with stale flag. Do not reconstruct predictions with future data. At close, publish competition independently once scores resolved; rating job retry does not alter points. Shadow runs never update public ratings or operational model. Corrections launch new fit from revised log and publish revision; old prediction/assignment/history remains.

## 12.3 Rankings

```text
select authoritative finalized valid ranked matches within period by session date
expand each match to four player rows; derive W,L,GF,GA, frozen opposition
aggregate exact counts/rational ratios; exclude zero-match players from rate board
sort by rulebook; group exact ties; if opposition unavailable for a tied group skip it
assign shared competition rank; store versioned publication and input watermark
```

## 12.4 Runtime fallback matrix

| Error | Return / action |
|---|---|
| No feasible quartet | explicit waiting reason; no reservation |
| Solver timeout | best feasible or deterministic fallback; approximate flag |
| Stale proposal | conflict + regenerate, no partial reservation |
| Rating fit failed | last official snapshot, pending banner, retry |
| Invalid covariance | no fabricated confidence, shadow/fallback mode |
| Duplicate request | same response if same payload; conflict if different payload |
| Database offline | single authoritative manual log; reconcile, never auto-merge conflicting assignments |
