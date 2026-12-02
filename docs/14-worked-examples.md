# 14 | Worked examples and test vectors

Fixtures in `fixtures/test_vectors.json`; execute `python -m unittest discover -s tests -v` from package root. These examples verify arithmetic contracts only, not complete production behavior.

## W1 — Neutral and score likelihood
A=B=C=D=1.00. d=0, p=.5, set win probability .5. Under independent-game special case, P(6–0)=.015625, P(6–4)=.123046875, P(7–5)=P(7–6)=.0615234375. All 14 scores sum to 1; reversing teams and score preserves likelihood. Score gradient for simple legacy model a-(a+b)p: +3 for 6–0, +1 for 6–4, -1 for 4–6. The score probability itself is NOT rating change. At p=.8, 7–6 is weaker than expected; at p=.3, 6–7 is stronger than expected. V2 marginal score likelihood may adjust magnitude; do not hard-code sign or rating points for any given player.

## W2 — Team comparison
A=1.80, B=.80, C=D=1.20. Products 1.44 vs 1.44; p=.5. Other pairing may be preferred for individual compatibility; do not assume identical additive public rating sums imply equality. A=1.4, B=1.2, C=1.1, D=1.0 => p=1.68/2.78; set probability is derived via legal outcomes, not p itself.

## W3 — Cross-pair discovery
Session 1: A+B beat C+D 6–2; A+C beat B+D 6–1; A+D beat B+C 6–3. A 3W/0L +12 games; B 1W/2L -4; C 1W/2L -2; D 1W/2L -6. Equal starting priors, A strongest supported by this tiny history, all provisional. Reference prototype outputs vary by model version. Do not assert exact V2 fit until implemented. Winning split when two winning pairs A+B, C+D join same next match: A+C vs B+D or A+D vs B+C.

## W4 — Historical network
A+B beat C+D in week 1, A absent week 2 while C wins with different partners. Fit using week 1 only, then using both weeks. A may move because C's historical estimate changes; not guaranteed upward. Add independent component E–H with no link; A's estimate unchanged when only E–H results change. Add weeks without new evidence; A point estimate unchanged within numerical tolerance, uncertainty grows. Test stronger tau reduces backward inference generally. Never award a fixed transitive bonus. Old published rating snapshot unchanged after recalibration; current and reconstructed snapshots may differ.

## W5 — Fair time and opportunities
18 present, 3 courts, 240 min: theoretical physical entitlement 160 min each (12/18×240). After 120 min at constant capacity, entitlement 80 min; player F with 49 actual has +31 debt, player A with 95 has -15. If 3 ranked matches start together at time 0, expected starts +2/3 for all 18, starters actual +1/debt -1/3, waiting actual 0/debt +2/3. Next single start event adds 4/18 expected for each eligible. A late arrival only earns from check-in. Voluntary rest freezes debt. Canceled proposal does not change ledger. With 13/3, initial 12 starters and M waiting: M has no starts and first feasible priority. On release A+B win; if A–D otherwise equivalent, choose M plus A,B and C or D, split A/B. If A overserved relative to losers, A rests despite win.

## W6 — Fair buckets and protection
At widths .25 starts / 5 min: match debt .50 and .62 share bucket 2; time debt 12 and 13 min share bucket 2. Same remaining fairness fields => just-released winner can break tie. Debt 1.25 is bucket 5 and outranks bucket 2 regardless of win. Negative -.01 is bucket -1, not 0. Two feasible committed bypasses creates protection; if 5 protected for 4 positions, oldest/higher skip first and remaining retains protection. Busy or declined player unavailable not counted as bypass. Winner status cannot alter any fairness bucket. An organizer rejecting 3 proposals creates zero bypasses.

## W7 — SCI and quality
Opening ACR 1.2, delta latent .4, alpha .5, cap .3 => SCI latent log(1.2)+.2; displayed challenge equivalent 1.46568. If delta 2.0, cap .3 applies. Official rating remains 1.2 until publication. Match B with q=.6 (no uncertainty) =.8. With q=.2 or .8 equiprobable, mean q=.5 but expected balance .4; this is not perfectly balanced. Side soft score preferred/either 1, mismatched .5. Weights sum to 1, all component scores bounded.

## W8 — Standings, corrections
A wins 5 of 7; B wins 4 of 5. A official session champion with 5 points, B win rate 80% (vs 71.43%). If B beats A in an independent performance board, label it separately. Points at session opening all zero. 6–4 corrected to 4–6: original revision retained; one point moves from each former winner to each new winner, no duplicate match; recompute period of original session and current ratings, preserve predictions and subsequent assignments. Monthly champion can be revised; show original publication history. An abandoned set gives no points or ACR but actual time and start opportunity count.

## W9 — Last booking window
Court ends 14:00; now 13:35, conservative duration 38 minutes; don't auto-suggest ranked full set. If extension confirmed, update window and regenerate. Actual play cutoff 14:00 if no extension; incomplete unranked even if one team leads. An optional short unranked match cannot take a feasible ranked slot. Record actual time, not time score entered.

## W10 — Concurrent mutation
Organizer A and B approve same proposal version 42. Exactly one commits, increments version to 43; other receives stale/conflict and refresh. Retried same idempotency key/payload returns prior result without duplicate; different payload same key rejected. Both courts and player reservations committed atomically or neither. Recalculation watermark 100 cannot publish after correction makes authoritative watermark 101; previous published valid run remains until new fit succeeds.
