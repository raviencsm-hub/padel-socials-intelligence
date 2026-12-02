"""COMP-T02 (docs/18): total wins, tie order, zero matches, calendar periods, W8."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mmc_ref.competition import CompMatch, champions, in_period, month_key, performance_board, points_board, week_key  # noqa: E402


def M(i, a, b, ga, gb, session="s1", date="2026-12-07", pre=None):
    return CompMatch(str(i), session, date, tuple(a), tuple(b), ga, gb, pre)


class Points(unittest.TestCase):
    def test_one_point_per_winning_player_and_no_bonus_for_margin(self):
        board, none = points_board([M(1, "ab", "cd", 6, 0), M(2, "ac", "bd", 7, 6)], players=list("abcde"))
        by = {r["player"]: r for r in board}
        self.assertEqual(by["a"]["points"], 2)
        self.assertEqual(by["b"]["points"], 1)
        self.assertEqual(by["d"]["points"], 0)
        self.assertEqual(sum(r["points"] for r in board), 4)  # two winners per set
        self.assertEqual(none, ["e"])  # no valid set: no rate, no place

    def test_W8_champion_is_most_victories_not_best_rate(self):
        ms, i = [], 0
        for k in range(7):  # a wins 5 of 7
            ms.append(M(i, ("a", f"x{k}"), (f"y{k}", f"z{k}"), *((6, 3) if k < 5 else (3, 6)))); i += 1
        for k in range(5):  # b wins 4 of 5
            ms.append(M(i, ("b", f"u{k}"), (f"v{k}", f"w{k}"), *((6, 3) if k < 4 else (3, 6)))); i += 1
        board, _ = points_board(ms)
        by = {r["player"]: r for r in board}
        self.assertEqual(champions(board), ["a"])
        self.assertEqual(by["a"]["win_rate"], [5, 7])
        self.assertEqual(by["b"]["win_rate"], [4, 5])
        self.assertLess(by["a"]["rank"], by["b"]["rank"])
        perf = performance_board(ms, min_sets=5, min_sessions=1)
        self.assertEqual(perf[0]["player"], "b")  # the separate efficiency board can differ

    def test_tie_order_wins_then_rate_then_differential(self):
        ms = [M(1, "ab", "cd", 6, 0), M(2, "ef", "gh", 6, 4), M(3, "ei", "jk", 4, 6)]
        board, _ = points_board(ms)
        by = {r["player"]: r["rank"] for r in board}
        self.assertEqual(by["a"], 1)  # 1 win, rate 1, diff +6
        self.assertEqual(by["f"], 3)  # 1 win, rate 1, diff +2  (a and b share 1)
        self.assertEqual(by["j"], 3)  # 1 win, rate 1, diff +2  shares with f
        self.assertEqual(by["e"], 6)  # 1 win from 2: lower rate (after a, b, f, j, k)

    def test_shared_places_skip_numbers(self):
        board, _ = points_board([M(1, "ab", "cd", 6, 3)])
        self.assertEqual([r["rank"] for r in board], [1, 1, 3, 3])
        self.assertEqual(champions(board), ["a", "b"])

    def test_exact_rational_rates(self):
        ms = [M(i, ("a", f"p{i}"), (f"q{i}", f"r{i}"), *((6, 3) if i < 1 else (3, 6))) for i in range(3)]
        ms += [M(10 + i, ("b", f"s{i}"), (f"t{i}", f"v{i}"), *((6, 3) if i < 2 else (3, 6))) for i in range(6)]
        by = {r["player"]: r for r in points_board(ms)[0]}
        self.assertEqual(by["a"]["win_rate"], [1, 3])
        self.assertEqual(by["b"]["win_rate"], [1, 3])  # 2/6 is exactly 1/3, not a rounded float

    def test_opposition_breaks_a_tie_only_when_everyone_in_the_group_has_it(self):
        pre = {"a": 0.0, "b": 0.0, "c": 0.4, "d": 0.4, "e": 0.0, "f": 0.0, "g": -0.2, "h": -0.2}
        with_all = [M(1, "ab", "cd", 6, 3, pre=pre), M(2, "ef", "gh", 6, 3, pre=pre)]
        by = {r["player"]: r for r in points_board(with_all)[0]}
        self.assertEqual(by["a"]["rank"], 1)  # beat stronger opponents
        self.assertEqual(by["e"]["rank"], 3)
        missing = [M(1, "ab", "cd", 6, 3, pre=pre), M(2, "ef", "gh", 6, 3, pre=None)]
        by = {r["player"]: r for r in points_board(missing)[0]}
        self.assertEqual([by[p]["rank"] for p in "abef"], [1, 1, 1, 1])
        self.assertTrue(by["a"]["tie_break_skipped"])

    def test_duplicate_match_rejected(self):
        with self.assertRaises(ValueError):
            points_board([M(1, "ab", "cd", 6, 3), M(1, "ab", "cd", 6, 3)])

    def test_W8_correction_moves_one_point_each_way(self):
        before = {r["player"]: r["points"] for r in points_board([M(1, "ab", "cd", 6, 4)])[0]}
        after = {r["player"]: r["points"] for r in points_board([M(1, "ab", "cd", 4, 6)])[0]}
        self.assertEqual((before["a"], before["c"]), (1, 0))
        self.assertEqual((after["a"], after["c"]), (0, 1))


class Periods(unittest.TestCase):
    def test_week_starts_monday_and_month_is_calendar(self):
        self.assertEqual(week_key("2026-12-07"), "2026-12-07")  # a Monday
        self.assertEqual(week_key("2026-12-13"), "2026-12-07")  # the Sunday after
        self.assertEqual(week_key("2026-12-14"), "2026-12-14")
        self.assertEqual(month_key("2026-12-07"), "2026-12")

    def test_session_points_reset_each_session(self):
        ms = [M(1, "ab", "cd", 6, 3, session="s1", date="2026-12-07"), M(2, "cd", "ab", 6, 3, session="s2", date="2026-12-14")]
        s2 = points_board([m for m in ms if in_period(m, "session", "s2")])[0]
        self.assertEqual(champions(s2), ["c", "d"])
        self.assertEqual({r["player"]: r["points"] for r in s2}["a"], 0)
        month = points_board([m for m in ms if in_period(m, "month", "2026-12")])[0]
        self.assertEqual([r["rank"] for r in month], [1, 1, 1, 1])
        season = [m for m in ms if in_period(m, "season", ("2026-12-01", "2026-12-14"))]
        self.assertEqual(len(season), 1)  # end date is exclusive


class Performance(unittest.TestCase):
    def test_no_qualified_champion_when_nobody_meets_the_minimum(self):
        self.assertEqual(performance_board([M(1, "ab", "cd", 6, 3)]), [])

    def test_qualification_needs_sets_and_sessions(self):
        ms = [M(i, "ab", "cd", 6, 3, session=f"s{i % 2}") for i in range(12)]
        self.assertEqual(performance_board(ms), [])  # 12 sets but only 2 sessions
        ms = [M(i, "ab", "cd", 6, 3, session=f"s{i % 3}") for i in range(12)]
        self.assertEqual([r["player"] for r in performance_board(ms) if r["rank"] == 1], ["a", "b"])


if __name__ == "__main__":
    unittest.main()
