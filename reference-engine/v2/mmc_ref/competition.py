"""Competition and ranking reference (docs/05 COMP-002, docs/11 section 11.9, docs/12 section 12.3).

One point per player on the winning team of each finalized valid ranked set. Nothing else earns points.

Points board order:  wins, exact win rate, exact average game differential, opposition strength,
                     then a shared place (1, 2, 2, 4).
Performance board:   win rate first, for players with at least `min_sets` sets across at least
                     `min_sessions` sessions; then differential, opposition, shared place.

Opposition strength is the mean frozen pre-match official latent skill of a player's opponents. If
any player in a tied group has no such value, that tie-break is skipped for the whole group.
Players with no valid set have no rate and no place.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from fractions import Fraction

OPPOSITION_TOLERANCE = 1e-9


@dataclass(frozen=True)
class CompMatch:
    id: str
    session_id: str
    date: str  # session competition date, local, YYYY-MM-DD (not the upload or correction date)
    team_a: tuple[str, str]
    team_b: tuple[str, str]
    games_a: int
    games_b: int
    pre_skill: dict | None = None  # frozen pre-match official latent skill per player, if published


def week_key(d: str) -> str:
    """Monday that starts the week containing d."""
    x = date.fromisoformat(d)
    return (x - timedelta(days=x.weekday())).isoformat()


def month_key(d: str) -> str:
    return d[:7]


def in_period(m: CompMatch, kind: str, key: str | tuple[str, str]) -> bool:
    if kind == "session":
        return m.session_id == key
    if kind == "day":
        return m.date == key
    if kind == "week":
        return week_key(m.date) == key
    if kind == "month":
        return month_key(m.date) == key
    if kind == "season":  # [start, end)
        return key[0] <= m.date < key[1]
    if kind == "all":
        return True
    raise ValueError(kind)


def tally(matches: list[CompMatch], players: list[str] = ()):
    seen = set()
    t = {p: {"player": p, "played": 0, "wins": 0, "gf": 0, "ga": 0, "sessions": set(), "opp": [], "opp_missing": False} for p in players}
    for m in sorted(matches, key=lambda x: x.id):
        if m.id in seen:
            raise ValueError(f"duplicate match {m.id}")
        seen.add(m.id)
        for team, other, gf, ga in ((m.team_a, m.team_b, m.games_a, m.games_b), (m.team_b, m.team_a, m.games_b, m.games_a)):
            for p in team:
                r = t.setdefault(p, {"player": p, "played": 0, "wins": 0, "gf": 0, "ga": 0, "sessions": set(), "opp": [], "opp_missing": False})
                r["played"] += 1
                r["wins"] += 1 if gf > ga else 0
                r["gf"] += gf
                r["ga"] += ga
                r["sessions"].add(m.session_id)
                if m.pre_skill is None or any(o not in m.pre_skill for o in other):
                    r["opp_missing"] = True
                else:
                    r["opp"].append((m.pre_skill[other[0]] + m.pre_skill[other[1]]) / 2)
    return t


def _rows(t, key_fields):
    rows = []
    for r in t.values():
        if r["played"] == 0:
            continue
        rate = Fraction(r["wins"], r["played"])
        diff = Fraction(r["gf"] - r["ga"], r["played"])
        opp = None if r["opp_missing"] or not r["opp"] else sum(r["opp"]) / len(r["opp"])
        base = {"wins": r["wins"], "rate": rate, "diff": diff}
        rows.append({**r, "rate": rate, "diff": diff, "opposition": opp, "key": tuple(base[k] for k in key_fields)})
    return rows


def _rank(rows):
    """Shared competition ranks. The opposition tie-break applies only inside groups where everyone has a value."""
    groups: dict = {}
    for r in rows:
        groups.setdefault(r["key"], []).append(r)
    ordered = []
    for key in sorted(groups, reverse=True):
        g = groups[key]
        use_opp = len(g) > 1 and all(x["opposition"] is not None for x in g)
        for x in g:
            x["sort"] = (key, x["opposition"] if use_opp else 0.0)
            x["tie_break_skipped"] = len(g) > 1 and not use_opp
        ordered.extend(g)

    def better(a, b):
        if a["sort"][0] != b["sort"][0]:
            return a["sort"][0] > b["sort"][0]
        return a["sort"][1] > b["sort"][1] + OPPOSITION_TOLERANCE

    for x in ordered:
        x["rank"] = 1 + sum(1 for y in ordered if better(y, x))
    ordered.sort(key=lambda x: (x["rank"], x["player"]))
    return ordered


def _public(x):
    return {
        "player": x["player"],
        "rank": x["rank"],
        "played": x["played"],
        "wins": x["wins"],
        "losses": x["played"] - x["wins"],
        "points": x["wins"],
        "games_for": x["gf"],
        "games_against": x["ga"],
        "sessions": len(x["sessions"]),
        "win_rate": [x["rate"].numerator, x["rate"].denominator],
        "avg_differential": [x["diff"].numerator, x["diff"].denominator],
        "opposition": x["opposition"],
        "tie_break_skipped": x["tie_break_skipped"],
    }


def points_board(matches: list[CompMatch], players: list[str] = ()):
    """Official competition board: most victories. Returns (ranked rows, players with no valid set)."""
    t = tally(matches, players)
    ranked = _rank(_rows(t, ("wins", "rate", "diff")))
    return [_public(x) for x in ranked], sorted(p for p, r in t.items() if r["played"] == 0)


def performance_board(matches: list[CompMatch], min_sets: int = 12, min_sessions: int = 3):
    """Efficiency board, labelled separately from the champion. Empty means "no qualified champion"."""
    t = tally(matches)
    rows = [r for r in _rows(t, ("rate", "diff")) if r["played"] >= min_sets and len(r["sessions"]) >= min_sessions]
    return [_public(x) for x in _rank(rows)]


def champions(board):
    return [r["player"] for r in board if r["rank"] == 1]
