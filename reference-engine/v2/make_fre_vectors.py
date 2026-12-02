"""Writes fixtures/fre_vectors.json: random session scripts and what the reference engine reports after every
step (exact fractions as "n/d"). The TypeScript port replays the same scripts and must match exactly."""
import json
import random
import sys
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mmc_ref import fre  # noqa: E402
from mmc_ref.fre import MIN, FairnessError, Session  # noqa: E402


def enc(x):
    if isinstance(x, Fraction):
        return str(x.numerator) if x.denominator == 1 else f"{x.numerator}/{x.denominator}"
    if isinstance(x, dict):
        return {k: enc(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [enc(v) for v in x]
    return x


def snapshot(s, t, full):
    order = s.priority_order(t)
    out = {"t": t, "startable": s.startable_courts(t), "order": order, "tiers": {q: list(s.fairness_tier(q, t)) for q in order}, "select": enc(s.select_fair(t))}
    if full:  # the full ledger report is large: every sixth step and the last
        out["report"] = enc(s.report(t))
    return out


def scenario(seed):
    rng = random.Random(seed)
    n = rng.randint(6, 20)
    courts = rng.randint(1, 4)
    minutes = rng.choice([120, 180, 240])
    cutoff = rng.choice([38, 38, 30, 45])
    hist = {f"p{i:02d}": {"starts_last_openings": rng.randint(0, 4), "previous_opening_wait_ms": rng.randint(0, 30) * MIN} for i in range(n) if rng.random() < 0.4}
    s = Session(cutoff_min=cutoff, opening_history=hist, seed=f"fx{seed}")
    setup = {"cutoff": cutoff, "seed": f"fx{seed}", "opening_history": hist, "courts": [], "players": []}
    for c in range(courts):
        end = minutes * MIN if rng.random() < 0.7 else rng.randint(60, minutes) * MIN
        wins = [[0, end]] if rng.random() < 0.85 else [[0, end // 2], [end // 2 + 20 * MIN, end + 20 * MIN]]
        s.add_court(f"c{c + 1}", [tuple(w) for w in wins])
        setup["courts"].append([f"c{c + 1}", wins])
    ids = [f"p{i:02d}" for i in range(n)]
    for i in ids:
        s.add_player(i)
        setup["players"].append(i)
    steps, t, mid = [], 0, 0

    def do(name, *args):
        step = {"op": name, "args": list(args)}
        try:
            getattr(s, name)(*args)
        except (FairnessError, KeyError) as e:
            step["error"] = type(e).__name__
        step["after"] = snapshot(s, t, len(steps) % 6 == 0)
        steps.append(step)

    for i in ids:
        if rng.random() < 0.85:
            do("check_in", i, 0)
    for _ in range(rng.randint(25, 60)):
        t += rng.choice([0, 0, 1, 2, 5, 8, 13, 21]) * MIN + rng.choice([0, 0, 0, 30_000])
        roll = rng.random()
        st = {k: [p.id for p in s.players.values() if p.status == k] for k in ("waiting", "reserved", "playing", "resting", "unavailable", "departed", "expected")}
        playing = [m for m in s.matches.values() if m.state == "playing"]
        confirmed = [m for m in s.matches.values() if m.state == "confirmed"]
        if roll < 0.30:
            pick = s.select_fair(t)
            mids = []
            for court, four in zip(pick["courts"], pick["groups"]):
                mid += 1
                four = list(four)
                rng.shuffle(four)
                ranked = rng.random() < 0.9
                do("confirm", f"m{mid}", court, four, t, [[four[0], four[1]], [four[2], four[3]]], ranked)
                if "error" not in steps[-1]:
                    mids.append(f"m{mid}")
            if mids and rng.random() < 0.85:
                do("start", mids, t)
        elif roll < 0.50 and playing:
            m = rng.choice(playing)
            done = rng.random() < 0.85
            winners = list(m.teams[rng.randint(0, 1)]) if m.teams and done else None
            do("finish", m.id, t, done, winners, "" if done else "court closed")
        elif roll < 0.58 and st["waiting"]:
            do("rest", rng.choice(st["waiting"]), t)
        elif roll < 0.64 and (st["resting"] or st["unavailable"]):
            do("return_", rng.choice(st["resting"] + st["unavailable"]), t)
        elif roll < 0.68 and st["waiting"]:
            do("depart", rng.choice(st["waiting"]), t)
        elif roll < 0.74 and (st["expected"] or st["departed"]):
            do("check_in", rng.choice(st["expected"] + st["departed"]), t)
        elif roll < 0.78 and st["waiting"]:
            do("set_planned_departure", rng.choice(st["waiting"]), rng.choice([None, t + rng.randint(5, 90) * MIN]), t)
        elif roll < 0.81 and st["reserved"]:
            do("decline", rng.choice(st["reserved"]), t)
        elif roll < 0.84 and confirmed:
            do("cancel", rng.choice(confirmed).id, t)
        elif roll < 0.87:
            do("expire_grace", t)
        elif roll < 0.89 and len(s.courts) > 1:
            do("block_court", rng.choice(sorted(s.courts)), t, "closed by venue")
        elif roll < 0.91:
            c = rng.choice(sorted(s.courts))
            do("set_windows", c, [[0, t + rng.randint(20, 120) * MIN]], t)
        elif roll < 0.93:
            do("resume", t) if s.paused else do("pause", t, "rain")
        elif roll < 0.95 and st["playing"]:
            do("rest", rng.choice(st["playing"]), t)  # must be refused
        else:
            do("advance", t)
    steps[-1]["after"] = snapshot(s, t, True)
    return {"setup": setup, "steps": steps}


cases = [scenario(seed) for seed in range(40)]
out = Path(__file__).resolve().parents[2] / "fixtures" / "fre_vectors.json"
out.write_text(json.dumps(cases, separators=(",", ":")))
print(out, len(cases), "scenarios", sum(len(c["steps"]) for c in cases), "steps", sum(1 for c in cases for s in c["steps"] if "error" in s), "refused", round(out.stat().st_size / 1e6, 1), "MB")
