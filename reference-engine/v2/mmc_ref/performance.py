"""Performance Index (PI): EXPERIMENTAL candidate, not a locked rule (strategic roadmap section 04).

PI_i = (1/n) * sum over the player's completed sets of (y - q), with y = 1 for a win and q the team's
frozen pre-match set-win probability. A team-result residual; it never feeds rating, points or entitlement.
Sets without a frozen prediction are left out and counted; with no eligible set PI is None.
"""
from __future__ import annotations

from math import isfinite, sqrt

PI_VERSION = "pi-candidate-0.1"


class PiInputError(ValueError):
    pass


def performance_index(matches, players=()):
    """matches: dicts with id, teams ([a1, a2], [b1, b2]), gamesA, gamesB, optional qA. Returns rows sorted by player."""
    rows = {}

    def row(p):
        return rows.setdefault(p, {"player": p, "available": False, "n": 0, "missing": 0, "wins": 0, "expectedWins": 0.0,
                                   "actualMinusExpected": 0.0, "pi": None, "se": None, "perMatch": [], "_var": 0.0})

    for p in players:
        row(p)
    seen = set()
    for m in matches:
        if m["id"] in seen:
            raise PiInputError(f"duplicate match id {m['id']}")
        seen.add(m["id"])
        if m["gamesA"] == m["gamesB"]:
            raise PiInputError(f"match {m['id']} has no winner")
        q = m.get("qA")
        if q is not None and not (isfinite(q) and 0.0 <= q <= 1.0):
            raise PiInputError(f"match {m['id']} has an invalid prediction {q}")
        a_won = m["gamesA"] > m["gamesB"]
        for side, team in enumerate(m["teams"]):
            for p in team:
                r = row(p)
                if q is None:
                    r["missing"] += 1
                    continue
                qt = q if side == 0 else 1.0 - q
                y = 1 if (side == 0) == a_won else 0
                r["n"] += 1
                r["wins"] += y
                r["expectedWins"] += qt
                r["perMatch"].append({"id": m["id"], "y": y, "q": qt, "residual": y - qt})
                r["_var"] += qt * (1.0 - qt)
    out = []
    for p in sorted(rows):
        r = rows[p]
        r["actualMinusExpected"] = r["wins"] - r["expectedWins"]
        if r["n"] > 0:
            r["available"] = True
            r["pi"] = r["actualMinusExpected"] / r["n"]
            r["se"] = sqrt(r["_var"]) / r["n"]
        del r["_var"]
        out.append(r)
    return out
