import unittest

from mmc_ref.performance import PiInputError, performance_index


def m(i, a, b, ga, gb, q):
    return {"id": f"m{i}", "teams": [a, b], "gamesA": ga, "gamesB": gb, "qA": q}


class PerformanceIndex(unittest.TestCase):
    def test_roadmap_examples(self):
        # Six wins when eight were expected over ten sets: PI -0.20. Five wins when three were expected: +0.20.
        ms = [m(i, ["x", "p"], ["y", "z"], 6 if i < 6 else 3, 3 if i < 6 else 6, 0.8) for i in range(10)]
        x = [r for r in performance_index(ms) if r["player"] == "x"][0]
        self.assertEqual(x["wins"], 6)
        self.assertAlmostEqual(x["expectedWins"], 8.0)
        self.assertAlmostEqual(x["pi"], -0.20)
        ms = [m(i, ["x", "p"], ["y", "z"], 6 if i < 5 else 3, 3 if i < 5 else 6, 0.3) for i in range(10)]
        x = [r for r in performance_index(ms) if r["player"] == "x"][0]
        self.assertAlmostEqual(x["pi"], 0.20)
        self.assertAlmostEqual(x["actualMinusExpected"], 2.0)

    def test_unavailable_never_invented(self):
        rows = performance_index([m(1, ["a", "b"], ["c", "d"], 6, 2, None)], ["e"])
        for r in rows:
            self.assertFalse(r["available"])
            self.assertIsNone(r["pi"])
        self.assertEqual([r["missing"] for r in rows], [1, 1, 1, 1, 0])

    def test_opponents_mirror_and_sum_to_zero(self):
        rows = performance_index([m(1, ["a", "b"], ["c", "d"], 6, 2, 0.7), m(2, ["a", "c"], ["b", "d"], 4, 6, 0.4)])
        self.assertAlmostEqual(sum(r["actualMinusExpected"] for r in rows), 0.0)

    def test_rejects_bad_input(self):
        with self.assertRaises(PiInputError):
            performance_index([m(1, ["a", "b"], ["c", "d"], 6, 2, 1.2)])
        with self.assertRaises(PiInputError):
            performance_index([m(1, ["a", "b"], ["c", "d"], 6, 2, 0.5), m(1, ["a", "b"], ["c", "d"], 6, 2, 0.5)])


if __name__ == "__main__":
    unittest.main()
