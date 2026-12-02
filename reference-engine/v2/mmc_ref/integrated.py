"""Integrated system validation: FRE + AME + ACR + competition working together through whole sessions.

A discrete-event simulation of real session mechanics (asynchronous courts, organizer approval delay,
late arrivals, planned early departures, voluntary rest, a walk-in, interrupted sets, a score correction
weeks later), run under five policies on the same attendance and hidden abilities:

  random        four random waiting players, random pairing
  winner_first  winners stay on, challengers by longest wait
  fair_random   V2 fairness selection, random pairing
  fre_fallback  V2 fairness selection, fallback pairing (split winners)      <- Milestone 01
  v2_full       V2 fairness + Adaptive Matchmaking with ACR skills and SCI   <- Milestones 01-03

Every policy is accounted by the same V2 fairness ledger, so fairness numbers are comparable.
Synthetic data: hidden skills exist only here. Nothing in this file is evidence about real play.

    python -m mmc_ref.integrated --weeks 12 --out runs/<name>
"""
from __future__ import annotations

import argparse
import heapq
import json
import os
import random
import time
from fractions import Fraction
from multiprocessing import Pool
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import numpy as np  # noqa: E402

from . import acr, ame, fre, pipeline  # noqa: E402
from .acr import Config, Match  # noqa: E402
from .benchmark import _sig, play_set  # noqa: E402
from .competition import CompMatch, champions, points_board  # noqa: E402
from .fre import MIN, Session  # noqa: E402
from .likelihood import set_win_probability  # noqa: E402

SCENARIOS = {
    "12_on_3": dict(attend=12, courts=3),
    "13_on_3": dict(attend=13, courts=3),
    "18_on_3": dict(attend=18, courts=3),
    "20_on_3": dict(attend=20, courts=3),
    "24_on_4": dict(attend=24, courts=4),
    "30_on_5": dict(attend=30, courts=5),
    "mixed": dict(attend=None, courts=None, cycle=[(18, 3), (13, 3), (20, 3), (12, 3), (24, 4), (16, 2), (19, 3), (8, 2)]),
}
POLICIES = ("random", "winner_first", "fair_random", "fre_fallback", "v2_full")
SESSION_MIN = 240
AME_SIM = ame.Params(solver_budget_ms=400, restarts=8)


def true_set_prob(d):
    return set_win_probability(d, 0.0, 0.0)


def run_season(job):
    scenario, policy, seed, weeks = job
    sc = SCENARIOS[scenario]
    rng = random.Random(seed * 1009 + sum(map(ord, scenario)))  # same world for every policy
    prng = random.Random(seed * 7 + sum(map(ord, policy)))  # the policy's own choices
    roster = [f"p{i:02d}" for i in range(36)]
    skill = {p: rng.gauss(0.0, 0.45) for p in roster}
    cfg = Config()
    store = pipeline.Store()
    evidence: list[Match] = []
    comp: list[CompMatch] = []
    partner_hist: dict = {}
    opponent_hist: dict = {}
    out = {"scenario": scenario, "policy": policy, "seed": seed, "sessions": [], "latency_ms": [], "exact": 0, "bounded": 0, "rating_runs": 0, "rating_failures": 0, "violations": []}
    mid_counter = 0
    correction_target = None
    for w in range(weeks):
        for p in roster:
            skill[p] += rng.gauss(0.0, 0.04)
        n, courts = (sc["cycle"][w % len(sc["cycle"])] if sc.get("cycle") else (sc["attend"], sc["courts"]))
        here = rng.sample(roster, n)
        walk_in = rng.choice([p for p in roster if p not in here]) if rng.random() < 0.5 else None
        plan = {}
        for p in here:
            late = rng.random() < 0.20
            early = rng.random() < 0.10
            plan[p] = (int((10 + 35 * rng.random()) * MIN) if late else 0, int((SESSION_MIN - (30 + 30 * rng.random())) * MIN) if early else None)
        if walk_in:
            plan[walk_in] = (int((40 + 60 * rng.random()) * MIN), None)
        world = random.Random(rng.random())  # outcomes, durations, rests: identical stream per policy only up to divergence
        s = Session(cutoff_min=38, seed=f"{scenario}-{seed}-{w}")
        for c in range(courts):
            end = SESSION_MIN * MIN if world.random() < 0.8 else int((150 + 60 * world.random()) * MIN)
            s.add_court(f"c{c + 1}", [(0, end)])
        for p in plan:
            s.add_player(p)
        pipeline.open_session(store)
        x_open = dict(store.opening["x"])
        session_matches: list[Match] = []
        live_x = dict(x_open)
        played_today: set = set()
        q: list = []
        seq = 0

        def push(t, kind, data=None):
            nonlocal seq
            seq += 1
            heapq.heappush(q, (int(t), seq, kind, data))

        for p, (arr, dep) in plan.items():
            push(arr, "arrive", (p, dep))
            if dep is not None:
                push(dep, "leave", p)
        push(0, "tick", None)
        stats = {"matches": 0, "completed": 0, "interrupted": 0, "balanced_true": 0, "balanced_pred": 0, "pred_n": 0, "close": 0, "split_ok": 0, "split_n": 0, "repeat_partner": 0, "cutoff_starts": 0, "brier": 0.0}
        pending_approval = False
        last_winners: dict = {}

        def skills_snapshot():
            if policy != "v2_full":
                return ame.Skills()
            off = store.current_official()
            cov = {}
            if off:
                for p_, _, sg, _ in off.ratings:
                    if sg is not None:
                        cov[(p_, p_)] = sg * sg
            sci = pipeline.sci_for_session(store, played_today) if store.live else {}
            return ame.Skills(x=dict(live_x), sci=sci, cov=cov, default_var=cfg.sigma0**2, version=f"official-{off.version if off else 0}+live")

        def history():
            day = w * 7
            return ame.History(partners={k: [day - d for d in v] for k, v in partner_hist.items()}, opponents={k: [day - d for d in v] for k, v in opponent_hist.items()})

        def choose(t):
            """Return a list of (court, team_a, team_b, predicted set-win for a or None)."""
            courts_free = s.startable_courts(t)
            pool = s.assignable(t)
            k = min(len(courts_free), len(pool) // 4)
            if k == 0:
                return []
            t0 = time.perf_counter()
            res = []
            if policy == "v2_full":
                prop = ame.propose(s, t, skills_snapshot(), history(), AME_SIM)
                out["exact" if prop.exact else "bounded"] += 1
                res = [(a.court, a.team_a, a.team_b, a.quality.get("set_win_a")) for a in prop.assignments]
            elif policy == "fre_fallback":
                prop = ame.fallback(s, t)
                res = [(a.court, a.team_a, a.team_b, None) for a in prop.assignments]
            elif policy == "fair_random":
                pick = s.select_fair(t)
                for court, four in zip(pick["courts"], pick["groups"]):
                    four = list(four)
                    prng.shuffle(four)
                    res.append((court, (four[0], four[1]), (four[2], four[3]), None))
            elif policy == "random":
                sel = prng.sample(pool, 4 * k)
                res = [(courts_free[i], (sel[4 * i], sel[4 * i + 1]), (sel[4 * i + 2], sel[4 * i + 3]), None) for i in range(k)]
            else:  # winner_first
                order = sorted(pool, key=lambda p_: (0 if last_winners.get(p_) == s.players[p_].released_at and s.players[p_].released_at is not None and last_winners.get(p_) is not None else 1, -(s.wait_ms(s.players[p_], t)), p_))
                sel = order[: 4 * k]
                for i in range(k):
                    four = sel[4 * i : 4 * i + 4]
                    res.append((courts_free[i], (four[0], four[2]), (four[1], four[3]), None))
            out["latency_ms"].append((time.perf_counter() - t0) * 1000)
            return res

        while q:
            t, _, kind, data = heapq.heappop(q)
            if t > SESSION_MIN * MIN:
                break
            if kind == "arrive":
                p, dep = data
                s.check_in(p, t)
                if dep is not None:
                    s.set_planned_departure(p, dep, t)
            elif kind == "leave":
                p = data
                if s.players[p].status in ("waiting", "resting", "unavailable"):
                    s.depart(p, t)
                elif s.players[p].status in ("playing", "reserved"):
                    push(t + 2 * MIN, "leave", p)
                    continue
            elif kind == "return":
                if s.players[data].status == "resting":
                    s.return_(data, t)
            elif kind == "start":
                mids = [m for m in data if s.matches[m].state == "confirmed"]
                pending_approval = False
                if mids:
                    for m in mids:
                        c = s.courts[s.matches[m].court]
                        w_ = s._window(c, t)
                        if w_ is None or w_[1] - s.matches[m].confirmed_at < s.cutoff_ms:
                            stats["cutoff_starts"] += 1
                    s.start(mids, t)
                    for m in mids:
                        rec = s.matches[m]
                        ta, tb = rec.teams
                        d = skill[ta[0]] + skill[ta[1]] - skill[tb[0]] - skill[tb[1]]
                        ga, gb = play_set(_sig(d + world.gauss(0.0, 0.45)), world)
                        dur = max(18.0, (ga + gb) * 4.3 + world.gauss(0.0, 5.0))
                        w_end = max((e for _, e in s.courts[rec.court].windows), default=0)
                        if world.random() < 0.02:
                            push(min(t + int(dur * 0.5 * MIN), w_end), "finish", (m, None))  # injury
                        elif t + int(dur * MIN) > w_end:
                            push(w_end, "finish", (m, None))  # the booking ends first: no result
                        else:
                            push(t + int(dur * MIN), "finish", (m, (ga, gb)))
                        stats["matches"] += 1
                        tp = true_set_prob(d)
                        stats["balanced_true"] += 0.35 <= tp <= 0.65
                        for team in (ta, tb):
                            a_, b_ = sorted(team)
                            stats["repeat_partner"] += (a_, b_) in partner_hist and any(d_ == w * 7 for d_ in partner_hist[(a_, b_)])
                            if all(last_winners.get(x) is not None for x in team) and s.players[a_].last_ranked_partner == b_ and s.players[a_].last_ranked_won:
                                pass
            elif kind == "finish":
                m, score = data
                rec = s.matches[m]
                if rec.state != "playing":
                    continue
                if score is None:  # injury, or the booking ended first: no result
                    s.finish(m, t, completed=False, reason="interrupted")
                    stats["interrupted"] += 1
                    for x in rec.players:
                        last_winners[x] = None
                else:
                    ga, gb = score
                    ta, tb = rec.teams
                    winners = ta if ga > gb else tb
                    # winning-split bookkeeping: were both of last set's winners in this match, and on opposite sides?
                    s.finish(m, t, completed=True, winners=winners)
                    stats["completed"] += 1
                    stats["close"] += min(ga, gb) >= 4
                    mm = Match(m, w, ta, tb, ga, gb)
                    evidence.append(mm)
                    session_matches.append(mm)
                    comp.append(CompMatch(m, f"s{w}", f"2027-01-{1 + w % 28:02d}", ta, tb, ga, gb))
                    for team, other in ((ta, tb), (tb, ta)):
                        a_, b_ = sorted(team)
                        partner_hist.setdefault((a_, b_), []).append(w * 7)
                        for x in team:
                            for y in other:
                                opponent_hist.setdefault(tuple(sorted((x, y))), []).append(w * 7)
                    for x in rec.players:
                        played_today.add(x)
                        last_winners[x] = t if x in winners else None
                    if policy == "v2_full":
                        r_live = pipeline.live_refit(store, evidence, w, cfg)
                        live_x = {p_: e.x for p_, e in r_live.players.items()}
                    if correction_target is None and w == 0 and stats["completed"] == 3:
                        correction_target = m
                # voluntary rest after a set
                for x in rec.players:
                    if s.players[x].status == "waiting" and world.random() < 0.08:
                        s.rest(x, t)
                        push(t + int((8 + 20 * world.random()) * MIN), "return", x)
            # after any event: if something can start and nothing is awaiting approval, propose and approve
            if not pending_approval:
                picks = choose(t)
                if picks:
                    ta_ = t + int((0.5 + world.random()) * MIN)  # organizer reads and approves
                    mids = []
                    for court, team_a, team_b, pred in picks:
                        both = [x for x in (*team_a, *team_b)]
                        # split check before reserving
                        for x in both:
                            px = s.players[x]
                            partner = px.last_ranked_partner
                            if partner in both and px.last_ranked_won and s.players[partner].last_ranked_partner == x and x < partner:
                                stats["split_n"] += 1
                                stats["split_ok"] += not ({x, partner} <= set(team_a) or {x, partner} <= set(team_b))
                        mid_counter += 1
                        mid = f"w{w}m{mid_counter}"
                        try:
                            s.confirm(mid, court, (*team_a, *team_b), t, teams=(tuple(team_a), tuple(team_b)))
                        except fre.FairnessError as e:
                            out["violations"].append(f"{policy}: {e}")
                            continue
                        mids.append(mid)
                        if pred is not None:
                            stats["pred_n"] += 1
                            stats["balanced_pred"] += 0.35 <= pred <= 0.65
                    if mids:
                        pending_approval = True
                        push(ta_, "start", mids)
        # close the session: resolve anything in flight, publish standings, then the official rating
        end = SESSION_MIN * MIN
        for m in [x for x in s.matches.values() if x.state == "playing"]:
            s.finish(m.id, end, completed=False, reason="session ended")
            stats["interrupted"] += 1
        for m in [x for x in s.matches.values() if x.state == "confirmed"]:
            s.cancel(m.id, end)
        rep = s.report(end)
        board, _ = points_board([c for c in comp if c.session_id == f"s{w}"])
        pipeline.publish_standings(store, f"session:s{w}", [c for c in comp if c.session_id == f"s{w}"], watermark=len(evidence))
        if policy == "v2_full":
            out["rating_runs"] += 1
            snap = pipeline.close_and_publish_rating(store, evidence, w, cfg, len(evidence), len(evidence))
            out["rating_failures"] += snap is None
            if snap:
                rated = [p for p, _, _, _ in snap.ratings if sum(1 for mm in evidence if p in (*mm.team_a, *mm.team_b)) >= 3]
                if len(rated) > 4:
                    xs = np.array([snap.x()[p] for p in rated])
                    ts = np.array([skill[p] for p in rated])
                    stats["rank_corr"] = float(np.corrcoef(np.argsort(np.argsort(xs)), np.argsort(np.argsort(ts)))[0, 1])
        full = [r for r in rep["players"] if plan.get(r["player"], (1, 1)) == (0, None) and r["player"] != walk_in]
        starts = [r["starts"] for r in full]
        comps = [r["completed"] for r in full]
        stats.update(
            week=w,
            attend=n,
            courts=courts,
            usable_util=float(rep["usable_utilization"] or 0),
            booked_util=float(rep["booked_utilization"] or 0),
            start_spread=max(starts) - min(starts) if starts else 0,
            completed_spread=max(comps) - min(comps) if comps else 0,
            zero_starts=sum(1 for x in starts if x == 0),
            max_wait=float(max((r["max_wait_min"] for r in rep["players"]), default=Fraction(0))),
            mean_feasible_wait=float(sum(r["feasible_wait_min"] for r in rep["players"]) / max(1, len(rep["players"]))),
            max_skips=max((p.skips for p in s.players.values()), default=0),
            protected_at_end=sum(1 for p in s.players.values() if s.is_protected(p) and p.status == "waiting"),
            abs_time_debt=float(sum(abs(r["time_debt"]) for r in full) / max(1, len(full))),
            points_ok=sum(r["points"] for r in board) == 2 * sum(1 for c in comp if c.session_id == f"s{w}"),
            champions=len(champions(board)),
        )
        out["sessions"].append(stats)
    # a score correction three weeks later: the original session is republished, the rating is rerun on revised evidence
    if correction_target and weeks >= 4:
        i = next(k for k, mm in enumerate(evidence) if mm.id == correction_target)
        old = evidence[i]
        evidence[i] = Match(old.id, old.week, old.team_a, old.team_b, old.games_b, old.games_a, revision=2)
        ci = next(k for k, c in enumerate(comp) if c.id == correction_target)
        oc = comp[ci]
        comp[ci] = CompMatch(oc.id, oc.session_id, oc.date, oc.team_a, oc.team_b, oc.games_b, oc.games_a)
        before = len(store.standings)
        pub = pipeline.publish_standings(store, "session:s0", [c for c in comp if c.session_id == "s0"], watermark=len(evidence) + 1)
        out["correction"] = {"standings_revised": pub.status == "revised" and len(store.standings) == before + 1, "original_kept": store.standings[0].status == "published"}
        if policy == "v2_full":
            n_before = len(store.official)
            stale = pipeline.close_and_publish_rating(store, evidence, weeks - 1, cfg, run_watermark=len(evidence), current_watermark=len(evidence) + 1)
            fresh = pipeline.close_and_publish_rating(store, evidence, weeks - 1, cfg, len(evidence) + 1, len(evidence) + 1)
            out["correction"].update(stale_run_refused=stale is None, rerun_published=fresh is not None and len(store.official) == n_before + 1, earlier_snapshots_kept=len(store.official) == n_before + 1)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", type=int, default=12)
    ap.add_argument("--seeds", default="1,2,3")
    ap.add_argument("--scenarios", default=",".join(SCENARIOS))
    ap.add_argument("--policies", default=",".join(POLICIES))
    ap.add_argument("--out", default="runs/integrated")
    ap.add_argument("--procs", type=int, default=4)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    jobs = [(sc, pol, int(sd), a.weeks) for sc in a.scenarios.split(",") for pol in a.policies.split(",") for sd in a.seeds.split(",")]
    t0 = time.time()
    with Pool(a.procs) as pool:
        results = pool.map(run_season, jobs, chunksize=1)
    summary = {"weeks": a.weeks, "seeds": a.seeds, "wall_seconds": round(time.time() - t0), "scenarios": {}}
    keys = ("usable_util", "booked_util", "start_spread", "completed_spread", "zero_starts", "max_wait", "mean_feasible_wait", "max_skips", "protected_at_end", "abs_time_debt", "completed", "interrupted", "cutoff_starts")
    for sc in a.scenarios.split(","):
        block = {}
        for pol in a.policies.split(","):
            rs = [r for r in results if r["scenario"] == sc and r["policy"] == pol]
            ss = [s for r in rs for s in r["sessions"]]
            e = {k: float(np.mean([s[k] for s in ss])) for k in keys}
            e["worst_wait"] = float(max(s["max_wait"] for s in ss))
            e["worst_skips"] = int(max(s["max_skips"] for s in ss))
            m = sum(s["matches"] for s in ss)
            e["sessions"] = len(ss)
            e["close_rate"] = sum(s["close"] for s in ss) / max(1, sum(s["completed"] for s in ss))
            e["balanced_true_rate"] = sum(s["balanced_true"] for s in ss) / max(1, m)
            e["repeat_partner_rate"] = sum(s["repeat_partner"] for s in ss) / max(1, 2 * m)
            sn = sum(s["split_n"] for s in ss)
            e["winning_split_rate"] = (sum(s["split_ok"] for s in ss) / sn) if sn else None
            e["winning_split_cases"] = sn
            pn = sum(s["pred_n"] for s in ss)
            e["balanced_pred_rate"] = (sum(s["balanced_pred"] for s in ss) / pn) if pn else None
            lat = [x for r in rs for x in r["latency_ms"]]
            e["latency_p50_ms"], e["latency_p95_ms"], e["latency_max_ms"] = (float(np.percentile(lat, 50)), float(np.percentile(lat, 95)), float(max(lat))) if lat else (0, 0, 0)
            e["exact_share"] = sum(r["exact"] for r in rs) / max(1, sum(r["exact"] + r["bounded"] for r in rs)) if pol == "v2_full" else None
            e["violations"] = sum(len(r["violations"]) for r in rs)
            e["points_ok"] = all(s["points_ok"] for s in ss)
            e["rating_failures"] = sum(r["rating_failures"] for r in rs)
            e["rating_runs"] = sum(r["rating_runs"] for r in rs)
            rc = [s["rank_corr"] for s in ss if "rank_corr" in s and s["week"] == a.weeks - 1]
            e["final_rank_corr"] = float(np.mean(rc)) if rc else None
            e["correction"] = [r.get("correction") for r in rs]
            block[pol] = e
        summary["scenarios"][sc] = block
    (out / "summary.json").write_text(json.dumps(summary, indent=1))
    (out / "per_run.json").write_text(json.dumps(results))
    print("done", summary["wall_seconds"], "s")


if __name__ == "__main__":
    main()
