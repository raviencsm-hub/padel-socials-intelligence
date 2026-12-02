"""Writes fixtures/ame_vectors.json: likelihood values, match-quality terms and full proposals from the
reference matchmaking engine on random mid-session states. The TypeScript port must choose the same
assignments and agree on every number to floating-point tolerance. The time budget is lifted here so the
search is a pure function of its inputs in both languages."""
import json
import random
import sys
from dataclasses import asdict, replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mmc_ref import ame  # noqa: E402
from mmc_ref.fre import MIN, FairnessError, Session  # noqa: E402
from mmc_ref.likelihood import match_loglik, set_win_probability, LEGAL_SCORES  # noqa: E402
import numpy as np  # noqa: E402

P = replace(ame.Params(), solver_budget_ms=10_000_000)


def key(a, b):
    return f"{a}|{b}" if a <= b else f"{b}|{a}"


def scenario(seed):
    rng = random.Random(seed)
    n = rng.randint(8, 22)
    courts = rng.randint(1, 4)
    ids = [f"p{i:02d}" for i in range(n)]
    s = Session(seed=f"am{seed}")
    setup = {"seed": f"am{seed}", "courts": courts, "players": ids}
    for c in range(courts):
        s.add_court(f"c{c + 1}", [(0, 240 * MIN)])
    for i in ids:
        s.add_player(i)
    # skills: none, or estimates with a covariance
    kind = rng.choice(["none", "skills", "skills", "nocov"])
    x, sci, cov = {}, {}, {}
    if kind != "none":
        for i in ids:
            if rng.random() < 0.85:
                x[i] = round(rng.gauss(0, 0.5), 6)
                if rng.random() < 0.5:
                    sci[i] = round(x[i] + rng.uniform(-0.3, 0.3), 6)
                cov[key(i, i)] = round(rng.uniform(0.02, 0.3), 6)
        for _ in range(n):
            a, b = rng.sample(ids, 2)
            cov[key(a, b)] = round(rng.uniform(-0.01, 0.01), 6)
    skills = ame.Skills(x=x, sci=sci, cov={tuple(k.split("|")): v for k, v in cov.items()}, valid_cov=kind != "nocov", version=f"fx-{kind}")
    hp, ho, side = {}, {}, {}
    for _ in range(rng.randint(0, 3 * n)):
        a, b = rng.sample(ids, 2)
        (hp if rng.random() < 0.5 else ho).setdefault(key(a, b), []).append(rng.randint(0, 90))
    for i in ids:
        if rng.random() < 0.2:
            side[i] = {"side": rng.choice(["left", "right"]), "mandatory": rng.random() < 0.3}
    hist = ame.History(partners={tuple(k.split("|")): v for k, v in hp.items()}, opponents={tuple(k.split("|")): v for k, v in ho.items()}, side_pref={k: (v["side"], v["mandatory"]) for k, v in side.items()})
    setup.update(skills={"x": x, "sci": sci, "cov": cov, "validCov": kind != "nocov", "version": f"fx-{kind}"}, history={"partners": hp, "opponents": ho, "sidePref": side})
    steps, t, mid = [], 0, 0
    late = set(rng.sample(ids, rng.randint(0, n // 4)))

    def do(name, *args):
        step = {"op": name, "args": list(args)}
        try:
            getattr(s, name)(*args)
        except (FairnessError, KeyError) as e:
            step["error"] = type(e).__name__
        steps.append(step)

    for i in ids:
        if i not in late:
            do("check_in", i, 0)
    playing = {}
    for _ in range(rng.randint(3, 14)):
        t += rng.randint(1, 9) * MIN
        if late and rng.random() < 0.4:
            do("check_in", late.pop(), t)
        for m, (end, four, teams) in list(playing.items()):
            if end <= t:
                w = list(teams[rng.randint(0, 1)])
                do("finish", m, t, True, w)
                del playing[m]
        if rng.random() < 0.15:
            do("rest", rng.choice(ids), t)
        if rng.random() < 0.15:
            do("return_", rng.choice(ids), t)
        force = None if rng.random() < 0.7 else False
        prop = ame.propose(s, t, skills, hist, P, exhaustive=force)
        d = asdict(prop)
        d.pop("elapsed_ms")
        d["fairness"] = {q: list(v) for q, v in d["fairness"].items()}
        steps.append({"op": "propose", "args": [t, force], "proposal": d, "fallback_teams": [[list(a.team_a), list(a.team_b), a.court] for a in ame.fallback(s, t, skills, P).assignments]})
        if prop.assignments and rng.random() < 0.9:
            mids = [f"m{mid + i}" for i in range(len(prop.assignments))]
            mid += len(mids)
            steps.append({"op": "approve", "args": [t, mids]})
            ame.approve(s, prop, t, mids)
            do("start", mids, t)
            for a, m in zip(prop.assignments, mids):
                playing[m] = (t + rng.randint(8, 25) * MIN, [*a.team_a, *a.team_b], (a.team_a, a.team_b))
    return {"setup": setup, "steps": steps}


def main():
    grid = [-6.0, -2.5, -1.0, -0.3, 0.0, 0.17, 0.9, 2.2, 5.5]
    lik = []
    for d in grid:
        for a, b in LEGAL_SCORES:
            ll, d1, d2 = match_loglik(np.array([d]), np.array([float(a)]), np.array([float(b)]), 0.25, 24)
            lik.append([d, a, b, float(ll[0]), float(d1[0]), float(d2[0])])
    setwin = [[d, v, float(set_win_probability(d, v, 0.25))] for d in grid for v in (0.0, 0.05, 0.4)]
    T = ame.tables(P)
    tab = [[d, float(T.q(d)), T.info(d)] for d in (-9.99, -3.1234, -0.5, 0.0, 0.0012, 1.7, 4.4, 11.0)]
    out = {"likelihood": lik, "set_win": setwin, "tables": tab, "scenarios": [scenario(s) for s in range(1, 41)]}
    path = Path(__file__).resolve().parents[2] / "fixtures" / "ame_vectors.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    props = sum(1 for sc in out["scenarios"] for st in sc["steps"] if st["op"] == "propose")
    approx = sum(1 for sc in out["scenarios"] for st in sc["steps"] if st["op"] == "propose" and not st["proposal"]["exact"])
    print(f"{len(out['scenarios'])} scenarios, {props} proposals ({approx} bounded-search), {path.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
