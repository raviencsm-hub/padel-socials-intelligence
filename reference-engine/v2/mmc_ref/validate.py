"""ACR validation suite: chronological prediction, calibration, skill accuracy, coverage, volatility.

Synthetic data only. Hidden skills exist here and never in a real club, so nothing in this file is
evidence of real-world accuracy (docs/08, docs/17).

Protocol
--------
* Scenarios differ from the fitted model on purpose (larger match shock, partner chemistry, sticky
  partnerships, disconnected groups, realistic low volume).
* Every model predicts a week's sets from earlier weeks only, then learns that week.
* Comparator step sizes AND the candidate's own parameters are chosen on TRAIN seeds only.
  TEST seeds are evaluated once, with the configuration already fixed and recorded.
* Results are written per model, scenario, seed and horizon, then averaged with a standard deviation.

    python -m mmc_ref.validate --out runs/<name>
"""
from __future__ import annotations

import argparse
import itertools
import json
import os
import random
import time
from math import exp
from multiprocessing import Pool
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")  # one thread per process: no oversubscription, honest timings
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import numpy as np  # noqa: E402

from .acr import Config, Match, fit  # noqa: E402
from .baselines import ScoreElo, WinElo  # noqa: E402
from .benchmark import _sig, _spearman, play_set  # noqa: E402
from .likelihood import set_win_given_p  # noqa: E402

HORIZONS = (4, 12, 52)

SCENARIOS = {
    # name: roster, attend range, courts, rounds per session, generator options
    "dense": dict(roster=22, attend=(16, 20), courts=3, rounds=7),
    "realistic": dict(roster=22, attend=(15, 20), courts=3, rounds=4),  # about 2.5-3.2 sets per player per session
    "chemistry": dict(roster=22, attend=(15, 20), courts=3, rounds=4, chemistry=0.25),
    "sticky_partners": dict(roster=22, attend=(15, 20), courts=3, rounds=4, sticky=0.8),  # weak individual contrasts
    "two_groups": dict(roster=24, attend=(16, 20), courts=3, rounds=4, split_until=8),  # disconnected for 8 weeks, then mixed
}


def simulate(seed: int, weeks: int, scenario: str):
    o = SCENARIOS[scenario]
    rng = random.Random(seed * 7919 + sum(map(ord, scenario)))
    players = [f"p{i:02d}" for i in range(o["roster"])]
    skill = {p: rng.gauss(0.0, 0.45) for p in players}
    trend = {players[0]: 0.02, players[1]: -0.02}
    entry = {p: 0 for p in players}
    entry[players[-1]] = entry[players[-2]] = 4
    favourite = {}  # sticky partnerships
    if o.get("sticky"):
        order = players[:]
        rng.shuffle(order)
        for a, b in zip(order[::2], order[1::2]):
            favourite[a], favourite[b] = b, a
    chem: dict = {}
    matches, truth, mid = [], [], 0
    for w in range(weeks):
        for p in players:
            skill[p] += rng.gauss(0.0, 0.04) + trend.get(p, 0.0)
        truth.append(dict(skill))
        pool = [p for p in players if entry[p] <= w]
        here = rng.sample(pool, min(len(pool), rng.randint(*o["attend"])))
        groups = [here]
        if o.get("split_until") and w < o["split_until"]:
            half = set(players[: len(players) // 2])
            groups = [[p for p in here if p in half], [p for p in here if p not in half]]
        played = {p: 0 for p in here}
        for _ in range(o["rounds"]):
            courts_left = o["courts"]
            for g in groups:
                order = sorted(g, key=lambda p: (played[p], rng.random()))
                for c in range(len(order) // 4):
                    if courts_left == 0:
                        break
                    courts_left -= 1
                    four = order[4 * c : 4 * c + 4]
                    rng.shuffle(four)
                    ta, tb = (four[0], four[1]), (four[2], four[3])
                    if favourite and rng.random() < o["sticky"]:
                        f = favourite.get(four[0])
                        if f in four:
                            rest = [p for p in four if p not in (four[0], f)]
                            ta, tb = (four[0], f), (rest[0], rest[1])
                    d = skill[ta[0]] + skill[ta[1]] - skill[tb[0]] - skill[tb[1]]
                    if o.get("chemistry"):
                        for sign, t in ((1, ta), (-1, tb)):
                            key = tuple(sorted(t))
                            chem.setdefault(key, rng.gauss(0.0, o["chemistry"]))
                            d += sign * chem[key]
                    ga, gb = play_set(_sig(d + rng.gauss(0.0, 0.45)), rng)
                    matches.append(Match(f"m{mid:05d}", w, ta, tb, ga, gb))
                    mid += 1
                    for p in four:
                        played[p] += 1
    return matches, truth, entry


def _net_predict(result, cfg, m, use_cov=True):
    if result is None:
        return 0.5
    if use_cov:
        return result.predict_set_win(m.team_a, m.team_b, cfg)
    mean, _ = result.contrast(m.team_a, m.team_b)
    return float(set_win_given_p(_sig(mean)))


def _metrics(rows):
    p = np.clip(np.array([r[0] for r in rows]), 1e-9, 1 - 1e-9)
    y = np.array([r[1] for r in rows])
    conf = np.where(p >= 0.5, p, 1 - p)
    hit = np.where(p >= 0.5, y, 1 - y)
    ece, bins = 0.0, []
    for lo, hi in ((0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 1.01)):
        k = (conf >= lo) & (conf < hi)
        if k.sum():
            ece += k.mean() * abs(conf[k].mean() - hit[k].mean())
            bins.append([lo, int(k.sum()), round(float(conf[k].mean()), 4), round(float(hit[k].mean()), 4)])
    return {"n": len(rows), "log_loss": float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean()), "brier": float(((p - y) ** 2).mean()), "ece": float(ece), "bins": bins}


def run_one(job):
    """One scenario and seed: all models, all horizons."""
    scenario, seed, weeks, model_cfgs, elo = job
    matches, truth, entry = simulate(seed, weeks, scenario)
    by_week: dict = {}
    for m in matches:
        by_week.setdefault(m.week, []).append(m)
    nets = {name: {"cfg": Config(**kw), "use_cov": kw.get("legacy_lambda") is None, "fit": None, "weekly": []} for name, kw in model_cfgs.items()}
    elos = {"winner-only Elo": WinElo(elo["win_k"], elo["win_scale"]), "score-aware Elo": ScoreElo(elo["score_k"])}
    preds = {name: [] for name in [*nets, *elos]}
    elo_weekly = {name: [] for name in elos}
    fit_seconds = {name: 0.0 for name in nets}
    history: list = []
    snaps: dict = {}
    for w in range(weeks):
        todays = by_week.get(w, [])
        for name, n in nets.items():  # pre-match state for week w: evidence strictly before w
            if history:
                t0 = time.perf_counter()
                n["fit"] = fit(history, w, n["cfg"], entry_weeks=entry)
                fit_seconds[name] += time.perf_counter() - t0
        for m in todays:
            y = 1.0 if m.games_a > m.games_b else 0.0
            for name, n in nets.items():
                preds[name].append((w, _net_predict(n["fit"], n["cfg"], m, n["use_cov"]), y))
            for name, e in elos.items():
                preds[name].append((w, e.predict(m), y))
        for e in elos.values():
            for m in todays:
                e.update(m)
        history.extend(todays)
        # end-of-week official-style fit, for volatility and accuracy snapshots
        for name, n in nets.items():
            r = fit(history, w, n["cfg"], entry_weeks=entry)
            n["weekly"].append({p: (e.x, e.sigma, e.sets, e.status, e.weak_contrast) for p, e in r.players.items()})
            n["last"] = r
        for name, e in elos.items():
            elo_weekly[name].append(dict(e.x))
        if w + 1 in HORIZONS:
            snap = {}
            for name, n in nets.items():
                est = n["weekly"][-1]
                rated = [p for p, v in est.items() if v[2] >= 3]
                xs = np.array([est[p][0] for p in rated])
                ts = np.array([truth[w][p] for p in rated])
                err = (xs - xs.mean()) - (ts - ts.mean())
                r = n["last"]
                e = {"spearman": _spearman(xs, ts), "rmse": float(np.sqrt((err**2).mean())), "rated": len(rated), "converged": r.converged, "cov_valid": r.covariance_valid, "states": r.diagnostics["states"], "components": len(r.components)}
                if r.covariance_valid:
                    sig = np.array([est[p][1] for p in rated])
                    e.update(coverage95=float((np.abs(err) <= 1.96 * sig).mean()), sigma_median=float(np.median(sig)))
                e["classes"] = {c: sum(1 for p in rated if est[p][3] == c) for c in ("provisional", "developing", "established")}
                e["weak_contrast"] = sum(1 for p in rated if est[p][4])
                e["min_sets"], e["median_sets"] = int(min(est[p][2] for p in rated)), float(np.median([est[p][2] for p in rated]))
                snap[name] = e
            for name, e in elos.items():
                rated = [p for p in e.x if sum(1 for m in history if p in (*m.team_a, *m.team_b)) >= 3]
                xs = np.array([e.x[p] for p in rated])
                ts = np.array([truth[w][p] for p in rated])
                snap[name] = {"spearman": _spearman(xs, ts), "rated": len(rated)}
            snaps[w + 1] = snap

    def volatility(weekly, getx):
        """Week-to-week change in the displayed rating, for players who played that week and for those who did not."""
        active, idle, first = [], [], []
        for w in range(1, len(weekly)):
            playing = {p for m in by_week.get(w, []) for p in (*m.team_a, *m.team_b)}
            for p in weekly[w]:
                if p in weekly[w - 1]:
                    d = abs(exp(getx(weekly[w][p])) - exp(getx(weekly[w - 1][p])))
                    (active if p in playing else idle).append(d)
        for p in set().union(*[set(wk) for wk in weekly]):
            for w, wk in enumerate(weekly):  # movement from 1.00 after a player's first session with a set
                if p in wk and any(p in (*m.team_a, *m.team_b) for m in by_week.get(w, [])) and not any(p in (*m.team_a, *m.team_b) for ww in range(w) for m in by_week.get(ww, [])):
                    first.append((abs(exp(getx(wk[p])) - 1.0), abs(getx(wk[p]) - 0.0), np.sign(getx(wk[p])) == np.sign(truth[w][p] - np.mean(list(truth[w].values())))))
                    break
        q = lambda a, k: float(np.quantile(a, k)) if len(a) else None
        return {
            "active_mean_abs_change": float(np.mean(active)) if active else None,
            "active_p95_abs_change": q(active, 0.95),
            "active_max_abs_change": float(np.max(active)) if active else None,
            "idle_mean_abs_change": float(np.mean(idle)) if idle else None,
            "idle_max_abs_change": float(np.max(idle)) if idle else None,
            "first_session_median_move": q([f[0] for f in first], 0.5),
            "first_session_p95_move": q([f[0] for f in first], 0.95),
            "first_session_max_move": float(np.max([f[0] for f in first])) if first else None,
            "first_session_direction_correct": float(np.mean([f[2] for f in first])) if first else None,
        }

    out = {"scenario": scenario, "seed": seed, "sets": len(matches), "snapshots": snaps, "fit_seconds": fit_seconds, "models": {}}
    for name in preds:
        out["models"][name] = {h: _metrics([(p, y) for (w, p, y) in preds[name] if 1 <= w < h]) for h in HORIZONS if h <= weeks}
    for name, n in nets.items():
        out["models"][name]["volatility"] = volatility(n["weekly"], lambda v: v[0])
    for name in elos:
        out["models"][name]["volatility"] = volatility(elo_weekly[name], lambda v: v)
    return out


def _tune_elo(seeds, weeks):
    def loss(make):
        tot, n = 0.0, 0
        for s in seeds:
            ms, _, _ = simulate(s, weeks, "realistic")
            e, wk = make(), {}
            for m in ms:
                wk.setdefault(m.week, []).append(m)
            for w in sorted(wk):
                for m in wk[w]:
                    if w >= 1:
                        p = min(max(e.predict(m), 1e-9), 1 - 1e-9)
                        y = 1.0 if m.games_a > m.games_b else 0.0
                        tot -= y * np.log(p) + (1 - y) * np.log(1 - p)
                        n += 1
                for m in wk[w]:
                    e.update(m)
        return tot / n

    win = min(((loss(lambda k=k, s=s: WinElo(k, s)), k, s) for k in (0.03, 0.05, 0.08, 0.12, 0.18, 0.25) for s in (1.0, 1.5, 2.0, 3.0)), key=lambda t: t[0])
    sc = min(((loss(lambda k=k: ScoreElo(k)), k) for k in (0.005, 0.01, 0.015, 0.02, 0.03, 0.05, 0.08)), key=lambda t: t[0])
    return {"win_k": win[1], "win_scale": win[2], "win_train_loss": float(win[0]), "score_k": sc[1], "score_train_loss": float(sc[0])}


def _tune_job(job):
    kw, seed, weeks = job
    cfg = Config(**kw)
    ms, _, entry = simulate(seed, weeks, "realistic")
    wk: dict = {}
    for m in ms:
        wk.setdefault(m.week, []).append(m)
    rows, hist = [], []
    for w in range(weeks):
        r = fit(hist, w, cfg, entry_weeks=entry) if hist else None
        for m in wk.get(w, []):
            if w >= 1:
                rows.append((_net_predict(r, cfg, m), 1.0 if m.games_a > m.games_b else 0.0))
        hist.extend(wk.get(w, []))
    m = _metrics(rows)
    return kw, seed, m["log_loss"], m["ece"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", type=int, default=52)
    ap.add_argument("--train-seeds", default="101,102,103,104")
    ap.add_argument("--test-seeds", default="201,202,203,204,205,206,207,208")
    ap.add_argument("--tune-weeks", type=int, default=20)
    ap.add_argument("--scenarios", default=",".join(SCENARIOS))
    ap.add_argument("--out", default="runs/validate")
    ap.add_argument("--procs", type=int, default=4)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    train = [int(s) for s in a.train_seeds.split(",")]
    test = [int(s) for s in a.test_seeds.split(",")]
    t0 = time.time()

    # ---- 1. tune on TRAIN seeds only
    elo = _tune_elo(train, a.tune_weeks)
    grid = [dict(sigma_match=sm, tau=tau, sigma0=s0) for sm, tau, s0 in itertools.product((0.25, 0.45, 0.65), (0.03, 0.05, 0.08), (0.35, 0.50, 0.70))]
    with Pool(a.procs) as pool:
        tuned = pool.map(_tune_job, [(kw, s, a.tune_weeks) for kw in grid for s in train])
    table = []
    for kw in grid:
        ll = [t[2] for t in tuned if t[0] == kw]
        ec = [t[3] for t in tuned if t[0] == kw]
        table.append({**kw, "train_log_loss": float(np.mean(ll)), "train_ece": float(np.mean(ec))})
    table.sort(key=lambda r: r["train_log_loss"])
    best = {k: table[0][k] for k in ("sigma_match", "tau", "sigma0")}
    (out / "tuning.json").write_text(json.dumps({"train_seeds": train, "tune_weeks": a.tune_weeks, "scenario": "realistic", "elo": elo, "acr_grid": table, "selected": best}, indent=1))
    print("tuning done", round(time.time() - t0), "s; selected", best, "elo", elo, flush=True)

    # ---- 2. evaluate once on TEST seeds with the configurations fixed above
    model_cfgs = {
        "ACR candidate (registry defaults)": {},
        "ACR candidate (train-tuned)": best,
        "static score network": {"static": True},
        "legacy tempered (V1)": {"legacy_lambda": 0.35},
    }
    jobs = [(sc, s, a.weeks, model_cfgs, elo) for sc in a.scenarios.split(",") for s in test]
    with Pool(a.procs) as pool:
        results = pool.map(run_one, jobs, chunksize=1)
    (out / "per_seed.json").write_text(json.dumps(results, indent=0))

    # ---- 3. aggregate: mean and standard deviation across seeds
    summary = {"weeks": a.weeks, "train_seeds": train, "test_seeds": test, "selected_acr": best, "elo": elo, "wall_seconds": round(time.time() - t0), "scenarios": {}}
    for sc in a.scenarios.split(","):
        rs = [r for r in results if r["scenario"] == sc]
        block = {"sets_per_season": float(np.mean([r["sets"] for r in rs])), "models": {}}
        for name in rs[0]["models"]:
            mb = {}
            for h in HORIZONS:
                if h > a.weeks:
                    continue
                e = {}
                for k in ("log_loss", "brier", "ece"):
                    v = [r["models"][name][h][k] for r in rs]
                    e[k] = [float(np.mean(v)), float(np.std(v, ddof=1))]
                    e[k + "_by_seed"] = [round(x, 4) for x in v]
                sn = [r["snapshots"][h][name] for r in rs]
                for k in ("spearman", "rmse", "coverage95", "sigma_median", "weak_contrast", "median_sets", "components"):
                    if all(k in s for s in sn):
                        v = [s[k] for s in sn]
                        e[k] = [float(np.mean(v)), float(np.std(v, ddof=1))]
                if "classes" in sn[0]:
                    e["classes_mean"] = {c: float(np.mean([s["classes"][c] for s in sn])) for c in sn[0]["classes"]}
                    e["all_converged"] = all(s["converged"] for s in sn)
                    e["all_cov_valid"] = all(s["cov_valid"] for s in sn)
                mb[h] = e
            vol = [r["models"][name]["volatility"] for r in rs]
            mb["volatility"] = {k: float(np.mean([v[k] for v in vol if v[k] is not None])) for k in vol[0] if any(v[k] is not None for v in vol)}
            if name in rs[0]["fit_seconds"]:
                mb["fit_seconds_per_season"] = float(np.mean([r["fit_seconds"][name] for r in rs]))
            block["models"][name] = mb
        summary["scenarios"][sc] = block
    (out / "summary.json").write_text(json.dumps(summary, indent=1))
    print("done", summary["wall_seconds"], "s", flush=True)


if __name__ == "__main__":
    main()
