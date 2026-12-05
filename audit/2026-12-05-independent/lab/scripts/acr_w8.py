#!/usr/bin/env python3
"""(1) Rating-parameter diagnostics on the identical recounted sets (dev for choosing, held-out for confirming).
(2) Eight-session trends of the candidate vs score-aware Elo (K=0.02, frozen per session), all scenarios."""
import pandas as pd, numpy as np, math, glob, os
from scipy.stats import spearmanr
sig = lambda z: 1 / (1 + np.exp(-z))
def set_win(p):
    q = 1 - p
    return sum(math.comb(5 + l, l) * p**6 * q**l for l in range(5)) + math.comb(10, 5) * p**5 * q**5 * (p * p + 2 * p * q * p)
def ll(p, y):
    p = np.clip(p, 1e-12, 1 - 1e-12); return -(y * np.log(p) + (1 - y) * np.log(1 - p))
lg = lambda p: np.log(np.clip(p, 1e-9, 1 - 1e-9) / (1 - np.clip(p, 1e-9, 1 - 1e-9)))
def slope(p, y):
    bs = np.linspace(0.1, 2.5, 241); z = lg(p); return bs[np.argmin([ll(sig(b * z), y).mean() for b in bs])]
def elo_score(d, K=0.02):
    out = np.empty(len(d)); i = 0
    for _, run in d.groupby(['seed', 'engine'], sort=False):
        r = {}
        for _, wk in run.groupby('week', sort=True):
            base = dict(r)
            for a1, a2, b1, b2, gA, gB in zip(wk.a1, wk.a2, wk.b1, wk.b2, wk.gamesA, wk.gamesB):
                pg = sig(base.get(a1, 0) + base.get(a2, 0) - base.get(b1, 0) - base.get(b2, 0)); out[i] = set_win(pg); i += 1
                dl = K * (gA - (gA + gB) * pg)
                for x in (a1, a2): r[x] = r.get(x, 0) + dl
                for x in (b1, b2): r[x] = r.get(x, 0) - dl
    return out
def load(rec, acr):
    s = pd.read_csv(f'{rec}/sets.csv'); s = s[s.final == 1]
    a = pd.read_csv(f'{acr}/acr_predictions.csv')
    d = s.merge(a[['seed', 'engine', 'match', 'pA', 'wonA']], on=['seed', 'engine', 'match']).sort_values(['seed', 'engine', 'week', 'start_min', 'match']).reset_index(drop=True)
    d['y'] = d.wonA; return d
rows = []
cfgs = {'0': 'default sigma0 0.5, tau 0.05, sigmaMatch 0.25'}
for l in open('raw/acr-exp-configs.txt'):
    k, v = l.strip().split(' ', 1); cfgs[k] = v
for k, v in cfgs.items():
    for s in ['dev', 'heldout']:
        d = load(f'raw/recount-{s}', f'raw/acr-{s}' if k == '0' else f'raw/acr-exp/{s}-{k}'); m = d.week > 1
        e = pd.read_csv((f'raw/acr-{s}' if k == '0' else f'raw/acr-exp/{s}-{k}') + '/acr_estimates.csv'); w1 = e[e.afterWeek == 1]; w4 = e[e.afterWeek == 4]
        xc = w1.x - w1.groupby(['seed', 'engine']).x.transform('mean'); tc = w1.hiddenSkill - w1.groupby(['seed', 'engine']).hiddenSkill.transform('mean')
        rows.append(dict(config=v, seedset=s, logloss_w2plus=ll(d.pA[m], d.y[m]).mean(), ind=ll(d.pA, d.y)[m & (d.generator == 'independent')].mean(), mis=ll(d.pA, d.y)[m & (d.generator == 'misspecified')].mean(), calibration_slope=slope(d.pA[m].values, d.y[m].values),
                         elo_score=ll(elo_score(d), d.y)[m].mean(), first_session_max_move_mean=w1.assign(a=(w1.rating - 1).abs()).groupby(['seed', 'engine']).a.max().mean(), slope_truth_on_estimate_w1=np.polyfit(xc, tc, 1)[0],
                         spearman_w4=w4.groupby(['seed', 'engine']).apply(lambda g: spearmanr(g.x, g.hiddenSkill)[0], include_groups=False).mean()))
E1 = pd.DataFrame(rows); E1.to_csv('tables/acr_parameter_diagnostics.csv', index=False)
pd.set_option('display.width', 250); print(E1.round(4).to_string(index=False))
out = []
for d_ in sorted(glob.glob('raw/stress-acr/w8-*')):
    n = os.path.basename(d_); d = load(f'raw/stress-recount/{n}', d_); d['pe'] = elo_score(d); d['ll_a'] = ll(d.pA, d.y); d['ll_e'] = ll(d.pe, d.y)
    e = pd.read_csv(f'{d_}/acr_estimates.csv')
    sp = e.groupby(['seed', 'engine', 'afterWeek']).apply(lambda g: pd.Series(dict(sp=spearmanr(g.x, g.hiddenSkill)[0], cov=((g.x - g.x.mean() - (g.hiddenSkill - g.hiddenSkill.mean())).abs() <= 1.96 * g.sigma).mean(), sigma=g.sigma.mean(), maxmove=(g.rating - 1).abs().max())), include_groups=False).reset_index().groupby('afterWeek').mean(numeric_only=True)
    for w, g in d.groupby('week'):
        fav = np.maximum(g.pA, 1 - g.pA); hit = np.where(g.pA >= 0.5, g.y, 1 - g.y)
        out.append(dict(scenario=n, week=w, sets=len(g), acr_logloss=g.ll_a.mean(), elo_score_logloss=g.ll_e.mean(), acr_minus_elo=g.ll_a.mean() - g.ll_e.mean(), acr_slope=slope(g.pA.values, g.y.values) if w > 1 else np.nan, acr_mean_fav=fav.mean(), acr_fav_won=hit[fav > 0.5].mean() if w > 1 else np.nan,
                        overconfidence_gap=(fav.mean() - np.where(fav > 0.5, hit, 0.5).mean()), spearman_after=sp.sp.get(w), coverage_after=sp['cov'].get(w), mean_sigma_after=sp.sigma.get(w)))
E2 = pd.DataFrame(out); E2.to_csv('tables/eight_session_rating.csv', index=False)
print(E2[E2.scenario.isin(['w8-baseline', 'w8-roster10', 'w8-roster22'])].round(3).to_string(index=False))
