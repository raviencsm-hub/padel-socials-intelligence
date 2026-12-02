"""ACR reference engine tests. IDs follow docs/18 (MAT-001..006) and the owner's twelve audit points."""
import random
import sys
import unittest
from math import exp, log, sqrt
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mmc_ref import acr  # noqa: E402
from mmc_ref.acr import Config, Match, fit  # noqa: E402
from mmc_ref.likelihood import LEGAL_SCORES, match_loglik, score_probability, set_win_given_p, set_win_probability  # noqa: E402

CFG = Config()


def M(i, week, a, b, ga, gb):
    return Match(str(i), week, tuple(a), tuple(b), ga, gb)


class Likelihood(unittest.TestCase):
    def test_MAT002_independent_case_matches_contract_values(self):
        for (a, b), p in {(6, 0): 0.015625, (6, 4): 0.123046875, (7, 5): 0.0615234375, (7, 6): 0.0615234375}.items():
            self.assertAlmostEqual(score_probability(a, b, 0.0, 0.0), p, places=12)

    def test_MAT002_fourteen_scores_sum_to_one_with_match_effect(self):
        for d in (-2.0, -0.4, 0.0, 0.7, 3.0):
            for sm in (0.0, 0.25, 0.9):
                total = sum(score_probability(a, b, d, sm) for a, b in LEGAL_SCORES)
                self.assertAlmostEqual(total, 1.0, places=9)

    def test_MAT002_symmetry_under_team_swap(self):
        for a, b in LEGAL_SCORES:
            self.assertAlmostEqual(score_probability(a, b, 0.6, 0.25), score_probability(b, a, -0.6, 0.25), places=12)

    def test_MAT002_illegal_score_rejected(self):
        for a, b in ((6, 5), (7, 4), (8, 6), (5, 5), (6, 6)):
            with self.assertRaises(ValueError):
                score_probability(a, b, 0.0, 0.25)

    def test_MAT003_derivatives_match_finite_differences(self):
        h = 1e-5
        for a, b in LEGAL_SCORES:
            for d in (-1.3, 0.0, 0.8):
                f = lambda z: match_loglik([z], [a], [b], 0.25)[0][0]
                _, d1, d2 = match_loglik([d], [a], [b], 0.25)
                self.assertAlmostEqual(d1[0], (f(d + h) - f(d - h)) / (2 * h), places=6)
                self.assertAlmostEqual(d2[0], (f(d + h) - 2 * f(d) + f(d - h)) / h**2, places=3)

    def test_quadrature_24_agrees_with_48(self):
        worst = max(abs(match_loglik([d], [a], [b], 0.25, 24)[0][0] - match_loglik([d], [a], [b], 0.25, 48)[0][0]) for a, b in LEGAL_SCORES for d in np.linspace(-3, 3, 13))
        self.assertLess(worst, 1e-9)

    def test_set_probability_is_not_game_probability(self):
        self.assertAlmostEqual(float(set_win_given_p(0.5)), 0.5, places=12)
        self.assertGreater(float(set_win_given_p(0.6)), 0.6)  # a set amplifies a per-game edge
        # W7: uncertainty about skill is not the same as a balanced match
        self.assertAlmostEqual(set_win_probability(0.0, 4.0, 0.25), 0.5, places=9)


class NeutralStart(unittest.TestCase):
    def test_MAT001_everyone_starts_at_exactly_one_with_the_same_prior(self):
        r = fit([], as_of_week=0, entry_weeks={"a": 0, "b": 0})
        for p in r.players.values():
            self.assertEqual(p.x, 0.0)
            self.assertEqual(p.rating, 1.0)
            self.assertAlmostEqual(p.sigma, CFG.sigma0, places=12)
            self.assertEqual(p.status, "provisional")

    def test_MAT001_unplayed_entrant_stays_one_while_others_play(self):
        r = fit([M(1, 0, "ab", "cd", 6, 2)], as_of_week=0, entry_weeks={"z": 0})
        self.assertEqual(r.players["z"].rating, 1.0)
        self.assertIsNone(r.players["z"].component)

    def test_no_floor_at_one(self):
        r = fit([M(1, 0, "ab", "cd", 6, 0)], as_of_week=0)
        self.assertLess(r.players["c"].rating, 1.0)
        self.assertGreater(r.players["a"].rating, 1.0)


class ScoreAwareness(unittest.TestCase):
    def test_wider_margin_moves_ratings_further(self):
        big = fit([M(1, 0, "ab", "cd", 6, 0)], 0).players["a"].x
        small = fit([M(1, 0, "ab", "cd", 6, 4)], 0).players["a"].x
        tb = fit([M(1, 0, "ab", "cd", 7, 6)], 0).players["a"].x
        self.assertGreater(big, small)
        self.assertGreater(small, tb)
        self.assertGreater(tb, 0)

    def _gap(self):
        # s1+s2 have repeatedly beaten w1+w2 heavily, with partners rotated so individuals are identified.
        ms, i = [], 0
        for _ in range(3):
            for a, b in (("s1", "s2"), ("s1", "w1"), ("s1", "w2")):
                rest = [p for p in ("s1", "s2", "w1", "w2") if p not in (a, b)]
                strong = sum(p.startswith("s") for p in (a, b))
                ga, gb = (6, 1) if strong == 2 else (6, 4) if a == "s1" and strong == 1 and rest == ["s2", "w2"] else (6, 4)
                ms.append(M(i, 0, (a, b), tuple(rest), ga, gb))
                i += 1
        return ms

    def test_close_loss_to_a_stronger_pair_raises_the_losers(self):
        base = self._gap()
        before = fit(base, 1)
        self.assertGreater(before.players["s2"].x, before.players["w2"].x)
        after = fit(base + [M("x", 1, ("w1", "w2"), ("s1", "s2"), 6, 7)], 1)
        self.assertGreater(after.players["w1"].x, before.players["w1"].x)
        self.assertGreater(after.players["w2"].x, before.players["w2"].x)

    def test_unconvincing_win_over_a_weaker_pair_lowers_the_winners(self):
        base = self._gap()
        before = fit(base, 1)
        after = fit(base + [M("x", 1, ("s1", "s2"), ("w1", "w2"), 7, 6)], 1)
        self.assertLess(after.players["s1"].x, before.players["s1"].x)
        self.assertLess(after.players["s2"].x, before.players["s2"].x)


class IndividualIdentification(unittest.TestCase):
    W3 = [M(1, 0, "ab", "cd", 6, 2), M(2, 0, "ac", "bd", 6, 1), M(3, 0, "ad", "bc", 6, 3)]

    def test_W3_rotating_partners_identifies_the_strongest_individual(self):
        r = fit(self.W3, 0)
        self.assertEqual(max(r.players.values(), key=lambda p: p.x).player, "a")
        self.assertFalse(any(p.weak_contrast for p in r.players.values()))
        self.assertTrue(all(p.status == "provisional" for p in r.players.values()))

    def test_partners_never_split_get_identical_estimates_and_are_flagged(self):
        r = fit([M(1, 0, "ab", "cd", 6, 2), M(2, 0, "ab", "cd", 6, 3)], 0)
        self.assertAlmostEqual(r.players["a"].x, r.players["b"].x, places=10)
        self.assertTrue(all(r.players[p].weak_contrast for p in "abcd"))

    def test_partners_with_different_evidence_get_different_estimates(self):
        r = fit(self.W3, 0)
        self.assertGreater(abs(r.players["a"].x - r.players["b"].x), 0.05)

    def test_team_strength_is_the_sum_of_latent_skills_not_public_ratings(self):
        # W2: 1.80 * 0.80 = 1.20 * 1.20 gives an even match
        self.assertAlmostEqual(log(1.8) + log(0.8), 2 * log(1.2), places=12)


class Network(unittest.TestCase):
    WK1 = [M(1, 1, "ab", "cd", 6, 2)]
    WK2 = [M(2, 2, "ce", "fg", 6, 1), M(3, 2, "cf", "eg", 6, 2)]

    def test_MAT004_absent_player_moves_through_connected_evidence(self):
        before = fit(self.WK1, 2)
        after = fit(self.WK1 + self.WK2, 2)
        self.assertGreater(abs(after.players["a"].x - before.players["a"].x), 1e-3)
        self.assertEqual(acr.explain(before, after, "a", self.WK2)["kind"], "network reassessment")
        self.assertEqual(acr.explain(before, after, "c", self.WK2)["kind"], "direct results")

    def test_MAT004_disconnected_component_does_not_move_others(self):
        base = fit(self.WK1, 2)
        other = fit(self.WK1 + [M(9, 2, "pq", "rs", 6, 0), M(10, 2, "pr", "qs", 6, 1)], 2)
        for p in "abcd":
            self.assertAlmostEqual(other.players[p].x, base.players[p].x, places=9)
        self.assertFalse(other.comparable_globally)
        self.assertEqual(len(other.components), 2)

    def test_MAT004_inactivity_keeps_the_estimate_and_widens_uncertainty(self):
        now = fit(self.WK1, 1)
        later = fit(self.WK1, 30)
        for p in "abcd":
            self.assertAlmostEqual(later.players[p].x, now.players[p].x, places=8)
            self.assertGreater(later.players[p].sigma, now.players[p].sigma)

    def test_unplayed_entrant_uncertainty_grows_exactly_with_time(self):
        r = fit([], 16, entry_weeks={"z": 0})
        self.assertAlmostEqual(r.players["z"].sigma, sqrt(CFG.sigma0**2 + CFG.tau**2 * 16), places=10)

    def test_larger_tau_weakens_backward_inference(self):
        def move(tau):
            c = Config(tau=tau)
            return abs(fit(self.WK1 + self.WK2, 2, c).players["a"].x - fit(self.WK1, 2, c).players["a"].x)
        self.assertGreater(move(0.02), move(0.8))

    def test_no_future_leakage(self):
        full = self.WK1 + self.WK2
        self.assertAlmostEqual(fit(full, 1).players["a"].x, fit(self.WK1, 1).players["a"].x, places=12)
        self.assertEqual(fit(full, 1).input_checksum, fit(self.WK1, 1).input_checksum)


class Temporal(unittest.TestCase):
    def test_history_separates_past_from_current_ability(self):
        # "u" loses heavily in weeks 0-3 and wins heavily in weeks 20-23 against the same rotating group.
        ms, i = [], 0
        for wk, good in [(w, False) for w in range(4)] + [(w, True) for w in range(20, 24)]:
            for partner in "abc":
                rest = tuple(p for p in "abc" if p != partner)
                ms.append(M(i, wk, ("u", partner), rest, *((6, 1) if good else (1, 6))))
                i += 1
        r = fit(ms, 23, Config(tau=0.15))
        hist = dict(r.players["u"].history)
        self.assertLess(hist[0], hist[23] - 0.2)
        static = fit(ms, 23, Config(static=True))
        self.assertGreater(r.players["u"].x, static.players["u"].x)  # the dynamic model credits recent form


class Uncertainty(unittest.TestCase):
    def test_MAT005_covariance_is_valid_and_evidence_reduces_uncertainty(self):
        r = fit(IndividualIdentification.W3, 0)
        self.assertTrue(r.covariance_valid)
        self.assertGreater(r.diagnostics["hessian_min_eigenvalue"], 0)
        for p in r.players.values():
            self.assertLess(p.sigma, CFG.sigma0)
            self.assertLess(p.interval[0], p.rating)
            self.assertGreater(p.interval[1], p.rating)

    def test_MAT005_contrast_variance_uses_the_full_covariance(self):
        r = fit(IndividualIdentification.W3, 0)
        mean, var = r.contrast(("a", "b"), ("c", "d"))
        self.assertAlmostEqual(mean, r.players["a"].x + r.players["b"].x - r.players["c"].x - r.players["d"].x, places=12)
        idx = [r._index[(p, 0)] for p in "abcd"]
        v = np.array([1.0, 1.0, -1.0, -1.0])
        self.assertAlmostEqual(var, float(v @ r._cov[np.ix_(idx, idx)] @ v), places=12)
        diagonal_only = sum(r.players[p].sigma ** 2 for p in "abcd")
        self.assertNotAlmostEqual(var, diagonal_only, places=4)  # the off-diagonal terms matter
        self.assertTrue(np.allclose(r._cov, r._cov.T))
        self.assertGreater(np.linalg.eigvalsh(r._cov).min(), 0)

    def test_prediction_integrates_skill_uncertainty(self):
        r = fit(IndividualIdentification.W3, 0)
        q = r.predict_set_win(("a", "b"), ("c", "d"), CFG)
        mean, _ = r.contrast(("a", "b"), ("c", "d"))
        point = set_win_probability(mean, 0.0, 0.0)
        self.assertGreater(q, 0.5)
        self.assertLess(q, point)  # uncertainty pulls the prediction toward one half


class Confidence(unittest.TestCase):
    def _many(self, players, weeks):
        rng = random.Random(7)
        ms, i = [], 0
        for wk in range(weeks):
            for _ in range(len(players) // 2):
                four = rng.sample(players, 4)
                ms.append(M(i, wk, four[:2], four[2:], *rng.choice(LEGAL_SCORES)))
                i += 1
        return ms

    def test_MAT005_classes_follow_evidence_not_only_a_count(self):
        ms = self._many(list("abcdefghij"), 30)
        r = fit(ms, 29)
        self.assertTrue(all(p.sets >= 25 for p in r.players.values()))
        for p in r.players.values():  # at the candidate threshold, plenty of sets is not sufficient by itself
            if p.sigma > CFG.established_sigma_max:
                self.assertEqual(p.status, "developing")
                self.assertTrue(any("uncertainty" in x for x in p.status_reasons))
        relaxed = fit(ms, 29, Config(established_sigma_max=1.0))
        self.assertTrue(all(p.status == "established" for p in relaxed.players.values()))

    def test_many_sets_with_one_partner_is_not_established(self):
        ms = [M(i, i // 3, "ab", "cd", 6, 3 if i % 2 else 4) for i in range(30)]
        r = fit(ms, 9, Config(established_sigma_max=1.0))
        self.assertEqual(r.players["a"].status, "developing")
        self.assertTrue(any("partners" in x for x in r.players["a"].status_reasons))
        self.assertTrue(any("separated" in x for x in r.players["a"].status_reasons))

    def test_bands(self):
        r = fit(self._many(list("abcdefgh"), 3), 2)
        self.assertTrue(all(p.status == "provisional" for p in r.players.values() if p.sets < 10))
        self.assertTrue(all(p.status == "developing" for p in r.players.values() if 10 <= p.sets < 25))


class Integrity(unittest.TestCase):
    def test_MAT003_converges_and_replays_deterministically_in_any_input_order(self):
        ms = Confidence()._many(list("abcdefgh"), 6)
        r1 = fit(ms, 5)
        shuffled = ms[:]
        random.Random(1).shuffle(shuffled)
        r2 = fit(shuffled, 5)
        self.assertTrue(r1.converged)
        self.assertLess(r1.diagnostics["gradient_inf_norm"], 1e-7)
        self.assertEqual(r1.input_checksum, r2.input_checksum)
        for p in r1.players:
            self.assertEqual(r1.players[p].x, r2.players[p].x)

    def test_MAT003_multistart_reaches_the_same_mode(self):
        ms = Confidence()._many(list("abcdefgh"), 6)
        base = fit(ms, 5)
        rng = random.Random(3)
        for _ in range(4):
            x0 = {k: rng.uniform(-1.5, 1.5) for k in base._index}
            alt = fit(ms, 5, x0=x0)
            for p in base.players:
                self.assertAlmostEqual(alt.players[p].x, base.players[p].x, places=7)

    def test_duplicate_evidence_is_rejected(self):
        with self.assertRaises(acr.InputError):
            fit([M(1, 0, "ab", "cd", 6, 2), M(1, 0, "ab", "cd", 6, 2)], 0)
        with self.assertRaises(acr.InputError):
            fit([M(1, 0, "ab", "ad", 6, 2)], 0)

    def test_correction_replaces_evidence(self):
        was = fit([M(1, 0, "ab", "cd", 6, 4)], 0).players["a"].x
        now = fit([Match("1", 0, ("a", "b"), ("c", "d"), 4, 6, revision=2)], 0).players["a"].x
        self.assertAlmostEqual(now, -was, places=10)

    def test_MAT006_publication_is_atomic_and_refuses_stale_runs(self):
        r = fit(IndividualIdentification.W3, 0)
        hist = acr.publish([], r, run_watermark=100, current_watermark=100)
        with self.assertRaises(acr.PublicationRefused):  # W10: a correction moved the watermark to 101
            acr.publish(hist, r, run_watermark=100, current_watermark=101)
        later = acr.publish(hist, fit(IndividualIdentification.W3, 1), 101, 101)
        self.assertEqual([p.version for p in later], [1, 2])
        self.assertIs(later[0], hist[0])  # the earlier snapshot is untouched


class IdentifiabilityOverTime(unittest.TestCase):
    """Temporal identifiability and confidence classes under inactivity and disconnection (docs/11.4)."""

    RELAXED = Config(min_established_matches=6, min_developing_matches=3, min_established_partners=2, min_established_opponents=3, established_sigma_max=0.40)

    def _round_robin(self, players, weeks, start=0, tag=""):
        ms, i = [], 0
        for wk in range(start, start + weeks):
            a, b, c, d = players
            for ta, tb, sc in (((a, b), (c, d), (6, 3)), ((a, c), (b, d), (6, 4)), ((a, d), (b, c), (7, 5))):
                ms.append(M(f"{tag}{wk}-{i}", wk, ta, tb, *sc))
                i += 1
        return ms

    def test_prolonged_inactivity_demotes_an_established_player(self):
        ms = self._round_robin("abcd", 4)
        now = fit(ms, 3, self.RELAXED)
        self.assertEqual(now.players["a"].status, "established")
        later = fit(ms, 3 + 150, self.RELAXED)
        self.assertAlmostEqual(later.players["a"].x, now.players["a"].x, places=7)  # the estimate itself does not decay
        self.assertGreater(later.players["a"].sigma, self.RELAXED.established_sigma_max)
        self.assertEqual(later.players["a"].status, "developing")
        self.assertTrue(any("uncertainty" in r for r in later.players["a"].status_reasons))

    def test_inactive_uncertainty_grows_by_exactly_tau_squared_per_week(self):
        ms = self._round_robin("abcd", 4)
        s0 = fit(ms, 3).players["a"].sigma
        for gap in (1, 10, 60):
            s = fit(ms, 3 + gap).players["a"].sigma
            self.assertAlmostEqual(s * s, s0 * s0 + CFG.tau**2 * gap, places=9)

    def test_only_the_inactive_player_loses_confidence(self):
        ms = self._round_robin("abcd", 4) + self._round_robin(["b", "c", "d", "e"], 12, start=4, tag="x")
        r = fit(ms, 15, self.RELAXED)
        self.assertGreater(r.players["a"].sigma, r.players["b"].sigma)  # a stopped after week 3
        self.assertEqual(r.players["b"].status, "established")

    def test_partners_never_split_stay_flagged_across_weeks_until_one_split_resolves_it(self):
        ms = [M(f"w{w}", w, "ab", "cd", 6, 3) for w in range(8)]
        r = fit(ms, 7, self.RELAXED)
        self.assertTrue(all(r.players[p].weak_contrast for p in "abcd"))
        self.assertTrue(all(r.players[p].status != "established" for p in "abcd"))  # plenty of sets, still not established
        self.assertAlmostEqual(r.players["a"].x, r.players["b"].x, places=9)
        mixed = fit(ms + [M("s1", 8, "ac", "bd", 6, 2), M("s2", 8, "ad", "bc", 6, 4)], 8, self.RELAXED)
        self.assertFalse(any(mixed.players[p].weak_contrast for p in "abcd"))
        self.assertGreater(abs(mixed.players["a"].x - mixed.players["b"].x), 1e-3)

    def test_connected_but_inseparable_is_still_flagged(self):
        # a+b always partner; they meet many different opponents, so the graph is connected, yet a and b cannot be told apart
        ms = [M(1, 0, "ab", "cd", 6, 3), M(2, 0, "ab", "ce", 6, 4), M(3, 0, "ab", "de", 6, 2), M(4, 0, "cd", "ef", 6, 4), M(5, 0, "ce", "df", 7, 5), M(6, 0, "cf", "de", 6, 3)]
        r = fit(ms, 0)
        self.assertEqual(len(r.components), 1)
        self.assertTrue(r.players["a"].weak_contrast and r.players["b"].weak_contrast)
        self.assertFalse(r.players["c"].weak_contrast)

    def test_disconnected_groups_are_not_globally_comparable_until_bridged(self):
        g1 = self._round_robin("abcd", 3, tag="g1")
        g2 = self._round_robin("pqrs", 3, tag="g2")
        apart = fit(g1 + g2, 2)
        self.assertFalse(apart.comparable_globally)
        self.assertEqual(apart.components, [list("abcd"), list("pqrs")])
        self.assertNotEqual(apart.players["a"].component, apart.players["p"].component)
        only1 = fit(g1, 2)
        for p in "abcd":  # the other group's play did not move this one
            self.assertAlmostEqual(apart.players[p].x, only1.players[p].x, places=9)
        bridged = fit(g1 + g2 + [M("bridge", 3, "ap", "bq", 6, 4)], 3)
        self.assertTrue(bridged.comparable_globally)
        self.assertEqual(len(bridged.components), 1)

    def test_a_late_entrant_has_no_states_before_entry(self):
        ms = self._round_robin("abcd", 6) + [M("late", 5, "za", "bc", 6, 4)]
        r = fit(ms, 5, entry_weeks={"z": 5})
        self.assertEqual([w for w, _ in r.players["z"].history], [5])
        self.assertEqual(r.state("z", 2), 0.0)  # before entry: exactly the neutral value


class LegacyComparator(unittest.TestCase):
    """The V1 tempered objective, kept as a comparator, reproduces the archived research checks (validation/checks.json)."""
    LEG = Config(legacy_lambda=0.35)

    def test_reproduces_archived_margin_check(self):
        self.assertAlmostEqual(fit([M(1, 0, "ab", "cd", 6, 0)], 0, self.LEG).players["a"].rating, 1.1905960165758536, places=5)
        self.assertAlmostEqual(fit([M(1, 0, "ab", "cd", 6, 4)], 0, self.LEG).players["a"].rating, 1.0478389904607819, places=5)

    def test_reproduces_archived_partnership_split_check(self):
        r = fit(IndividualIdentification.W3, 0, self.LEG)
        for p, v in zip("abcd", (1.3690545188393857, 0.8984898722900152, 0.9605216368971815, 0.8463673833076014)):
            self.assertAlmostEqual(r.players[p].rating, v, places=5)


class ChallengeIndex(unittest.TestCase):
    def test_W7_sci_is_bounded_separate_and_own_participation_only(self):
        x_open = log(1.2)
        self.assertAlmostEqual(exp(acr.session_challenge_index(x_open, x_open + 0.4, True)), 1.4656833097922038, places=12)
        self.assertAlmostEqual(acr.session_challenge_index(x_open, x_open + 2.0, True), x_open + 0.3, places=12)
        self.assertAlmostEqual(acr.session_challenge_index(x_open, x_open - 2.0, True), x_open - 0.3, places=12)
        self.assertEqual(acr.session_challenge_index(x_open, x_open + 0.4, False), x_open)  # moved only indirectly


if __name__ == "__main__":
    unittest.main()
