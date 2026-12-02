"""Writes fixtures/acr_vectors.json: random evidence histories and what the reference rating engine fits.
The TypeScript port must reproduce every estimate, uncertainty, status, component and prediction."""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mmc_ref import acr  # noqa: E402
from mmc_ref.acr import Config, Match, fit  # noqa: E402
from mmc_ref.likelihood import LEGAL_SCORES  # noqa: E402

CFG = Config()


def scenario(seed):
    rng = random.Random(seed)
    kind = ["mixed", "mixed", "mixed", "islands", "fixed_partners", "tiny", "one_sided"][seed % 7]
    n = rng.randint(5, 18) if kind != "tiny" else 4
    weeks = rng.randint(1, 9)
    ids = [f"p{i:02d}" for i in range(n)]
    skill = {p: rng.gauss(0, 0.5) for p in ids}
    count = rng.randint(1, 4) if kind == "tiny" else rng.randint(8, 110)
    matches = []
    for i in range(count):
        if kind == "islands":
            half = ids[: n // 2] if rng.random() < 0.5 else ids[n // 2 :]
            four = rng.sample(half, 4) if len(half) >= 4 else rng.sample(ids, 4)
        else:
            four = rng.sample(ids, 4)
        if kind == "fixed_partners" and "p00" in four and "p01" in four:
            four = ["p00", "p01", *[q for q in four if q not in ("p00", "p01")]]
        elif kind == "fixed_partners" and ("p00" in four or "p01" in four):
            continue  # p00 and p01 only ever play together
        d = skill[four[0]] + skill[four[1]] - skill[four[2]] - skill[four[3]]
        if kind == "one_sided":
            d += 2.5 if four[0] == "p00" or four[1] == "p00" else (-2.5 if "p00" in four else 0)
        w = sorted(LEGAL_SCORES, key=lambda s: -(s[0] - s[1]) * d + rng.gauss(0, 3))[0]
        matches.append(Match(f"m{i:03d}", rng.randint(0, weeks), (four[0], four[1]), (four[2], four[3]), w[0], w[1], rng.choice([1, 1, 2])))
    entry = {p: rng.randint(0, weeks) for p in ids if rng.random() < 0.3}
    entry["newcomer"] = weeks  # enrolled, never played
    as_of = weeks if rng.random() < 0.7 else rng.randint(0, weeks)
    r = fit(matches, as_of, CFG, entry)
    probes = []
    pool = sorted(r.players) + ["stranger"]
    for _ in range(6):
        if len(pool) < 4:
            break
        f = rng.sample(pool, 4)
        mean, var = r.contrast((f[0], f[1]), (f[2], f[3]))
        probes.append({"teams": [[f[0], f[1]], [f[2], f[3]]], "mean": mean, "var": var, "p_win": r.predict_set_win((f[0], f[1]), (f[2], f[3]), CFG)})
    states = [[p, w, r.state(p, w)] for p in sorted(r.players)[:4] for w in range(-1, weeks + 2)]
    return {
        "kind": kind,
        "matches": [{"id": m.id, "week": m.week, "teamA": list(m.team_a), "teamB": list(m.team_b), "gamesA": m.games_a, "gamesB": m.games_b, "revision": m.revision} for m in matches],
        "entry": entry,
        "as_of": as_of,
        "expect": {
            "converged": r.converged,
            "covariance_valid": r.covariance_valid,
            "diagnostics": r.diagnostics,
            "components": r.components,
            "comparable": r.comparable_globally,
            "players": {p: {"x": e.x, "sigma": e.sigma, "interval": e.interval, "sets": e.sets, "partners": e.partners, "opponents": e.opponents, "component": e.component, "weak": e.weak_contrast, "status": e.status, "reasons": e.status_reasons, "history": e.history} for p, e in r.players.items()},
            "probes": probes,
            "states": states,
        },
    }


def main():
    out = [scenario(s) for s in range(1, 43)]
    path = Path(__file__).resolve().parents[2] / "fixtures" / "acr_vectors.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    weak = sum(any(p["weak"] for p in sc["expect"]["players"].values()) for sc in out)
    multi = sum(not sc["expect"]["comparable"] for sc in out)
    statuses = {}
    for sc in out:
        for p in sc["expect"]["players"].values():
            statuses[p["status"]] = statuses.get(p["status"], 0) + 1
    print(f"{len(out)} scenarios, {sum(len(sc['matches']) for sc in out)} matches, {weak} with weak contrasts, {multi} with several components, statuses {statuses}, {path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
