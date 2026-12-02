"""Adaptive Matchmaking Engine reference tests: AME-T01..T05 (docs/18), worked examples W5, W7 (docs/14)."""
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from mmc_ref import ame  # noqa: E402
from mmc_ref.ame import History, Params, Skills, match_quality, propose  # noqa: E402
from mmc_ref.fre import MIN, Session  # noqa: E402
from test_fre import session, start_batch  # noqa: E402


def teams_of(prop):
    return [(a.team_a, a.team_b) for a in prop.assignments]


def players_of(prop):
    return {q for a in prop.assignments for q in (*a.team_a, *a.team_b)}


def together(prop, a, b):
    return any({a, b} <= set(t) for pair in teams_of(prop) for t in pair)


class Quality(unittest.TestCase):
    def test_W7_balance_term(self):
        T = ame.tables(Params())
        # B = 1 - 2|q - 1/2| with no skill uncertainty
        self.assertAlmostEqual(1 - 2 * abs(0.6 - 0.5), 0.8)
        # q = 0.2 or 0.8 with equal chance has mean 0.5 but expected balance 0.4: not a balanced match
        self.assertAlmostEqual(1 - 2 * (abs(0.2 - 0.5) + abs(0.8 - 0.5)) / 2, 0.4)
        self.assertAlmostEqual(float(T.q(0.0)), 0.5, places=9)
        even_certain = match_quality(("a", "b"), ("c", "d"), Skills(default_var=0.0), History())
        even_uncertain = match_quality(("a", "b"), ("c", "d"), Skills(default_var=0.25), History())
        self.assertAlmostEqual(even_certain["terms"]["B"], 1.0, places=9)
        self.assertLess(even_uncertain["terms"]["B"], 0.9)  # same means, but we do not know it is even

    def test_weights_sum_to_one_and_terms_are_bounded(self):
        self.assertAlmostEqual(sum(Params().weights), 1.0)
        rng = random.Random(1)
        for _ in range(200):
            sk = Skills(x={p: rng.gauss(0, 0.6) for p in "abcd"}, sci={p: rng.gauss(0, 0.6) for p in "abcd"}, default_var=rng.random() * 0.3)
            h = History(partners={("a", "b"): [1, 8]}, opponents={("a", "c"): [3]}, side_pref={"a": ("left", False), "b": ("left", False)})
            q = match_quality(("a", "b"), ("c", "d"), sk, h)
            self.assertTrue(all(0.0 <= v <= 1.0 for v in q["terms"].values()), q["terms"])
            self.assertTrue(0.0 <= q["Q"] <= 1.0)

    def test_team_strength_uses_latent_sums(self):
        from math import log

        sk = Skills(x={"a": log(1.8), "b": log(0.8), "c": log(1.2), "d": log(1.2)}, default_var=0.0)
        self.assertAlmostEqual(match_quality(("a", "b"), ("c", "d"), sk, History())["d"], 0.0, places=12)

    def test_repeat_partners_and_opponents_lower_quality_and_decay_with_age(self):
        fresh = match_quality(("a", "b"), ("c", "d"), Skills(), History())
        recent = match_quality(("a", "b"), ("c", "d"), Skills(), History(partners={("a", "b"): [0]}))
        old = match_quality(("a", "b"), ("c", "d"), Skills(), History(partners={("a", "b"): [280]}))
        self.assertLess(recent["terms"]["P"], old["terms"]["P"])
        self.assertLess(old["terms"]["P"], fresh["terms"]["P"] + 1e-12)
        opp = match_quality(("a", "b"), ("c", "d"), Skills(), History(opponents={("a", "c"): [0]}))
        self.assertLess(opp["terms"]["V"], fresh["terms"]["V"])

    def test_side_preferences_soft_and_mandatory(self):
        soft = match_quality(("a", "b"), ("c", "d"), Skills(), History(side_pref={"a": ("left", False), "b": ("left", False)}))
        self.assertAlmostEqual(soft["terms"]["V"], (1.0 + (1.5 + 2.0) / 4.0) / 2.0)
        hard = match_quality(("a", "b"), ("c", "d"), Skills(), History(side_pref={"a": ("left", True), "b": ("left", True)}))
        self.assertIsNone(hard)  # a hard requirement is never relaxed

    def test_information_gain_is_zero_and_flagged_without_a_valid_covariance(self):
        q = match_quality(("a", "b"), ("c", "d"), Skills(valid_cov=False), History())
        self.assertEqual(q["terms"]["I"], 0.0)
        self.assertFalse(q["info_available"])
        self.assertGreater(match_quality(("a", "b"), ("c", "d"), Skills(), History())["terms"]["I"], 0.0)

    def test_challenge_term_follows_the_session_challenge_index(self):
        base = {p: 0.0 for p in "abcd"}
        on_target = match_quality(("a", "b"), ("c", "d"), Skills(x=base, sci=base, default_var=0.0), History())
        stretched = match_quality(("a", "b"), ("c", "d"), Skills(x=base, sci={**base, "a": 0.3}, default_var=0.0), History())
        self.assertGreater(on_target["terms"]["K"], stretched["terms"]["K"])  # a's index says this group is now too easy


class FairnessFirst(unittest.TestCase):
    def test_W5_thirteen_players_waiting_player_plays_and_winners_are_split(self):
        s, ids = session(13)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        t = 35 * MIN
        s.finish("m1", t, True, winners=(ids[0], ids[1]))
        prop = propose(s, t)
        self.assertTrue(prop.exact)
        got = players_of(prop)
        self.assertIn(ids[12], got)  # the one who has not played
        self.assertEqual(prop.mandatory, [ids[12]])
        self.assertTrue({ids[0], ids[1]} <= got)  # both winners continue: they are fairness-equal to the losers
        self.assertFalse(together(prop, ids[0], ids[1]))  # and they oppose each other
        self.assertEqual(prop.objective[0], 0)
        self.assertEqual(prop.objective[1], 2)

    def test_W5_an_overserved_winner_rests(self):
        s, ids = session(13)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        t = 35 * MIN
        s.finish("m1", t, True, winners=(ids[0], ids[1]))
        s.players[ids[0]].starts += 1  # A has already had one more start than the others
        prop = propose(s, t)
        self.assertNotIn(ids[0], players_of(prop))
        self.assertEqual(players_of(prop), {ids[12], ids[1], ids[2], ids[3]})

    def test_rating_never_changes_who_is_entitled_to_play(self):
        s, ids = session(18)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        t = 40 * MIN
        s.finish("m1", t, True, winners=(ids[0], ids[1]))
        rng = random.Random(5)
        chosen = set()
        for _ in range(6):
            sk = Skills(x={p: rng.gauss(0, 1.0) for p in ids}, default_var=0.05)
            prop = propose(s, t, sk)
            self.assertTrue(players_of(prop) <= set(ids[12:18]))  # only those who have not played, whatever the ratings
            chosen.add(frozenset(players_of(prop)))
        self.assertGreater(len(chosen), 1)  # ratings do shape the group, but only among fairness-equal players

    def test_protected_player_is_always_included_however_poor_the_match(self):
        s, ids = session(9, courts=1)
        s.players[ids[8]].skips = 2
        s.players[ids[8]].protected_since = 0
        sk = Skills(x={**{p: 0.0 for p in ids}, ids[8]: -3.0}, default_var=0.0)  # a terrible fit on quality
        prop = propose(s, 0, sk)
        self.assertIn(ids[8], players_of(prop))
        self.assertEqual(prop.mandatory, [ids[8]])

    def test_two_winning_pairs_meet_cross_paired(self):
        s, ids = session(8, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        t = 40 * MIN
        s.finish("m1", t, True, winners=(ids[0], ids[1]))
        s.finish("m2", t, True, winners=(ids[4], ids[5]))
        for q in (ids[2], ids[3], ids[6], ids[7]):
            s.rest(q, t)
        prop = propose(s, t)
        self.assertEqual(players_of(prop), {ids[0], ids[1], ids[4], ids[5]})
        self.assertFalse(together(prop, ids[0], ids[1]))
        self.assertFalse(together(prop, ids[4], ids[5]))

    def test_only_four_available_rotates_partnerships(self):
        s, ids = session(4, courts=1)
        start_batch(s, 0, [("c1", ids)])
        s.finish("m1", 40 * MIN, True, winners=(ids[0], ids[1]))
        prop = propose(s, 40 * MIN)
        self.assertFalse(together(prop, ids[0], ids[1]))  # winners split
        self.assertFalse(together(prop, ids[2], ids[3]))  # losers split too
        self.assertEqual(prop.relaxations, [])

    def test_winner_continuation_never_outranks_a_fairness_tier(self):
        s, ids = session(18)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        t = 40 * MIN
        s.finish("m1", t, True, winners=(ids[0], ids[1]))
        prop = propose(s, t)
        self.assertFalse({ids[0], ids[1]} & players_of(prop))
        self.assertEqual(prop.objective[1], 0)

    def test_continuation_only_for_players_just_released(self):
        s, ids = session(12, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.finish("m1", 30 * MIN, True, winners=(ids[0], ids[1]))
        start_batch(s, 30 * MIN, [("c1", ids[8:12])])
        t = 45 * MIN
        s.finish("m2", t, True, winners=(ids[4], ids[5]))
        prop = propose(s, t)
        # ids[0], ids[1] won earlier but were released by a different court at an earlier time
        self.assertEqual(sum(1 for q in players_of(prop) if q in (ids[4], ids[5])), prop.objective[1])


class Joint(unittest.TestCase):
    def test_opening_with_no_ratings_is_seeded_and_reproducible(self):
        a, ids = session(12, seed="s1")
        b, _ = session(12, seed="s1")
        c, _ = session(12, seed="s2")
        pa, pb, pc = propose(a, 0), propose(b, 0), propose(c, 0)
        self.assertEqual(sorted(teams_of(pa)), sorted(teams_of(pb)))
        self.assertNotEqual(sorted(teams_of(pa)), sorted(teams_of(pc)))
        self.assertEqual(len(pa.assignments), 3)
        self.assertEqual(len(players_of(pa)), 12)

    def test_no_court_is_reserved_for_the_strongest_group(self):
        strongest_court = set()
        for seed in range(12):
            s, ids = session(12, seed=f"wk{seed}")
            sk = Skills(x={p: (2.0 if i < 4 else 0.0) for i, p in enumerate(ids)}, default_var=0.01)
            prop = propose(s, 0, sk)
            for a in prop.assignments:
                if {*a.team_a, *a.team_b} & set(ids[:4]):
                    strongest_court.add(a.court)
        self.assertGreater(len(strongest_court), 1)

    def test_AME_T04_bounded_search_keeps_fairness_exact_and_is_compared_with_the_oracle(self):
        rng = random.Random(11)
        same, total, gaps = 0, 0, []
        for trial in range(25):
            n = rng.choice([8, 9, 10, 12])
            s, ids = session(n, courts=rng.choice([2, 3]), seed=f"o{trial}")
            for q in ids:  # varied fairness tiers
                s.players[q].starts = rng.choice([0, 0, 1])
            if rng.random() < 0.5:
                s.players[rng.choice(ids)].skips = 2
            sk = Skills(x={p: rng.gauss(0, 0.5) for p in ids}, default_var=0.05)
            h = History(partners={(ids[0], ids[1]): [2]})
            exact = propose(s, 0, sk, h, exhaustive=True)
            approx = propose(s, 0, sk, h, exhaustive=False)
            self.assertEqual(set(exact.mandatory), set(approx.mandatory))
            self.assertTrue(set(approx.mandatory) <= players_of(approx))  # objectives 1-3 hold in every mode
            self.assertEqual(len(approx.assignments), len(exact.assignments))
            self.assertFalse(approx.exact)
            self.assertIsNotNone(approx.approximate_reason)
            self.assertLessEqual(approx.objective[:3], exact.objective[:3])
            total += 1
            same += approx.objective[:4] == exact.objective[:4]
            if approx.objective[:3] == exact.objective[:3]:
                gaps.append(exact.objective[3] - approx.objective[3])
        self.oracle_rate = same / total
        print(f"\n  bounded search matched the exhaustive oracle on {same}/{total} instances; mean quality gap {sum(gaps) / len(gaps):.4f}, worst {max(gaps):.4f}")
        self.assertGreaterEqual(same / total, 0.5)

    def test_waits_with_a_reason_when_no_quartet_is_possible(self):
        s, ids = session(3, courts=2)
        prop = propose(s, 0)
        self.assertEqual(prop.assignments, [])
        self.assertIn("a set needs four", prop.waiting_reason)

    def test_alternatives_have_the_same_fairness(self):
        s, ids = session(13)
        prop = propose(s, 0)
        self.assertLessEqual(len(prop.alternatives), 2)
        self.assertGreaterEqual(len(prop.alternatives), 1)
        for alt in prop.alternatives:
            got = {q for m in alt["matches"] for q in (*m["team_a"], *m["team_b"])}
            self.assertTrue(got <= set(prop.boundary_tier_pool) | set(prop.mandatory))


class Approval(unittest.TestCase):
    def test_stale_proposal_is_refused_and_nothing_is_reserved(self):
        s, ids = session(9, courts=2)
        prop = propose(s, 0)
        s.rest(ids[8], MIN)  # something changed after the proposal
        with self.assertRaises(ame.StaleProposal):
            ame.approve(s, prop, MIN, ["m1", "m2"])
        self.assertEqual(len(s.matches), 0)

    def test_expired_proposal_is_refused(self):
        s, ids = session(8, courts=2)
        prop = propose(s, 0)
        with self.assertRaises(ame.StaleProposal):
            ame.approve(s, prop, 31_000, ["m1", "m2"])

    def test_approval_reserves_the_whole_batch_and_start_freezes_the_prediction(self):
        s, ids = session(8, courts=2)
        prop = propose(s, 0, Skills(version="live-7"))
        ame.approve(s, prop, 0, ["m1", "m2"])
        self.assertEqual({m.state for m in s.matches.values()}, {"confirmed"})
        rec = ame.freeze_prediction(prop, prop.assignments[0])
        self.assertEqual(rec["skill_version"], "live-7")
        self.assertFalse(rec["public"])
        self.assertIn("set_win_a", rec)

    def test_fallback_is_fair_and_splits_winners(self):
        s, ids = session(13)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        t = 35 * MIN
        s.finish("m1", t, True, winners=(ids[0], ids[1]))
        fb = ame.fallback(s, t)
        self.assertIn(ids[12], players_of(fb))
        self.assertFalse(together(fb, ids[0], ids[1]))
        self.assertEqual(fb.approximate_reason, "deterministic fairness-first fallback")


if __name__ == "__main__":
    unittest.main()
