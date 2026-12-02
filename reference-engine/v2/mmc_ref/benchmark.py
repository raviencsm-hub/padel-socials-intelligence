"""Chronological benchmark of the ACR candidate against comparators on synthetic seasons.

Synthetic only: hidden skills are known here and never in a real club, so this says nothing about
real-world accuracy (docs/08, docs/17). The generator is deliberately NOT the fitted model: its match
shock is larger (0.45 vs the model's 0.25) and the "chemistry" variant adds partner-pair effects the
model cannot represent.

Protocol: every model predicts each week's sets using only earlier weeks, then learns that week.
Elo step sizes are tuned on training seeds and reported on separate test seeds.

    python -m mmc_ref.benchmark --weeks 52 --out runs/<name>
"""
from __future__ import annotations

import argparse
import json
import random
import time
from math import exp, log, sqrt
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from .acr import Config, Match, fit
from .baselines import ScoreElo, WinElo
from .likelihood import set_win_given_p

ROSTER, PER_WEEK_MIN, PER_WEEK_MAX, COURTS, ROUNDS = 22, 16, 20, 3, 7


def _sig(z):
    return 1.0 / (1.0 + exp(-z))


def play_set(p, rng):
    a = b = 0
    while True:
        if a == 6 and b == 6:
            return (7, 6) if rng.random() < p else (6, 7)
        if rng.random() < p:
            a += 1
        else:
            b += 1
        if (a >= 6 or b >= 6) and abs(a - b) >= 2:
            return a, b
        if a == 7 or b == 7:
            return a, b


def simulate(seed: int, weeks: int, generator: str = "additive"):
    """Returns (matches, truth) where truth[week][player] is the hidden skill that week."""
    rng = random.Random(seed)
    players = [f"p{i:02d}" for i in range(ROSTER)]
    skill = {p: rng.gauss(0.0, 0.45) for p in players}
    trend = {players[0]: 0.02, players[1]: -0.02}
    entry = {p: 0 for p in players}
    entry[players[-1]] = entry[players[-2]] = 4  # two entrants withheld until week 5
    chem: dict = {}
    matches, truth, mid = [], [], 0
    for w in range(weeks):
        for p in players:
            skill[p] += rng.gauss(0.0, 0.04) + trend.get(p, 0.0)
        truth.append(dict(skill))
        pool = [p for p in players if entry[p] <= w]
        here = rng.sample(pool, min(len(pool), rng.randint(PER_WEEK_MIN, PER_WEEK_MAX)))
        played = {p: 0 for p in here}
        for _ in range(ROUNDS):
            order = sorted(here, key=lambda p: (played[p], rng.random()))  # fewest sets first, random within ties
            for c in range(COURTS):
                four = order[4 * c : 4 * c + 4]
                if len(four) < 4:
                    break
                rng.shuffle(four)
                ta, tb = (four[0], four[1]), (four[2], four[3])
                d = skill[ta[0]] + skill[ta[1]] - skill[tb[0]] - skill[tb[1]]
                if generator == "chemistry":
                    for sign, t in ((1, ta), (-1, tb)):
                        key = tuple(sorted(t))
                        chem.setdefault(key, rng.gauss(0.0, 0.25))
                        d += sign * chem[key]
                ga, gb = play_set(_sig(d + rng.gauss(0.0, 0.45)), rng)
                matches.append(Match(f"m{mid:05d}", w, ta, tb, ga, gb))
                mid += 1
                for p in four:
                    played[p] += 1
    return matches, truth


def _spearman(a, b):
    ra, rb = np.argsort(np.argsort(a)), np.argsort(np.argsort(b))
    return float(np.corrcoef(ra, rb)[0, 1])


class NetworkModel:
    def __init__(self, name, cfg, use_cov):
        self.name, self.cfg, self.use_cov = name, cfg, use_cov
        self.fit_result = None

    def refit(self, history, week):
        self.fit_result = fit(history, week, self.cfg)

    def predict(self, m):
        r = self.fit_result
        if r is None:
            return 0.5
        if self.use_cov:
            return r.predict_set_win(m.team_a, m.team_b, self.cfg)
        mean, _ = r.contrast(m.team_a, m.team_b)
        return float(set_win_given_p(_sig(mean)))

    def estimates(self):
        return {p: (e.x, e.sigma, e.sets, e.status) for p, e in self.fit_result.players.items()} if self.fit_result else {}


def run_one(args):
    seed, weeks, generator, elo_k, score_k, elo_scale = args
    matches, truth = simulate(seed, weeks, generator)
    by_week: dict = {}
    for m in matches:
        by_week.setdefault(m.week, []).append(m)
    nets = [
        NetworkModel("dynamic ACR candidate", Config(), True),
        NetworkModel("static score network", Config(static=True), True),
        NetworkModel("legacy tempered (V1)", Config(legacy_lambda=0.35), False),
    ]
    elos = [WinElo(elo_k, elo_scale), ScoreElo(score_k)]
    rows = {m.name: [] for m in [*nets, *elos]}
    snaps: dict = {}
    fit_seconds = 0.0
    history: list = []
    for w in range(weeks):
        todays = by_week.get(w, [])
        if history:
            for n in nets:
                t0 = time.time()
                n.refit(history, w)  # evidence strictly before week w; states extended to week w
                if n.name.startswith("dynamic"):
                    fit_seconds += time.time() - t0
        for m in todays:
            y = 1.0 if m.games_a > m.games_b else 0.0
            for model in [*nets, *elos]:
                rows[model.name].append((w, min(max(model.predict(m), 1e-9), 1 - 1e-9), y))
        for e in elos:
            for m in todays:
                e.update(m)
        history.extend(todays)
        if w + 1 in (4, 12, 52) or w + 1 == weeks:
            snap = {}
            for n in nets:
                n.refit(history, w)
                est = n.estimates()
                rated = [p for p, (_, _, sets, _) in est.items() if sets >= 3]
                xs = np.array([est[p][0] for p in rated])
                ts = np.array([truth[w][p] for p in rated])
                entry = {"spearman": _spearman(xs, ts), "rated": len(rated)}
                if n.fit_result.covariance_valid:
                    sig = np.array([est[p][1] for p in rated])
                    err = (xs - xs.mean()) - (ts - ts.mean())
                    entry["coverage95"] = float((np.abs(err) <= 1.96 * sig).mean())
                    entry["sigma_median"] = float(np.median(sig))
                    entry["sigma_max"] = float(sig.max())
                    entry["established"] = sum(1 for p in rated if est[p][3] == "established")
                    entry["min_sets"] = int(min(est[p][2] for p in rated))
                d = n.fit_result.diagnostics
                entry.update(converged=n.fit_result.converged, cov_valid=n.fit_result.covariance_valid, states=d["states"], iterations=d["iterations"], damping=d["max_damping"])
                snap[n.name] = entry
            for e in elos:
                rated = [p for p in e.x if sum(1 for m in history if p in (*m.team_a, *m.team_b)) >= 3]
                snap[e.name] = {"spearman": _spearman(np.array([e.x[p] for p in rated]), np.array([truth[w][p] for p in rated])), "rated": len(rated)}
            snaps[w + 1] = snap
    return {"seed": seed, "generator": generator, "weeks": weeks, "sets": len(matches), "rows": rows, "snapshots": snaps, "dynamic_fit_seconds": fit_seconds}


def score(rows, upto):
    use = [(p, y) for (w, p, y) in rows if w < upto and w >= 1]  # week 0 is an uninformed 0.5 for every model
    p = np.array([a for a, _ in use])
    y = np.array([b for _, b in use])
    ll = float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean())
    brier = float(((p - y) ** 2).mean())
    conf = np.where(p >= 0.5, p, 1 - p)
    hit = np.where(p >= 0.5, y, 1 - y)
    ece, bins = 0.0, []
    for lo, hi in ((0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 1.01)):
        k = (conf >= lo) & (conf < hi)
        if k.sum():
            ece += k.mean() * abs(conf[k].mean() - hit[k].mean())
            bins.append([lo, int(k.sum()), float(conf[k].mean()), float(hit[k].mean())])
    return {"log_loss": ll, "brier": brier, "ece": float(ece), "n": len(use), "bins": bins}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", type=int, default=52)
    ap.add_argument("--train-seeds", default="101,102")
    ap.add_argument("--test-seeds", default="201,202,203,204")
    ap.add_argument("--out", default="runs/benchmark")
    ap.add_argument("--procs", type=int, default=4)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    train = [int(s) for s in a.train_seeds.split(",")]
    test = [int(s) for s in a.test_seeds.split(",")]

    # ---- tune the Elo comparators on training seeds only (grid search on log loss)
    def elo_loss(make, seeds):
        tot, n = 0.0, 0
        for s in seeds:
            ms, _ = simulate(s, a.weeks, "additive")
            e = make()
            weeks: dict = {}
            for m in ms:
                weeks.setdefault(m.week, []).append(m)
            for w in sorted(weeks):  # same protocol as the report: predict the whole week, then learn it
                for m in weeks[w]:
                    if w >= 1:
                        p = min(max(e.predict(m), 1e-9), 1 - 1e-9)
                        y = 1.0 if m.games_a > m.games_b else 0.0
                        tot -= y * log(p) + (1 - y) * log(1 - p)
                        n += 1
                for m in weeks[w]:
                    e.update(m)
        return tot / n

    best_win = min(((elo_loss(lambda k=k, s=s: WinElo(k, s), train), k, s) for k in (0.03, 0.05, 0.08, 0.12, 0.18) for s in (1.0, 1.5, 2.0, 3.0)), key=lambda t: t[0])
    best_score = min(((elo_loss(lambda k=k: ScoreElo(k), train), k) for k in (0.005, 0.01, 0.015, 0.02, 0.03, 0.05)), key=lambda t: t[0])
    tuned = {"winner_elo": {"k": best_win[1], "scale": best_win[2], "train_log_loss": best_win[0]}, "score_elo": {"k": best_score[1], "train_log_loss": best_score[0]}}

    jobs = [(s, a.weeks, g, best_win[1], best_score[1], best_win[2]) for g in ("additive", "chemistry") for s in test]
    t0 = time.time()
    with Pool(a.procs) as pool:
        results = pool.map(run_one, jobs)
    summary = {"weeks": a.weeks, "train_seeds": train, "test_seeds": test, "tuned": tuned, "wall_seconds": time.time() - t0, "generators": {}}
    for g in ("additive", "chemistry"):
        rs = [r for r in results if r["generator"] == g]
        block = {"sets": [r["sets"] for r in rs], "dynamic_fit_seconds_total": [round(r["dynamic_fit_seconds"], 1) for r in rs], "horizons": {}}
        for h in (4, 12, 52):
            if h > a.weeks:
                continue
            models = {}
            for name in rs[0]["rows"]:
                per = [score(r["rows"][name], h) for r in rs]
                snaps = [r["snapshots"][h][name] for r in rs]
                entry = {k: float(np.mean([x[k] for x in per])) for k in ("log_loss", "brier", "ece")}
                entry["log_loss_by_seed"] = [round(x["log_loss"], 4) for x in per]
                entry["spearman"] = float(np.mean([s["spearman"] for s in snaps]))
                for k in ("coverage95", "sigma_median", "sigma_max", "established", "min_sets"):
                    if all(k in s for s in snaps):
                        entry[k] = float(np.mean([s[k] for s in snaps]))
                if "converged" in snaps[0]:
                    entry["all_converged"] = all(s["converged"] for s in snaps)
                    entry["all_cov_valid"] = all(s["cov_valid"] for s in snaps)
                    entry["max_states"] = max(s["states"] for s in snaps)
                    entry["max_damping"] = max(s["damping"] for s in snaps)
                models[name] = entry
            block["horizons"][h] = models
        if a.weeks >= 52:
            block["calibration_bins_dynamic_52w"] = [score(r["rows"]["dynamic ACR candidate"], 52)["bins"] for r in rs]
        summary["generators"][g] = block
    (out / "summary.json").write_text(json.dumps(summary, indent=1))
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
