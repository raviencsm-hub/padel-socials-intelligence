"""Writes fixtures/competition_vectors.json: random seasons and the reference boards, for parity tests of ports."""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mmc_ref.competition import CompMatch, in_period, performance_board, points_board  # noqa: E402
from mmc_ref.likelihood import LEGAL_SCORES  # noqa: E402

cases = []
for seed in range(6):
    rng = random.Random(seed)
    players = [f"p{i:02d}" for i in range(rng.randint(8, 18))]
    dates = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"]
    ms = []
    for si, d in enumerate(dates):
        here = rng.sample(players, rng.randint(8, len(players)))
        for k in range(rng.randint(6, 20)):
            four = rng.sample(here, 4)
            a, b = rng.choice(LEGAL_SCORES)
            mode = seed % 3  # 0: no pre-match skill, 1: all have it, 2: some matches lack it
            pre = None if mode == 0 or (mode == 2 and rng.random() < 0.3) else {p: round(rng.gauss(0, 0.4), 6) for p in four}
            ms.append(CompMatch(f"m{si}-{k:02d}", f"s{si}", d, (four[0], four[1]), (four[2], four[3]), a, b, pre))
    boards = {}
    for kind, key in (("all", ""), ("session", "s0"), ("session", "s3"), ("week", "2026-12-14"), ("month", "2026-12"), ("season", ["2026-12-01", "2026-12-28"])):
        sel = [m for m in ms if in_period(m, kind, tuple(key) if isinstance(key, list) else key)]
        pts, unranked = points_board(sel, players)
        boards[f"{kind}:{json.dumps(key)}"] = {"kind": kind, "key": key, "points": pts, "unranked": unranked, "performance": performance_board(sel), "performance_loose": performance_board(sel, 4, 2)}
    cases.append({"seed": seed, "players": players, "matches": [{"id": m.id, "sessionId": m.session_id, "date": m.date, "teams": [list(m.team_a), list(m.team_b)], "gamesA": m.games_a, "gamesB": m.games_b, "preSkill": m.pre_skill} for m in ms], "boards": boards})
out = Path(__file__).resolve().parents[2] / "fixtures" / "competition_vectors.json"
out.write_text(json.dumps(cases, indent=0))
print(out, len(cases), "cases", sum(len(c["matches"]) for c in cases), "matches")
