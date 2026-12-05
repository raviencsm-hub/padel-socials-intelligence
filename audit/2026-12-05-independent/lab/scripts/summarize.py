#!/usr/bin/env python3
"""Tables from my recount (recount.py outputs). Writes tables/*.csv and prints them."""
import pandas as pd, numpy as np, glob, os, math
pd.set_option('display.width', 260); pd.set_option('display.max_columns', 40); pd.set_option('display.max_rows', 400)
T = 'tables'
def L(n, f): return pd.read_csv(f'raw/{n}/{f}')
sig = lambda z: 1 / (1 + np.exp(-z))

def engine_table(name, rec):
    s = L(rec, 'sessions.csv'); p = L(rec, 'players.csv'); st = L(rec, 'sets.csv'); tl = L(rec, 'court_tails.csv'); dp = L(rec, 'dispatches.csv')
    rows = {}
    for e, g in s.groupby('engine'):
        pe = p[p.engine == e]; se = st[st.engine == e]; fin = se[se.final == 1]
        r = {}
        r['sessions'] = len(g); r['attendance'] = g.attendance.mean()
        r['sets finalized / session'] = g.sets_final.mean(); r['sets interrupted / session'] = g.sets_interrupted.mean()
        r['court-min spent on interrupted sets / session'] = g.interrupted_min.mean()
        r['booked utilization (any play)'] = (g.played_min / g.booked_min).mean()
        r['productive utilization (finalized sets only)'] = ((g.played_min - g.interrupted_min) / g.booked_min).mean()
        r['called, not started (court-min)'] = g.called_min.mean()
        r['idle before cutoff, <4 present-ready (court-min)'] = g.idle_pre_noplayers.mean()
        r['idle before cutoff, >=4 present-ready, all able to finish 38 min (court-min)'] = g.idle_pre_avoidable_canfinish.mean()
        r['idle before cutoff, >=4 present-ready, some leaving <38 min (court-min)'] = (g.idle_pre_avoidable_rawready - g.idle_pre_avoidable_canfinish).mean()
        r['idle in last 38 min (court-min)'] = g.idle_cut_total.mean()
        r['  of which with >=4 present-ready (court-min)'] = g.idle_cut_with4ready.mean()
        r['start gap, full-window no-rest (mean)'] = g.start_spread_full.mean()
        r['sessions with start gap >=2 (lab def)'] = int((g.start_spread_full >= 2).sum())
        r['start gap, full-window incl. resters (mean)'] = g.start_spread_full_incl_rest.mean()
        r['sessions with start gap >=2 (incl. resters)'] = int((g.start_spread_full_incl_rest >= 2).sum())
        r['finalized-set gap, full-window no-rest (mean)'] = g.completed_spread_full.mean()
        r['court-minute gap, full-window (mean)'] = g.courtmin_spread_full.mean()
        r['wait per player incl. call time (min)'] = pe.wait_min.mean()
        r['  of which after last-start cutoff (min)'] = pe.tail_wait_min.mean()
        r['wait per player, p95 (min)'] = pe.wait_min.quantile(0.95)
        r['longest single wait before a start, mean of session max (min)'] = g.spell_max.mean()
        r['court-min per player-hour present, sd across players'] = (pe.court_min / pe.present_min * 60)[pe.present_min >= 60].std()
        de = dp[dp.engine == e]
        r['dispatches with a strictly dominated waiting player'] = (de.strictly_dominated > 0).mean()
        r['dispatches where a waiter of >=10 min more and no more starts was skipped'] = (de.weakly_dominated > 0).mean()
        r['same-group share (>=3 of 4 shared previous set)'] = g.same3_share.mean()
        r['  of which straight back on (<=3 min)'] = g.same3_straight_back_share.mean()
        r['identical four as previous set'] = g.same4_share.mean()
        r['sessions where two players shared >=5 sets'] = (g.max_pair_together >= 5).mean()
        r['partner repeats within session / partnerships'] = g.partner_repeats.sum() / g.partnerships.sum()
        r['opponent pairs repeated within session'] = g.opponent_pairs_repeated.sum() / g.opponent_pairs.sum()
        r['winning pairs kept together next set'] = int(g.winners_kept_together.sum())
        r['winning pairs both in next set, opposed'] = int(g.winners_opposed.sum())
        r['sessions with shared title by victories only'] = (g.champions > 1).mean()
        r['median finalized set (min)'] = (fin.end_min - fin.start_min).median()
        r['planned set length p10/p50/p90 (min)'] = '/'.join(f'{x:.0f}' for x in se.planned_min.quantile([.1, .5, .9]))
        r['share of planned sets <= 38 min'] = (se.planned_min <= 38).mean()
        r['blowouts 6-0/6-1 (finalized)'] = (fin[['gamesA', 'gamesB']].min(axis=1) <= 1).mean()
        rows[e] = r
    t = pd.DataFrame(rows); t.to_csv(f'{T}/engine_comparison_{name}.csv'); print(f'\n== engine comparison [{name}]'); print(t.to_string())
    return s, p, st, tl

for name, rec in [('dev', 'recount-dev'), ('heldout', 'recount-heldout')]:
    s, p, st, tl = engine_table(name, rec)
    # ---- champions with the documented tie-break (wins, win rate, average game difference)
    fin = st[st.final == 1]
    long = pd.concat([pd.DataFrame(dict(seed=fin.seed, engine=fin.engine, week=fin.week, player=fin[c], won=((fin.gamesA > fin.gamesB) == (side == 0)).astype(int), gd=np.where(side == 0, fin.gamesA - fin.gamesB, fin.gamesB - fin.gamesA))) for c, side in [('a1', 0), ('a2', 0), ('b1', 1), ('b2', 1)]])
    b = long.groupby(['seed', 'engine', 'week', 'player']).agg(wins=('won', 'sum'), played=('won', 'size'), gd=('gd', 'sum')).reset_index()
    b['rate'] = b.wins / b.played; b['avgd'] = b.gd / b.played
    out = []
    for (seed, e, w), g in b.groupby(['seed', 'engine', 'week']):
        top = g[g.wins == g.wins.max()]; t2 = top[np.isclose(top.rate, top.rate.max())]; t3 = t2[np.isclose(t2.avgd, t2.avgd.max())]
        out.append(dict(seed=seed, engine=e, week=w, tied_on_wins=len(top), after_winrate=len(t2), after_gamediff=len(t3), champ_sets=t3.played.max(), fewest_sets_among_tied=top.played.min(), most_sets_among_tied=top.played.max(), title_went_to_fewer_sets=int(len(top) > 1 and len(t2) < len(top) and t2.played.max() < top.played.max())))
    ch = pd.DataFrame(out); ch.to_csv(f'{T}/champions_{name}.csv', index=False)
    print(f'\n== champions [{name}]'); print(ch.groupby('engine').agg(sessions=('week', 'size'), shared_by_wins=('tied_on_wins', lambda x: (x > 1).mean()), shared_after_winrate=('after_winrate', lambda x: (x > 1).mean()), shared_after_gamediff=('after_gamediff', lambda x: (x > 1).mean()), decided_by_fewer_sets=('title_went_to_fewer_sets', 'mean')).round(4).to_string())
    # ---- same-group by attendance, and by number waiting
    a = s.groupby(['engine', 'attendance']).agg(sessions=('week', 'size'), same3=('same3_share', 'mean'), straight=('same3_straight_back_share', 'mean'), pair5=('max_pair_together', lambda x: (x >= 5).mean()), gap2=('start_spread_full', lambda x: (x >= 2).mean()), util=('played_min', 'mean')).reset_index()
    a.to_csv(f'{T}/repetition_by_attendance_{name}.csv', index=False); print(f'\n== repetition by attendance [{name}]'); print(a.round(3).to_string(index=False))
    # ---- end-of-session tails: could a set have finished?
    for e in ['v2', 'legacy']:
        te = tl[tl.engine == e]; pl = np.sort(st[st.engine == e].planned_min.dropna().values)
        cdf = lambda x: np.searchsorted(pl, x, side='right') / len(pl)
        free = te[(te.tail_free_min > 0)]
        cand = free[free.ready_at_tail_start >= 4]
        pfin = cdf(cand.tail_free_min.values - 1)
        print(f'[{name}/{e}] courts with free tail: {len(free) / len(te):.3f}; mean tail {free.tail_free_min.mean():.1f} min; tails with >=4 present-ready at start: {len(cand) / len(te):.3f}, mean {cand.tail_free_min.mean():.1f} min; '
              f'expected share of those where one more set would have finished: {pfin.mean():.3f}; expected extra finished sets/session {pfin.sum() / (len(te) / 3):.2f}, extra interrupted {((1 - pfin).sum()) / (len(te) / 3):.2f}; tails >=25 min: {(cand.tail_free_min >= 25).mean():.3f}')
    tl.to_csv(f'{T}/court_tails_{name}.csv', index=False)
    # which sets started late and were they interrupted?
    v = st[st.engine == 'legacy'].copy(); v['left'] = 240 - v.start_min
    v['bucket'] = pd.cut(v.left, [0, 20, 30, 38, 45, 55, 65, 240])
    print(f'[{name}] legacy sets by minutes left at start:'); print(v.groupby('bucket', observed=True).agg(sets=('final', 'size'), finalized=('final', 'mean')).round(3).to_string())
    # spread>=2 anatomy on v2
    g = s[(s.engine == 'v2') & (s.start_spread_full >= 2)]
    print(f'[{name}] v2 sessions with gap>=2: {len(g)}; by attendance {g.attendance.value_counts().sort_index().to_dict()}')

# ---- cutoff experiment (dev seeds, v2 arm)
rows = []
for c in [20, 25, 30, 34, 38, 45]:
    rec = 'recount-dev' if c == 38 else f'stress-recount/cutoff-{c}'
    s = L(rec, 'sessions.csv'); s = s[s.engine == 'v2']; p = L(rec, 'players.csv'); p = p[p.engine == 'v2']
    rows.append(dict(cutoff_min=c, sessions=len(s), finalized=s.sets_final.mean(), interrupted=s.sets_interrupted.mean(), interrupted_share_of_started=s.sets_interrupted.sum() / s.sets_started.sum(), booked_util=(s.played_min / s.booked_min).mean(), productive_util=((s.played_min - s.interrupted_min) / s.booked_min).mean(),
                     idle_tail=s.idle_cut_total.mean(), wait=p.wait_min.mean(), start_gap=s.start_spread_full.mean(), gap2_sessions=int((s.start_spread_full >= 2).sum()), completed_gap=s.completed_spread_full.mean(), courtmin_gap=s.courtmin_spread_full.mean(), same3=s.same3_share.mean()))
ce = pd.DataFrame(rows); ce.to_csv(f'{T}/cutoff_experiment.csv', index=False); print('\n== cutoff experiment (v2, dev seeds)'); print(ce.round(3).to_string(index=False))

# ---- eight-session scenarios
allw = []
for d in sorted(glob.glob('raw/stress-recount/w8-*')):
    n = os.path.basename(d); s = pd.read_csv(f'{d}/sessions.csv'); p = pd.read_csv(f'{d}/players.csv')
    pw = p.groupby(['engine', 'week']).agg(wait=('wait_min', 'mean'), wait_p95=('wait_min', lambda x: x.quantile(.95)), sets_per_player=('starts', 'mean'), min_sets=('starts', 'min')).reset_index()
    g = s.groupby(['engine', 'week']).agg(sessions=('seed', 'size'), attendance=('attendance', 'mean'), finalized=('sets_final', 'mean'), interrupted=('sets_interrupted', 'mean'), util=('played_min', 'mean'), booked=('booked_min', 'mean'), int_min=('interrupted_min', 'mean'), idle_tail=('idle_cut_total', 'mean'), idle_noplayers=('idle_pre_noplayers', 'mean'),
                                        idle_avoid=('idle_pre_avoidable_rawready', 'mean'), start_gap=('start_spread_full', 'mean'), gap2=('start_spread_full', lambda x: (x >= 2).mean()), courtmin_gap=('courtmin_spread_full', 'mean'), same3=('same3_share', 'mean'), pair5=('max_pair_together', lambda x: (x >= 5).mean()),
                                        partner_repeat=('partner_repeats', 'sum'), partnerships=('partnerships', 'sum'), kept=('winners_kept_together', 'sum'), spell_max=('spell_max', 'mean'), problems=('problems', lambda x: x.notna().sum())).reset_index()
    g['booked_util'] = g.util / g.booked; g['productive_util'] = (g.util - g.int_min) / g.booked; g['partner_repeat_share'] = g.partner_repeat / g.partnerships
    g = g.merge(pw, on=['engine', 'week']); g.insert(0, 'scenario', n); allw.append(g)
    # cross-session partner repetition: share of a session's partnerships already seen earlier in the season
    st = pd.read_csv(f'{d}/sets.csv')
W = pd.concat(allw); W.to_csv(f'{T}/eight_session_trends.csv', index=False)
cols = ['attendance', 'finalized', 'interrupted', 'booked_util', 'productive_util', 'idle_tail', 'idle_noplayers', 'idle_avoid', 'start_gap', 'gap2', 'courtmin_gap', 'same3', 'pair5', 'partner_repeat_share', 'wait', 'wait_p95', 'kept']
W['half'] = np.where(W.week <= 4, 'w1-4', 'w5-8')
H = W.groupby(['scenario', 'engine', 'half'])[cols].mean().round(3)
H.to_csv(f'{T}/eight_session_halves.csv'); print('\n== eight sessions, first vs second half'); print(H.to_string())
print('problems in stress recount:', W.groupby('scenario').problems.sum().to_dict())
# seasonal partner novelty per week
nov = []
for d in sorted(glob.glob('raw/stress-recount/w8-*')):
    n = os.path.basename(d); st = pd.read_csv(f'{d}/sets.csv')
    for (seed, e), g in st.groupby(['seed', 'engine']):
        seen = set(); grp = set()
        for w, gw in g.sort_values(['week', 'start_min']).groupby('week'):
            pairs = [tuple(sorted(x)) for x in gw[['a1', 'a2']].values.tolist() + gw[['b1', 'b2']].values.tolist()]
            fours = [tuple(sorted(x)) for x in gw[['a1', 'a2', 'b1', 'b2']].values.tolist()]
            nov.append(dict(scenario=n, seed=seed, engine=e, week=w, partnerships=len(pairs), seen_before_share=np.mean([q in seen for q in pairs]), same_four_seen_before_share=np.mean([q in grp for q in fours])))
            seen.update(pairs); grp.update(fours)
N = pd.DataFrame(nov).groupby(['scenario', 'engine', 'week'])[['seen_before_share', 'same_four_seen_before_share']].mean().reset_index(); N.to_csv(f'{T}/eight_session_partner_novelty.csv', index=False)
print(N[N.scenario == 'w8-baseline'].pivot(index='week', columns='engine', values='seen_before_share').round(3).to_string())
