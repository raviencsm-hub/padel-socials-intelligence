"""Can sigma0=0.5, tau=0.05, sigmaMatch=0.25 explain overconfident predictions and large first-session moves?
Uses my own implementation (my_acr.py). Data are generated from the MODEL'S OWN likelihood, so any
miscalibration here is caused by the prior width alone, not by model misspecification."""
import math, random, json
import numpy as np
import my_acr
from my_acr import Qset, predict, GH

print("== Worked example 1: one set from the identical prior (sigma0=.5, sigmaMatch=.25) ==")
gh = GH(24)
print("prior SD of team contrast d = sqrt(4)*sigma0 = 1.0 game-logits; a +1 SD contrast means p_game=%.3f, set win=%.3f" % (1/(1+math.exp(-1)), predict(1.0, 0, .25)))
print("prior predictive |Q-0.5|: share of random pairings the PRIOR believes are worse than 80/20:", end=' ')
z = np.random.default_rng(1).normal(0, 1.0, 200000); q = np.array([predict(d, 0, .25, 32) for d in z[:4000]]); print("%.2f" % np.mean((q > .8) | (q < .2)))
print("%-6s %-22s %-10s %-10s %-12s %-12s" % ("score", "P(score | equal teams)", "R winner", "R loser", "rematch Q", "posterior sd(d)"))
for sc in [(6, 0), (6, 1), (6, 2), (6, 3), (6, 4), (7, 5), (7, 6)]:
    L = math.exp(gh.marg(sc[0], sc[1], 0.0, .25)[0])
    r = my_acr.fit([dict(week=0, a=['A', 'B'], b=['C', 'D'], sa=sc[0], sb=sc[1])], 0)
    pr = my_acr.predict_match(r, ['A', 'B'], ['C', 'D'])
    print("%d-%d    %-22.4f %-10.3f %-10.3f %-12.3f %-12.3f" % (sc[0], sc[1], L, r['R']['A'], r['R']['C'], pr['q_set'], math.sqrt(pr['var'])))
print("\n== Worked example 2: same single 6-2, different sigma0 ==")
for s0 in (0.5, 0.35, 0.25, 0.15):
    r = my_acr.fit([dict(week=0, a=['A', 'B'], b=['C', 'D'], sa=6, sb=2)], 0, sigma0=s0)
    pr = my_acr.predict_match(r, ['A', 'B'], ['C', 'D'], sigma0=s0)
    print("sigma0=%.2f: winner rating %.3f, loser %.3f, rematch prediction %.3f" % (s0, r['R']['A'], r['R']['C'], pr['q_set']))
print("  shrinkage logic: one set carries Fisher information ~2.04 about d; prior precision of d is 1/(4 sigma0^2): 1.0 at sigma0=.5 (data weight 67%%), 4.0 at .25 (34%%), 11.1 at .15 (16%%)")

def play(d, sm, rng):
    p = 1/(1+math.exp(-(d + rng.gauss(0, sm))))
    a = b = 0
    while True:
        if a == 6 and b == 6:
            return (7, 6) if rng.random() < p else (6, 7)
        if rng.random() < p: a += 1
        else: b += 1
        if (a >= 6 or b >= 6) and abs(a-b) >= 2: return (a, b)
        if a == 7 or b == 7: return (a, b)

def experiment(s_true, sigma0, reps=120, n=12, sets1=18, sets2=18, seed=0, day_sd=0.0):
    rng = random.Random(seed)
    predfav, truefav, won, moves, ll, n_pred = [], [], [], [], 0.0, 0
    for _ in range(reps):
        skill = {f'p{i:02d}': rng.gauss(0, s_true) for i in range(n)}
        day1 = {p: rng.gauss(0, day_sd) for p in skill}; day2 = {p: rng.gauss(0, day_sd) for p in skill}
        ms = []
        for k in range(sets1):
            f = rng.sample(sorted(skill), 4)
            d = skill[f[0]]+skill[f[1]]-skill[f[2]]-skill[f[3]] + day1[f[0]]+day1[f[1]]-day1[f[2]]-day1[f[3]]
            sa, sb = play(d, .25, rng)
            ms.append(dict(week=0, a=f[:2], b=f[2:], sa=sa, sb=sb))
        r = my_acr.fit(ms, 1, sigma0=sigma0)
        moves.append(max(abs(v-1) for v in r['R'].values()))
        for k in range(sets2):
            f = rng.sample(sorted(skill), 4)
            pr = my_acr.predict_match(r, f[:2], f[2:], sigma0=sigma0)['q_set']
            d = skill[f[0]]+skill[f[1]]-skill[f[2]]-skill[f[3]] + day2[f[0]]+day2[f[1]]-day2[f[2]]-day2[f[3]]
            sa, sb = play(d, .25, rng)
            y = 1 if sa > sb else 0
            fav = max(pr, 1-pr); predfav.append(fav); won.append(y if pr >= .5 else 1-y)
            ll -= math.log(pr if y else 1-pr); n_pred += 1
    return dict(mean_pred_fav=float(np.mean(predfav)), fav_win_rate=float(np.mean(won)), logloss=ll/n_pred, coin=math.log(2), mean_max_move=float(np.mean(moves)),
                share_pred_over_80=float(np.mean(np.array(predfav) > .8)), win_rate_when_over_80=float(np.mean(np.array(won)[np.array(predfav) > .8])) if any(np.array(predfav) > .8) else None)

print("\n== Monte Carlo: 12 players, session 1 = 18 random sets, predict 18 random sets of session 2 (model's own likelihood) ==")
print("%-34s %-10s %-10s %-9s %-9s %-12s %-12s %-10s" % ("case", "pred fav", "fav won", "logloss", "(coin)", "share >80%", "won if >80%", "max |R-1|"))
res = {}
for label, s_true, s0, day in [("true SD .50, prior .50 (matched)", .5, .5, 0), ("true SD .25, prior .50", .25, .5, 0), ("true SD .15, prior .50", .15, .5, 0), ("true SD .25, prior .25 (matched)", .25, .25, 0), ("true SD .15, prior .15 (matched)", .15, .15, 0), ("true SD .25 + day SD .20, prior .50", .25, .5, .2), ("true SD .25 + day SD .20, prior .25", .25, .25, .2)]:
    e = experiment(s_true, s0, seed=42, day_sd=day); res[label] = e
    print("%-34s %-10.3f %-10.3f %-9.3f %-9.3f %-12.3f %-12s %-10.3f" % (label, e['mean_pred_fav'], e['fav_win_rate'], e['logloss'], e['coin'], e['share_pred_over_80'], ('%.3f' % e['win_rate_when_over_80']) if e['win_rate_when_over_80'] is not None else '-', e['mean_max_move']))
json.dump(res, open('acr_param_analysis.json', 'w'), indent=1)
