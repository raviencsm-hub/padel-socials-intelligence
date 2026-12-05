"""Parity vectors for the experimental Performance Index. Run: python make_pi_vectors.py > ../../fixtures/pi_vectors.json"""
import json
import random

from mmc_ref.performance import PI_VERSION, performance_index

WIN = [(6, 0), (6, 1), (6, 2), (6, 3), (6, 4), (7, 5), (7, 6)]


def scenario(seed, n_players, n_matches, missing_rate):
    rng = random.Random(seed)
    players = [f"p{i:02d}" for i in range(n_players)]
    ms = []
    for i in range(n_matches):
        four = rng.sample(players, 4)
        a, b = rng.choice(WIN)
        if rng.random() < 0.5:
            a, b = b, a
        q = None if rng.random() < missing_rate else round(rng.random(), 6)
        ms.append({"id": f"m{i:03d}", "teams": [four[:2], four[2:]], "gamesA": a, "gamesB": b, "qA": q})
    return {"seed": seed, "players": players, "matches": ms, "rows": performance_index(ms, players)}


print(json.dumps({"version": PI_VERSION, "scenarios": [scenario(s, n, k, r) for s, n, k, r in
                                                        [(1, 8, 30, 0.0), (2, 12, 60, 0.2), (3, 6, 10, 0.5), (4, 16, 120, 0.1), (5, 5, 8, 1.0)]]}, indent=1))
