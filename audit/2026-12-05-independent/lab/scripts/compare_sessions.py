#!/usr/bin/env python3
"""Compare my per-session recount (recount.py) with the per-session figures the lab itself wrote to runs.jsonl."""
import json, sys, pandas as pd, numpy as np
run_dir, rec_dir = sys.argv[1], sys.argv[2]
lab = []
comp = []
for line in open(f'{run_dir}/runs.jsonl'):
    r = json.loads(line)
    for s in r['sessions']:
        lab.append(dict(seed=r['seed'], engine=r['engine'], **s))
    for c in r['competition']['champions']:
        comp.append(dict(seed=r['seed'], engine=r['engine'], session=c['session'], lab_champions=c['champions']))
    comp.append(dict(seed=r['seed'], engine=r['engine'], session='TOTAL', lab_sets=r['competition']['sets'], lab_points=r['competition']['points'], lab_corr=r['competition']['corrections'], lab_wkt=r['ame']['winnersKeptTogether']))
lab = pd.DataFrame(lab); comp = pd.DataFrame(comp)
me = pd.read_csv(f'{rec_dir}/sessions.csv')
j = lab.merge(me, on=['seed', 'engine', 'session'], suffixes=('_lab', ''))
assert len(j) == len(lab) == len(me)
j['util_booked'] = j.played_min / j.booked_min
pairs = [('attendance_lab', 'attendance'), ('late_lab', 'late'), ('leftEarly', 'planned_early'), ('setsCompleted', 'sets_final'), ('setsInterrupted', 'sets_interrupted'), ('startSpreadFullWindow', 'start_spread_full'),
         ('courtMinuteSpreadFullWindow', 'courtmin_spread_full'), ('sameGroupShare', 'same3_share'), ('maxSetsSharedByTwoPlayers', 'max_pair_together'), ('waitTotalMeanMin', 'wait_mean'), ('waitTotalMaxMin', 'wait_max'),
         ('utilizationBooked', 'util_booked'), ('idleAvoidableMin', 'idle_pre_avoidable_canfinish'), ('idleAvoidableMin', 'idle_pre_avoidable_rawready'), ('idleCutoffMin', 'idle_cut_total'), ('idleNoPlayersMin', 'idle_pre_noplayers'), ('calledNotStartedMin', 'called_min'), ('fullWindowPlayers', 'n_full')]
rows = []
for a, b in pairs:
    for eng in ['v2', 'legacy']:
        d = j[j.engine == eng]
        x, y = d[a].astype(float), d[b].astype(float)
        ok = x.notna() & y.notna()
        rows.append(dict(lab_field=a, my_field=b, engine=eng, n=int(ok.sum()), lab_mean=x[ok].mean(), my_mean=y[ok].mean(), max_abs_diff=(x[ok] - y[ok]).abs().max(), sessions_differing=int(((x[ok] - y[ok]).abs() > 1e-3).sum())))
out = pd.DataFrame(rows)
pd.set_option('display.width', 250); pd.set_option('display.max_columns', 20)
print(out.round(4).to_string(index=False))
out.to_csv(f'{rec_dir}/compare_with_lab_sessions.csv', index=False)
ch = comp[comp.session != 'TOTAL'].merge(me, on=['seed', 'engine', 'session'])
print('champion-count mismatches:', int((ch.lab_champions != ch.champions).sum()), 'of', len(ch))
tot = comp[comp.session == 'TOTAL'].merge(me.groupby(['seed', 'engine']).agg(sets=('sets_final', 'sum'), points=('points', 'sum'), corr=('corrections', 'sum'), wkt=('winners_kept_together', 'sum')).reset_index(), on=['seed', 'engine'])
print('runs', len(tot), 'sets mismatch', int((tot.lab_sets != tot.sets).sum()), 'points mismatch', int((tot.lab_points != tot.points).sum()), 'corrections mismatch', int((tot.lab_corr != tot['corr']).sum()), 'winners-kept mismatch', int((tot.lab_wkt != tot.wkt).sum()), '| points==2*sets everywhere:', bool((tot.points == 2 * tot.sets).all()))
print('problems found by recount:', me.problems.dropna().value_counts().to_dict())
print('totals: sets', int(me.sets_final.sum()), 'points', int(me.points.sum()), 'corrections', int(me.corrections.sum()), 'shared-title share', (me.champions > 1).groupby(me.engine).mean().round(4).to_dict())
