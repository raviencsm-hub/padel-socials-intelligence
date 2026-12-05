#!/usr/bin/env python3
"""Independent scoring of the rating candidate's frozen predictions against baselines implemented here.

Inputs: raw/recount-<set>/sets.csv (my recount), raw/acr-<set>/acr_predictions.csv + acr_estimates.csv
(candidate under test, dumped by acr_dump.ts), lab metrics.csv only for a cross-check.
Elo baselines, the set-win function, the oracle, calibration, bootstrap and the Performance Index are written here.
usage: acr_eval.py <dev|heldout> [more sets...]   (tuning is always done on dev only)
"""
import sys, json, math, numpy as np, pandas as pd
from scipy.stats import spearmanr
R = 'raw'
OUT = 'raw/acr-eval'
import os
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20261205)
sig = lambda z: 1 / (1 + np.exp(-z))

def set_win(p):
    """P(win a first-to-6-by-2 set with a tiebreak at 6-6) for game probability p (tiebreak won with p)."""
    p = np.asarray(p, float); q = 1 - p
    out = sum(math.comb(5 + l, l) * p**6 * q**l for l in range(5))
    out += math.comb(10, 5) * p**5 * q**5 * (p * p + 2 * p * q * p)
    return out

GHx, GHw = np.polynomial.hermite.hermgauss(40)
def oracle(d, s):
    return sum(w * set_win(sig(d + math.sqrt(2) * s * x)) for x, w in zip(GHx, GHw)) / math.sqrt(math.pi)

def ll(p, y):
    p = np.clip(p, 1e-12, 1 - 1e-12)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))

def load(name):
    s = pd.read_csv(f'{R}/recount-{name}/sets.csv'); s = s[s.final == 1].copy()
    a = pd.read_csv(f'{R}/acr-{name}/acr_predictions.csv')
    d = s.merge(a[['seed', 'engine', 'match', 'pA', 'dMean', 'dVar', 'known', 'wonA']], on=['seed', 'engine', 'match'])
    assert len(d) == len(s) == len(a)
    d['y'] = (d.gamesA > d.gamesB).astype(int); assert (d.y == d.wonA).all()
    d['sm'] = np.where(d.generator == 'misspecified', 0.45, 0.25)
    d['p_oracle'] = [oracle(x, s_) for x, s_ in zip(d.hidden_d, d.sm)]
    return d.sort_values(['seed', 'engine', 'week', 'start_min', 'match']).reset_index(drop=True)

def elo(d, kind, K, c=2.0, frozen=True):
    """kind 'win': p = sig(c*d), r += K*(y-p).  kind 'score': p_game = sig(d), r += K*(gA - n*p_game), p_set = set_win(p_game).
    frozen: ratings used for prediction and for the update contrast are those at the start of the session."""
    out = np.empty(len(d))
    idx = 0
    for (_, _), run in d.groupby(['seed', 'engine'], sort=False):
        r = {}
        for _, wk in run.groupby('week', sort=True):
            base = dict(r) if frozen else r
            for a1, a2, b1, b2, gA, gB in zip(wk.a1, wk.a2, wk.b1, wk.b2, wk.gamesA, wk.gamesB):
                dd = base.get(a1, 0) + base.get(a2, 0) - base.get(b1, 0) - base.get(b2, 0)
                if kind == 'win':
                    p = sig(c * dd); delta = K * ((gA > gB) - p)
                else:
                    pg = sig(dd); p = set_win(pg); delta = K * (gA - (gA + gB) * pg)
                out[idx] = p; idx += 1
                for x in (a1, a2): r[x] = r.get(x, 0) + delta
                for x in (b1, b2): r[x] = r.get(x, 0) - delta
    return out

def boot_diff(d, a, b, n=2000):
    """Paired bootstrap over seeds of mean per-set log loss difference a-b (weeks 2+)."""
    g = d[d.week > 1].groupby('seed').agg(sa=(a, 'sum'), sb=(b, 'sum'), n=('y', 'size'))
    sa, sb, nn = g.sa.values, g.sb.values, g.n.values
    idx = rng.integers(0, len(g), (n, len(g)))
    diff = (sa[idx].sum(1) - sb[idx].sum(1)) / nn[idx].sum(1)
    return (sa.sum() - sb.sum()) / nn.sum(), np.percentile(diff, 2.5), np.percentile(diff, 97.5)

sets = {n: load(n) for n in sys.argv[1:]}
dev = sets['dev']
# ---- tune baselines on dev seeds only (weeks 2+ log loss, frozen per session like the candidate)
grid = []
for K in [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 0.8]:
    for c in [1.0, 2.0]:
        p = elo(dev, 'win', K, c); grid.append(('win', K, c, ll(p, dev.y)[dev.week > 1].mean()))
for K in [0.01, 0.02, 0.03, 0.04, 0.06, 0.08, 0.12, 0.16]:
    p = elo(dev, 'score', K); grid.append(('score', K, 1.0, ll(p, dev.y)[dev.week > 1].mean()))
grid = pd.DataFrame(grid, columns=['kind', 'K', 'c', 'dev_logloss_w2plus']); grid.to_csv(f'{OUT}/elo_tuning_dev.csv', index=False)
best = {k: g.sort_values('dev_logloss_w2plus').iloc[0] for k, g in grid.groupby('kind')}
print('Elo tuning on dev:\n', grid.round(4).to_string(index=False))
# temperature recalibration of the candidate, fitted on dev only: p' = sig(a * logit(p))
lg = lambda p: np.log(np.clip(p, 1e-9, 1 - 1e-9) / (1 - np.clip(p, 1e-9, 1 - 1e-9)))
m = dev.week > 1
temps = np.linspace(0.3, 1.2, 46)
a_best = temps[np.argmin([ll(sig(a * lg(dev.pA[m])), dev.y[m]).mean() for a in temps])]
print('candidate temperature fitted on dev:', a_best)

summary, weekly, calib, groups_out = [], [], [], []
for name, d in sets.items():
    d['ll_acr'] = ll(d.pA, d.y)
    d['p_eloS_lab'] = elo(d, 'score', 0.02); d['p_eloW_lab'] = elo(d, 'win', 0.1, 2.0)
    d['p_eloS_tuned'] = elo(d, 'score', best['score'].K); d['p_eloW_tuned'] = elo(d, 'win', best['win'].K, best['win'].c)
    d['p_eloS_online'] = elo(d, 'score', best['score'].K, frozen=False)
    d['p_acr_temp'] = sig(a_best * lg(d.pA))
    models = {'acr': 'pA', 'acr_recalibrated(dev temp)': 'p_acr_temp', 'eloScore_labK0.02': 'p_eloS_lab', 'eloWin_labK0.1': 'p_eloW_lab', f"eloScore_tunedK{best['score'].K}": 'p_eloS_tuned',
              f"eloWin_tunedK{best['win'].K}c{best['win'].c}": 'p_eloW_tuned', 'eloScore_tuned_online(within-session)': 'p_eloS_online', 'oracle(hidden d)': 'p_oracle', 'coin': None}
    for mname, colname in models.items():
        p = d[colname] if colname else pd.Series(0.5, index=d.index)
        d['ll_' + mname] = ll(p, d.y)
        for grp, sub in [('all', d)] + [(f'{e}/{g}', d[(d.engine == e) & (d.generator == g)]) for e in ['v2', 'legacy'] for g in ['independent', 'misspecified']] + [(e, d[d.engine == e]) for e in ['v2', 'legacy']]:
            s2 = sub[sub.week > 1]
            per_run = s2.groupby(['seed', 'engine'])['ll_' + mname].mean()
            pp = (s2[colname] if colname else pd.Series(0.5, index=s2.index))
            fav = np.maximum(pp, 1 - pp); hit = np.where(pp >= 0.5, s2.y, 1 - s2.y)
            # calibration slope: logistic regression y ~ b*logit(p) (1 = calibrated, <1 = overconfident)
            slope = np.nan
            if colname and mname != 'coin':
                z = lg(pp).values; yy = s2.y.values
                bs = np.linspace(0.1, 2.5, 241); slope = bs[np.argmin([ll(sig(b * z), yy).mean() for b in bs])]
            summary.append(dict(seedset=name, group=grp, model=mname, sets=len(s2), logloss_pooled=s2['ll_' + mname].mean(), logloss_mean_of_runs=per_run.mean(), brier=((pp - s2.y) ** 2).mean(), accuracy=(hit[fav > 0.5]).mean() if (fav > 0.5).any() else np.nan, mean_favourite_p=fav.mean(), calibration_slope=slope))
        for (e, w), sub in d.groupby(['engine', 'week']):
            weekly.append(dict(seedset=name, engine=e, week=w, model=mname, sets=len(sub), logloss=sub['ll_' + mname].mean()))
        for w, sub in d.groupby('week'):
            weekly.append(dict(seedset=name, engine='both', week=w, model=mname, sets=len(sub), logloss=sub['ll_' + mname].mean()))
    # calibration tables (weeks 2+), deciles of favourite probability on fixed bins
    edges = [0.5, 0.55, 0.6, 0.65, 0.7, 0.8, 0.9, 1.0000001]
    for mname, colname in [('acr', 'pA'), ('eloScore_lab', 'p_eloS_lab'), ('eloScore_tuned', 'p_eloS_tuned'), ('acr_recalibrated', 'p_acr_temp')]:
        for grp, sub in [('all', d)] + [(g, d[d.generator == g]) for g in ['independent', 'misspecified']]:
            s2 = sub[sub.week > 1]; pp = s2[colname]; fav = np.maximum(pp, 1 - pp); hit = np.where(np.abs(pp - 0.5) < 1e-9, 0.5, np.where(pp >= 0.5, s2.y, 1 - s2.y))
            for lo, hi in zip(edges, edges[1:]):
                k = (fav >= lo) & (fav < hi)
                if k.sum():
                    se = math.sqrt(max(hit[k].mean() * (1 - hit[k].mean()), 1e-9) / k.sum())
                    calib.append(dict(seedset=name, model=mname, group=grp, bin_from=lo, bin_to=min(hi, 1), sets=int(k.sum()), mean_predicted=fav[k].mean(), observed=hit[k].mean(), observed_se=se))
    for a, b in [('ll_acr', 'll_eloScore_labK0.02'), ('ll_acr', f"ll_eloScore_tunedK{best['score'].K}"), ('ll_acr', 'll_eloWin_labK0.1'), ('ll_acr_recalibrated(dev temp)', f"ll_eloScore_tunedK{best['score'].K}"), ('ll_acr', 'll_oracle(hidden d)')]:
        for grp, sub in [('all', d), ('v2', d[d.engine == 'v2']), ('legacy', d[d.engine == 'legacy']), ('independent', d[d.generator == 'independent']), ('misspecified', d[d.generator == 'misspecified'])]:
            diff, lo, hi = boot_diff(sub, a, b)
            groups_out.append(dict(seedset=name, group=grp, a=a[3:], b=b[3:], diff_a_minus_b=diff, ci_lo=lo, ci_hi=hi))
    # cross-check with the lab's own per-run log loss
    lab = pd.read_csv(f'{R}/repro-{name}/metrics.csv')
    mine = d[d.week > 1].groupby(['seed', 'engine']).agg(acr=('ll_acr', 'mean'), es=('ll_eloScore_labK0.02', 'mean'), ew=('ll_eloWin_labK0.1', 'mean')).reset_index().merge(lab, on=['seed', 'engine'])
    print(f'[{name}] max |my per-run log loss - lab|: candidate {np.abs(mine.acr - mine.acrLogLossW2plus).max():.2e}, score-Elo(lab settings) {np.abs(mine.es - mine.eloScoreFrozenLogLossW2plus).max():.2e}, win-Elo(lab settings) {np.abs(mine.ew - mine.eloWinFrozenLogLossW2plus).max():.2e}')
    d.to_csv(f'{OUT}/per_set_{name}.csv', index=False)

    # ---- estimates vs hidden skill; first-session movement
    e = pd.read_csv(f'{R}/acr-{name}/acr_estimates.csv')
    rows = []
    for (seed, eng, gen, w), g in e.groupby(['seed', 'engine', 'generator', 'afterWeek']):
        xc = g.x - g.x.mean(); tc = g.hiddenSkill - g.hiddenSkill.mean()
        z = (xc - tc) / g.sigma
        rows.append(dict(seed=seed, engine=eng, generator=gen, afterWeek=w, players=len(g), spearman=spearmanr(g.x, g.hiddenSkill)[0], rmse=np.sqrt(((xc - tc) ** 2).mean()), coverage95=(z.abs() <= 1.96).mean(),
                         max_abs_rating_minus1=(g.rating - 1).abs().max(), mean_abs_rating_minus1=(g.rating - 1).abs().mean(), sd_x=g.x.std(ddof=0), sd_truth=tc.std(ddof=0), true_max_abs_rating_minus1=(np.exp(tc) - 1).abs().max(), mean_sigma=g.sigma.mean()))
    er = pd.DataFrame(rows); er.to_csv(f'{OUT}/estimates_by_run_{name}.csv', index=False)
    w1 = e[e.afterWeek == 1].copy(); w1['absmove'] = (w1.rating - 1).abs()
    w1['xc'] = w1.x - w1.groupby(['seed', 'engine']).x.transform('mean'); w1['tc'] = w1.hiddenSkill - w1.groupby(['seed', 'engine']).hiddenSkill.transform('mean')
    w1[['seed', 'engine', 'generator', 'player', 'archetype', 'x', 'rating', 'sigma', 'sets', 'absmove', 'xc', 'tc']].to_csv(f'{OUT}/first_session_moves_{name}.csv', index=False)
    w4 = e[e.afterWeek == 4][['seed', 'engine', 'player', 'x', 'rating']].rename(columns={'x': 'x4', 'rating': 'r4'})
    mm = w1.merge(w4, on=['seed', 'engine', 'player'])
    slope_truth = np.polyfit(w1.xc, w1.tc, 1)[0]
    print(f'[{name}] first session: |rating-1| mean {w1.absmove.mean():.3f}, median {w1.absmove.median():.3f}, p90 {w1.absmove.quantile(0.9):.3f}, p99 {w1.absmove.quantile(0.99):.3f}, max {w1.absmove.max():.3f}; '
          f'per-run max: mean {er[er.afterWeek == 1].max_abs_rating_minus1.mean():.3f} max {er[er.afterWeek == 1].max_abs_rating_minus1.max():.3f}; true per-run max |exp(skill_c)-1| mean {er[er.afterWeek == 1].true_max_abs_rating_minus1.mean():.3f}; '
          f'SD(x) {w1.x.std():.3f} vs SD(truth centred) {w1.tc.std():.3f}; slope truth~estimate {slope_truth:.3f}; wrong-sign share {((np.sign(w1.xc) != np.sign(w1.tc))).mean():.3f}; '
          f'mean |rating wk4 - rating wk1| {np.abs(mm.r4 - mm.rating).mean():.3f}; share of week-1 moves at least half undone by week 4 {((np.abs(mm.r4 - 1) < 0.5 * np.abs(mm.rating - 1))).mean():.3f}')
    print(er.groupby(['generator', 'afterWeek'])[['spearman', 'rmse', 'coverage95', 'max_abs_rating_minus1', 'sd_x', 'sd_truth', 'mean_sigma']].mean().round(3).to_string())
    # Elo rank agreement for comparison (score Elo tuned, online through all four weeks)
    # ---- Performance Index (my own computation from the frozen predictions)
    long = pd.concat([pd.DataFrame(dict(seed=d.seed, engine=d.engine, generator=d.generator, week=d.week, player=d[c], q=np.where(side == 0, d.pA, 1 - d.pA), qo=np.where(side == 0, d.p_oracle, 1 - d.p_oracle), y=np.where(side == 0, d.y, 1 - d.y))) for c, side in [('a1', 0), ('a2', 0), ('b1', 1), ('b2', 1)]])
    later = long[long.week > 1]
    def pi_tab(df, qcol):
        g = df.groupby(['seed', 'engine', 'generator', 'player']).apply(lambda t: pd.Series(dict(n=len(t), pi=(t.y - t[qcol]).mean(), se=math.sqrt((t[qcol] * (1 - t[qcol])).sum()) / len(t))), include_groups=False).reset_index()
        g['flag'] = (g.se > 0) & (g.pi.abs() > 2 * g.se); return g
    pi = pi_tab(later, 'q'); pio = pi_tab(later, 'qo')
    e1 = e[e.afterWeek == 1][['seed', 'engine', 'player', 'x']].rename(columns={'x': 'x1'}); e4 = e[e.afterWeek == 4][['seed', 'engine', 'player', 'hiddenSkill', 'archetype']]
    pj = pi.merge(e4, on=['seed', 'engine', 'player'], how='left').merge(e1, on=['seed', 'engine', 'player'], how='left'); pj['x1'] = pj.x1.fillna(0)
    pj['under'] = pj.hiddenSkill - pj.x1
    pj.to_csv(f'{OUT}/performance_index_{name}.csv', index=False)
    corr = pj.dropna(subset=['hiddenSkill']).groupby(['seed', 'engine']).apply(lambda t: pd.Series(dict(c_under=np.corrcoef(t.pi, t.under)[0, 1], c_skill=np.corrcoef(t.pi, t.hiddenSkill)[0, 1])), include_groups=False)
    print(f'[{name}] PI weeks 2+: players {len(pi)}, mean {pi.pi.mean():.4f}, sd {pi.pi.std():.3f}, flagged {pi.flag.mean():.4f} (candidate predictions) vs {pio.flag.mean():.4f} (oracle predictions = achievable floor); '
          f'corr with under-rating: mean of runs {corr.c_under.mean():.3f}, pooled {np.corrcoef(pj.dropna(subset=["hiddenSkill"]).pi, pj.dropna(subset=["hiddenSkill"]).under)[0, 1]:.3f}; corr with hidden skill {corr.c_skill.mean():.3f}; '
          f'flag rate by generator {pi.groupby("generator").flag.mean().round(4).to_dict()}; flagged share positive {((pi.pi > 0) & pi.flag).sum() / max(1, pi.flag.sum()):.3f}')
    print(pj.groupby('archetype').agg(n=('pi', 'size'), mean_pi=('pi', 'mean'), flagged=('flag', 'mean')).round(3).to_string())

S = pd.DataFrame(summary); S.to_csv(f'{OUT}/logloss_summary.csv', index=False)
pd.DataFrame(weekly).to_csv(f'{OUT}/logloss_by_week.csv', index=False)
pd.DataFrame(calib).to_csv(f'{OUT}/calibration.csv', index=False)
G = pd.DataFrame(groups_out); G.to_csv(f'{OUT}/paired_bootstrap.csv', index=False)
pd.set_option('display.width', 250); pd.set_option('display.max_rows', 500)
print(S[S.group.isin(['all', 'v2', 'legacy', 'v2/independent', 'v2/misspecified'])].pivot_table(index=['seedset', 'model'], columns='group', values='logloss_pooled').round(4).to_string())
print(S[S.group == 'all'][['seedset', 'model', 'sets', 'logloss_pooled', 'logloss_mean_of_runs', 'brier', 'accuracy', 'mean_favourite_p', 'calibration_slope']].round(4).to_string(index=False))
print(G.round(4).to_string(index=False))
C = pd.DataFrame(calib); print(C[(C.model == 'acr') & (C.group != 'all')].round(3).to_string(index=False))
