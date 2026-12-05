#!/usr/bin/env python3
"""Independent recount of lab runs from raw event traces (traces/*.json written by lab/run.ts --trace N).

Nothing here imports lab/report.ts, lab/season.ts or their aggregates. Inputs: the event log of each session
(player.checked_in, player.left, player.rest_*, match.reserved/started/completed/interrupted/cancelled,
result.corrected) plus the trace's `sets` list for the generator's planned duration and hidden difference.

usage: recount.py <run-folder-with-traces> <out-folder> [--cutoff 38]
"""
import json, glob, os, sys, csv, math, collections

MIN = 60_000
run_dir, out_dir = sys.argv[1], sys.argv[2]
CUT = float(sys.argv[sys.argv.index('--cutoff') + 1]) if '--cutoff' in sys.argv else 38.0
os.makedirs(out_dir, exist_ok=True)
LEGAL = {(6, 0), (6, 1), (6, 2), (6, 3), (6, 4), (7, 5), (7, 6)}

sess_rows, player_rows, set_rows, disp_rows, tail_rows, prof_rows, integrity = [], [], [], [], [], [], []
NB = 24  # 10-minute bins


def pk(a, b):
    return (a, b) if a < b else (b, a)


def process(tr):
    seed, engine, gen = tr['seed'], tr['engine'], tr['generator']
    planned = {s['id']: s for s in tr['sets']}
    season_partner = collections.Counter()
    for wk, s in enumerate(tr['sessions'], 1):
        ev = sorted(s['events'], key=lambda e: e['seq'])
        conf = next(e for e in ev if e['type'] == 'session.configured')
        T0, END = conf['scheduledStart'], conf['scheduledEnd']
        courts = sorted(e['court'] for e in ev if e['type'] == 'court.windows_set')
        C = len(courts)
        cutT = END - CUT * MIN
        P = {}  # player -> dict
        M = {}  # match -> dict
        order = []
        dispatches = {}  # t -> dict(snapshot, chosen)
        closed_at = None
        problems = collections.Counter()
        for e in ev:
            t, ty = e['occurredAt'], e['type']
            if ty == 'player.checked_in':
                P[e['playerId']] = dict(arr=t, dep=e.get('plannedDeparture'), left=None, rests=[], rest_open=None, state='ready', since=t, spells=[], starts_at=[])
            elif ty == 'player.left':
                p = P[e['playerId']]
                p['left'] = t
                if p['state'] == 'ready':
                    p['spells'].append((p['since'], t, 'left'))
                if p['rest_open'] is not None:  # left while resting: the rest ends at the departure
                    p['rests'].append((p['rest_open'], t))
                    p['rest_open'] = None
                p['state'] = 'gone'
            elif ty == 'player.rest_started':
                p = P[e['playerId']]
                if p['state'] == 'ready':
                    p['spells'].append((p['since'], t, 'rest'))
                p['state'] = 'rest'
                p['rest_open'] = t
            elif ty == 'player.rest_ended':
                p = P[e['playerId']]
                p['rests'].append((p['rest_open'], t))
                p['rest_open'] = None
                p['state'] = 'ready'
                p['since'] = t
            elif ty == 'match.reserved':
                if e['matchId'] in M:
                    problems['duplicate_match_id'] += 1
                d = dispatches.get(t)
                if d is None:
                    snap = {}
                    for pid, p in P.items():
                        if p['state'] == 'ready':
                            snap[pid] = dict(since=p['since'], starts=len(p['starts_at']), dep=p['dep'])
                    d = dispatches[t] = dict(snap=snap, chosen=[], engine_tags=[])
                d['chosen'] += e['players']
                sn = e.get('snapshot') or {}
                M[e['matchId']] = dict(id=e['matchId'], court=e['court'], players=e['players'], teams=e['teams'], kind=e['kind'], reserved=t, started=None, ended=None, status='reserved', score=None, first=None, corrected=0, completions=0,
                                       snap_engine=sn.get('engine'), exact=(sn.get('ame') or {}).get('exact'), approx=(sn.get('ame') or {}).get('approximate_reason'), evaluated=(sn.get('ame') or {}).get('evaluated'))
                order.append(e['matchId'])
                for pid in e['players']:
                    p = P[pid]
                    if p['state'] != 'ready':
                        problems['reserved_not_ready'] += 1
                    p['state'] = 'reserved'
            elif ty == 'match.started':
                m = M[e['matchId']]
                m['started'] = t
                m['status'] = 'in_progress'
                for pid in m['players']:
                    p = P[pid]
                    p['spells'].append((p['since'], t, 'start'))
                    p['state'] = 'playing'
                    p['starts_at'].append(t)
            elif ty in ('match.completed', 'match.interrupted'):
                m = M[e['matchId']]
                if m['status'] != 'in_progress':
                    problems['terminal_without_start'] += 1
                m['ended'] = t
                if ty == 'match.completed':
                    m['completions'] += 1
                    m['status'] = 'completed'
                    sc = e.get('score')
                    m['score'] = (sc['gamesA'], sc['gamesB']) if sc else None
                    m['first'] = m['score']
                else:
                    m['status'] = 'interrupted'
                    m['why'] = e.get('reason')
                for pid in m['players']:
                    p = P[pid]
                    if p['state'] == 'playing':
                        p['state'] = 'ready'
                        p['since'] = t
            elif ty == 'match.cancelled':
                m = M[e['matchId']]
                m['status'] = 'cancelled'
                m['ended'] = t
                m['why'] = e.get('reason')
                for pid in m['players']:
                    p = P[pid]
                    if p['state'] == 'reserved':
                        p['state'] = 'ready'  # wait spell continues (since unchanged)
            elif ty == 'result.corrected':
                m = M[e['matchId']]
                m['score'] = (e['score']['gamesA'], e['score']['gamesB'])
                m['corrected'] += 1
            elif ty == 'session.closed' and closed_at is None:
                closed_at = t
        for pid, p in P.items():
            if p['state'] in ('ready', 'reserved'):
                p['spells'].append((p['since'], END, 'end'))
            if p['rest_open'] is not None:
                p['rests'].append((p['rest_open'], END))
            # a "rest" that begins at the final whistle (after a boundary interruption) is not a rest during the session
            p['rests'] = [(a, b) for a, b in p['rests'] if a < END]

        # ---------- integrity / competition
        started = [M[i] for i in order if M[i]['started'] is not None]
        ranked_started = sorted([m for m in started if m['kind'] == 'ranked'], key=lambda m: (m['started'], m['id']))
        final = [m for m in ranked_started if m['status'] == 'completed' and m['ended'] <= END]
        for m in started:
            if m['status'] == 'in_progress':
                problems['started_never_ended'] += 1
            if m['completions'] > 1:
                problems['completed_twice'] += 1
        pts = collections.Counter()
        played = collections.Counter()
        for m in final:
            if m['score'] is None or (max(m['score']), min(m['score'])) not in LEGAL:
                problems['illegal_score'] += 1
                continue
            g = planned.get(m['id'])
            if g and (g['score']['gamesA'], g['score']['gamesB']) != m['score']:
                problems['final_score_differs_from_generator_truth'] += 1
            w = 0 if m['score'][0] > m['score'][1] else 1
            for pid in m['teams'][w]:
                pts[pid] += 1
            for pid in m['players']:
                played[pid] += 1
        top = max(pts.values()) if pts else 0
        champs = sorted(p for p, v in pts.items() if v == top) if pts else []
        # overlapping court or player use
        for c in courts:
            iv = sorted((m['started'], m['ended'] if m['ended'] is not None else END) for m in started if m['court'] == c)
            for i in range(1, len(iv)):
                if iv[i][0] < iv[i - 1][1] - 1e-6:
                    problems['court_overlap'] += 1
        for pid in P:
            iv = sorted((m['started'], m['ended'] if m['ended'] is not None else END) for m in started if pid in m['players'])
            for i in range(1, len(iv)):
                if iv[i][0] < iv[i - 1][1] - 1e-6:
                    problems['player_overlap'] += 1

        # ---------- per player
        prow = {}
        for pid, p in P.items():
            out = min(p['left'] if p['left'] is not None else END, END)
            present = max(0.0, (out - p['arr']) / MIN)
            mine = [m for m in started if pid in m['players']]
            play = sum(((m['ended'] if m['ended'] is not None else END) - m['started']) / MIN for m in mine)
            rest = sum((min(b, END) - a) / MIN for a, b in p['rests'])
            spells = [((b - a) / MIN, why, a, b) for a, b, why in p['spells'] if b > a or why == 'start']
            wait = sum(x[0] for x in spells)
            tail_wait = sum(max(0.0, (b - max(a, cutT)) / MIN) for _, why, a, b in spells if why == 'end')
            full = p['arr'] == T0 and p['dep'] is None and p['left'] is None
            prow[pid] = dict(seed=seed, engine=engine, generator=gen, week=wk, player=pid, arrival_min=(p['arr'] - T0) / MIN, planned_dep_min=None if p['dep'] is None else (p['dep'] - T0) / MIN,
                             left_min=None if p['left'] is None else (p['left'] - T0) / MIN, present_min=present, starts=len([m for m in mine if m['kind'] == 'ranked']),
                             completed=played[pid], wins=pts[pid], court_min=play, rest_min=rest, n_rests=len(p['rests']), wait_min=wait, tail_wait_min=tail_wait,
                             longest_spell_min=max([x[0] for x in spells], default=0.0), longest_spell_to_start_min=max([x[0] for x in spells if x[1] == 'start'], default=0.0),
                             n_spells=len(spells), full_window=int(full), full_window_no_rest=int(full and not p['rests']), unaccounted_min=present - play - rest - wait)
            if abs(prow[pid]['unaccounted_min']) > 1e-3:
                problems['time_not_reconciled'] += 1
            for x in spells:
                if x[1] == 'start':
                    pass
        player_rows.extend(prow.values())
        spells_all = [((b - a) / MIN) for p in P.values() for a, b, why in p['spells'] if why == 'start']

        # ---------- dispatch priority sanity
        inv_d = 0
        longest_skipped = 0
        nd = 0
        for t, d in dispatches.items():
            if t >= END:
                continue
            nd += 1
            snap = d['snap']
            chosen = [c for c in d['chosen'] if c in snap]
            elig = {u: v for u, v in snap.items() if v['dep'] is None or v['dep'] - t >= CUT * MIN}
            un = [u for u in elig if u not in d['chosen']]
            dominated = set()
            for u in un:
                for c in chosen:
                    if snap[u]['starts'] < snap[c]['starts'] and snap[u]['since'] < snap[c]['since'] - 1:
                        dominated.add(u)
            # weak form: someone waited >= 10 min longer with no more starts than a chosen player
            weak = set()
            for u in un:
                for c in chosen:
                    if snap[u]['starts'] <= snap[c]['starts'] and snap[u]['since'] < snap[c]['since'] - 10 * MIN:
                        weak.add(u)
            inv_d += 1 if dominated else 0
            longest_skipped += 1 if weak else 0
            disp_rows.append(dict(seed=seed, engine=engine, generator=gen, week=wk, t_min=(t - T0) / MIN, eligible=len(elig), ready=len(snap), chosen=len(d['chosen']), unchosen_eligible=len(un), strictly_dominated=len(dominated), weakly_dominated=len(weak)))

        # ---------- court time accounting (piecewise constant between events)
        times = sorted(set([T0, END, cutT] + [min(max(e['occurredAt'], T0), END) for e in ev] + [T0 + i * 10 * MIN for i in range(NB + 1)]))
        # interval lists
        def court_state(c, a):
            for m in M.values():
                if m['court'] != c:
                    continue
                if m['started'] is not None and m['started'] <= a < (m['ended'] if m['ended'] is not None else END):
                    return 'play'
                r_end = m['started'] if m['started'] is not None else (m['ended'] if m['ended'] is not None else END)
                if m['reserved'] <= a < r_end:
                    return 'called'
            return 'free'

        def ready_at(a):
            raw = cf = 0
            for pid, p in P.items():
                if any(x <= a < y for x, y, _ in p['spells']):
                    busy = any(m['reserved'] <= a < (m['started'] if m['started'] is not None else (m['ended'] or END)) for m in M.values() if pid in m['players'])
                    if busy:
                        continue
                    raw += 1
                    if p['dep'] is None or p['dep'] - a >= CUT * MIN:
                        cf += 1
            return raw, cf

        acc = collections.Counter()
        bins = [collections.Counter() for _ in range(NB)]
        for a, b in zip(times, times[1:]):
            if b <= a:
                continue
            dt = (b - a) / MIN
            st = [court_state(c, a) for c in courts]
            free = st.count('free')
            raw, cf = ready_at(a)
            acc['played'] += st.count('play') * dt
            acc['called'] += st.count('called') * dt
            bi = min(NB - 1, int((a - T0) // (10 * MIN)))
            bins[bi]['play'] += st.count('play') * dt
            bins[bi]['called'] += st.count('called') * dt
            if a < cutT:
                f_cf = min(free, cf // 4)
                f_raw = min(free, raw // 4)
                acc['idle_pre_avoidable_canfinish'] += f_cf * dt
                acc['idle_pre_avoidable_rawready'] += f_raw * dt
                acc['idle_pre_noplayers'] += (free - f_raw) * dt
                bins[bi]['idle_avoid'] += f_raw * dt
                bins[bi]['idle_noplayers'] += (free - f_raw) * dt
            else:
                f_raw = min(free, raw // 4)
                acc['idle_cut_total'] += free * dt
                acc['idle_cut_with4ready'] += f_raw * dt
                bins[bi]['idle_cutoff_with4'] += f_raw * dt
                bins[bi]['idle_cutoff_without4'] += (free - f_raw) * dt
        for i, bcount in enumerate(bins):
            prof_rows.append(dict(seed=seed, engine=engine, generator=gen, week=wk, bin_start_min=i * 10, **{k: bcount[k] / 10 for k in ['play', 'called', 'idle_avoid', 'idle_noplayers', 'idle_cutoff_with4', 'idle_cutoff_without4']}))
        # per-court tail: from the end of the last activity on the court to the end of the booking
        for c in courts:
            ms = [m for m in M.values() if m['court'] == c and m['started'] is not None]
            last_end = max([(m['ended'] if m['ended'] is not None else END) for m in ms], default=T0)
            last = max(ms, key=lambda m: m['started']) if ms else None
            L = (END - last_end) / MIN
            raw, cf = ready_at(last_end) if last_end < END else (0, 0)
            tail_rows.append(dict(seed=seed, engine=engine, generator=gen, week=wk, court=c, tail_free_min=L, ready_at_tail_start=raw, last_set_status=last['status'] if last else None,
                                  last_set_start_min=(last['started'] - T0) / MIN if last else None, last_set_played_min=((last['ended'] or END) - last['started']) / MIN if last else None,
                                  last_set_planned_min=planned.get(last['id'], {}).get('minutes') if last else None))

        # ---------- repetition
        prev = {}
        prev_end = {}
        same3 = same4 = straight = 0
        together = collections.Counter()
        partner = collections.Counter()
        opp = collections.Counter()
        last_res = {}
        kept = opposed = cont_winners = 0
        fin_by_end = sorted([m for m in ranked_started if m['ended'] is not None], key=lambda m: m['ended'])
        fi = 0
        for m in ranked_started:
            # results known before this set was reserved
            while fi < len(fin_by_end) and fin_by_end[fi]['ended'] <= m['reserved']:
                f = fin_by_end[fi]
                fi += 1
                if f['status'] == 'completed' and f['first']:
                    w = 0 if f['first'][0] > f['first'][1] else 1
                    for side, team in enumerate(f['teams']):
                        for i, pid in enumerate(team):
                            last_res[pid] = (team[1 - i], side == w)
            ov = 0
            grp = None
            for p in m['players']:
                if p in prev:
                    o = [x for x in m['players'] if x in prev[p]]
                    if len(o) > ov:
                        ov, grp = len(o), o
            if ov >= 3:
                same3 += 1
                if all(m['reserved'] - prev_end.get(x, -1e18) <= 3 * MIN for x in grp):
                    straight += 1
            if ov == 4:
                same4 += 1
            for i in range(4):
                for j in range(i + 1, 4):
                    together[pk(m['players'][i], m['players'][j])] += 1
            for team in m['teams']:
                a, b = team
                partner[pk(a, b)] += 1
                season_partner[pk(a, b)] += 1
                if last_res.get(a) == (b, True) and last_res.get(b) == (a, True):
                    kept += 1
            for a in m['teams'][0]:
                for b in m['teams'][1]:
                    opp[pk(a, b)] += 1
                    if last_res.get(a) == (b, True) and last_res.get(b) == (a, True):
                        opposed += 1
            cont_winners += sum(1 for p in m['players'] if last_res.get(p, (None, False))[1] and m['reserved'] - prev_end.get(p, -1e18) <= 3 * MIN)
            for p in m['players']:
                prev[p] = m['players']
                prev_end[p] = m['ended'] if m['ended'] is not None else END
            # a started set clears "last result" until it completes (handled by time order above)
            for p in m['players']:
                last_res.pop(p, None)
        nR = len(ranked_started)

        fw = [r for r in prow.values() if r['full_window_no_rest']]
        fw2 = [r for r in prow.values() if r['full_window']]
        allp = list(prow.values())
        rate = [r['starts'] / (r['present_min'] - r['rest_min']) * 60 for r in allp if r['present_min'] - r['rest_min'] >= 60]
        durs = [(m['ended'] - m['started']) / MIN for m in final]
        sess_rows.append(dict(
            seed=seed, engine=engine, generator=gen, week=wk, session=s['sessionId'], attendance=len(P), late=sum(1 for p in P.values() if p['arr'] > T0), planned_early=sum(1 for p in P.values() if p['dep'] is not None),
            sets_started=nR, sets_final=len(final), sets_interrupted=sum(1 for m in started if m['status'] == 'interrupted'), sets_cancelled=sum(1 for m in M.values() if m['status'] == 'cancelled'),
            interrupted_by_departure=sum(1 for m in started if m['status'] == 'interrupted' and m['ended'] < END - 1), interrupted_min=sum((m['ended'] - m['started']) / MIN for m in started if m['status'] == 'interrupted'),
            points=sum(pts.values()), champions=len(champs), champion_points=top, corrections=sum(m['corrected'] for m in M.values()),
            n_full=len(fw), start_spread_full=(max(r['starts'] for r in fw) - min(r['starts'] for r in fw)) if fw else None,
            courtmin_spread_full=(max(r['court_min'] for r in fw) - min(r['court_min'] for r in fw)) if fw else None,
            n_full_incl_rest=len(fw2), start_spread_full_incl_rest=(max(r['starts'] for r in fw2) - min(r['starts'] for r in fw2)) if fw2 else None,
            courtmin_spread_full_incl_rest=(max(r['court_min'] for r in fw2) - min(r['court_min'] for r in fw2)) if fw2 else None,
            completed_spread_full=(max(r['completed'] for r in fw) - min(r['completed'] for r in fw)) if fw else None,
            starts_per_hour_min=min(rate) if rate else None, starts_per_hour_max=max(rate) if rate else None,
            wait_mean=sum(r['wait_min'] for r in allp) / len(allp), wait_max=max(r['wait_min'] for r in allp), tail_wait_mean=sum(r['tail_wait_min'] for r in allp) / len(allp),
            spell_p90=sorted(spells_all)[min(len(spells_all) - 1, int(0.9 * len(spells_all)))] if spells_all else None, spell_max=max(spells_all, default=None),
            dispatches=nd, dispatch_strict_inversions=inv_d, dispatch_weak_inversions=longest_skipped,
            booked_min=C * (END - T0) / MIN, played_min=acc['played'], called_min=acc['called'], idle_pre_avoidable_canfinish=acc['idle_pre_avoidable_canfinish'], idle_pre_avoidable_rawready=acc['idle_pre_avoidable_rawready'],
            idle_pre_noplayers=acc['idle_pre_noplayers'], idle_cut_total=acc['idle_cut_total'], idle_cut_with4ready=acc['idle_cut_with4ready'],
            same3_share=same3 / nR if nR else None, same4_share=same4 / nR if nR else None, same3_straight_back_share=straight / nR if nR else None,
            max_pair_together=max(together.values(), default=None), partner_repeats=sum(v - 1 for v in partner.values() if v > 1), partnerships=sum(partner.values()),
            opponent_pairs_repeated=sum(1 for v in opp.values() if v > 1), opponent_pairs=len(opp), winners_kept_together=kept, winners_opposed=opposed, winners_continuing=cont_winners,
            median_set_min=sorted(durs)[len(durs) // 2] if durs else None, problems=';'.join(f'{k}={v}' for k, v in sorted(problems.items()))))
        for m in ranked_started:
            g = planned.get(m['id'], {})
            set_rows.append(dict(seed=seed, engine=engine, generator=gen, week=wk, match=m['id'], court=m['court'], a1=m['teams'][0][0], a2=m['teams'][0][1], b1=m['teams'][1][0], b2=m['teams'][1][1],
                                 reserved_min=(m['reserved'] - T0) / MIN, start_min=(m['started'] - T0) / MIN, end_min=((m['ended'] or END) - T0) / MIN, status=m['status'], final=int(m in final),
                                 gamesA=m['score'][0] if m['score'] else None, gamesB=m['score'][1] if m['score'] else None, first_gamesA=m['first'][0] if m['first'] else None, first_gamesB=m['first'][1] if m['first'] else None,
                                 corrected=m['corrected'], planned_min=g.get('minutes'), hidden_d=g.get('hiddenDifference'), truthA=(g.get('score') or {}).get('gamesA'), truthB=(g.get('score') or {}).get('gamesB'),
                                 snap_engine=m['snap_engine'], exact=m['exact'], evaluated=m['evaluated'], budget_hit=int(bool(m['approx']) and ('budget' in m['approx']))))
    integrity.append(dict(seed=seed, engine=engine, generator=gen, distinct_partnerships=len(season_partner), partnerships=sum(season_partner.values())))


files = sorted(glob.glob(os.path.join(run_dir, 'traces', '*.json')))
for f in files:
    process(json.load(open(f)))


def dump(name, rows):
    if not rows:
        return
    keys = list(rows[0].keys())
    with open(os.path.join(out_dir, name), 'w', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=keys)
        w.writeheader()
        for r in rows:
            w.writerow({k: (round(v, 6) if isinstance(v, float) else v) for k, v in r.items()})


dump('sessions.csv', sess_rows)
dump('players.csv', player_rows)
dump('sets.csv', set_rows)
dump('dispatches.csv', disp_rows)
dump('court_tails.csv', tail_rows)
dump('idle_profile.csv', prof_rows)
dump('season_partnerships.csv', integrity)
print(f'{len(files)} traces, {len(sess_rows)} sessions, {len(set_rows)} started sets, {len(player_rows)} player-sessions -> {out_dir}')
