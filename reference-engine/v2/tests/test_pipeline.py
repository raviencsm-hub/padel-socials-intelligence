"""Publication pipeline: official vs live vs shadow, frozen predictions, independent competition, config tracking."""
import sys
import unittest
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from mmc_ref import acr, ame, fre, pipeline as pl  # noqa: E402
from mmc_ref.acr import Config, Match  # noqa: E402
from mmc_ref.competition import CompMatch  # noqa: E402
from test_fre import session  # noqa: E402

W1 = [Match("1", 0, ("a", "b"), ("c", "d"), 6, 2), Match("2", 0, ("a", "c"), ("b", "d"), 6, 1), Match("3", 0, ("a", "d"), ("b", "c"), 6, 3)]
W2 = [Match("4", 1, ("b", "c"), ("a", "d"), 7, 6)]


class Registry(unittest.TestCase):
    def test_engine_defaults_equal_the_machine_readable_registry(self):
        reg = pl.load_registry()
        cfg, fp, ap, sci = pl.configs_from_registry(reg)
        self.assertEqual(cfg, Config())  # nothing in the reference drifts from parameters.json
        self.assertEqual(fp, fre.Params())
        self.assertEqual(ap, ame.Params())
        self.assertEqual(sci, {"sci_alpha": 0.5, "sci_cap": 0.3})
        self.assertEqual(reg["data"]["locked"], {"initial_skill": 0.0, "initial_acr": 1.0, "points_per_win": 1, "assignment_mode": "assisted"})
        self.assertIn("experimental", reg["status"])

    def test_a_changed_parameter_changes_the_configuration_hash(self):
        self.assertNotEqual(Config().hash(), Config(tau=0.06).hash())
        self.assertEqual(Config().hash(), Config().hash())


class OfficialAndLive(unittest.TestCase):
    def test_live_estimates_never_change_the_official_rating(self):
        st = pl.Store()
        first = pl.close_and_publish_rating(st, W1, 0, Config(), 3, 3)
        self.assertEqual(first.version, 1)
        opening = pl.open_session(st)
        self.assertEqual(opening["official_version"], 1)
        pl.live_refit(st, W1 + W2, 1, Config())
        self.assertNotAlmostEqual(st.live["x"]["a"], first.x()["a"], places=4)
        self.assertEqual(st.current_official().x()["a"], first.x()["a"])  # still the published one
        self.assertEqual([m.kind for m in st.manifests], ["official", "live"])

    def test_new_player_opens_at_exactly_zero_and_sci_uses_the_frozen_opening(self):
        st = pl.Store()
        pl.close_and_publish_rating(st, W1, 0, Config(), 3, 3)
        pl.open_session(st)
        pl.live_refit(st, W1 + W2, 1, Config())
        sci = pl.sci_for_session(st, played={"a", "b", "c", "d", "new"})
        x_open, x_live = st.opening["x"]["a"], st.live["x"]["a"]
        self.assertAlmostEqual(sci["a"], x_open + max(-0.3, min(0.3, 0.5 * (x_live - x_open))), places=12)
        self.assertEqual(sci["new"], 0.0)
        idle = pl.sci_for_session(st, played=set())
        self.assertEqual(idle["a"], x_open)  # no own participation: the index does not move

    def test_W10_stale_run_cannot_publish_and_the_previous_rating_stays(self):
        st = pl.Store()
        pl.close_and_publish_rating(st, W1, 0, Config(), 3, 3)
        out = pl.close_and_publish_rating(st, W1 + W2, 1, Config(), run_watermark=100, current_watermark=lambda: 101)
        self.assertIsNone(out)
        self.assertEqual(st.rating_status, "pending")
        self.assertEqual(len(st.official), 1)
        self.assertEqual(st.manifests[-1].status, "failed")
        self.assertIn("stale", st.manifests[-1].failure)
        ok = pl.close_and_publish_rating(st, W1 + W2, 1, Config(), 101, 101)
        self.assertEqual((ok.version, st.rating_status), (2, "published"))
        self.assertEqual(st.official[0].version, 1)  # earlier snapshot untouched

    def test_failed_fit_keeps_the_last_official_and_competition_still_publishes(self):
        st = pl.Store()
        pl.close_and_publish_rating(st, W1, 0, Config(), 3, 3)

        def broken(*a, **k):
            raise FloatingPointError("solver diverged")

        self.assertIsNone(pl.close_and_publish_rating(st, W1 + W2, 1, Config(), 4, 4, fit_fn=broken))
        self.assertEqual(st.rating_status, "pending")
        self.assertEqual(st.current_official().version, 1)
        pub = pl.publish_standings(st, "session:s2", [CompMatch("4", "s2", "2026-12-14", ("b", "c"), ("a", "d"), 7, 6)], watermark=4)
        self.assertEqual(pub.status, "published")  # points do not wait for the rating

    def test_shadow_run_has_no_official_side_effect(self):
        st = pl.Store()
        pl.close_and_publish_rating(st, W1, 0, Config(), 3, 3)
        pl.shadow_run(st, W1, 0, Config(static=True), "static challenger")
        self.assertEqual(len(st.official), 1)
        self.assertEqual(len(st.shadow), 1)
        self.assertNotEqual(st.shadow[0]["config_hash"], st.official[0].config_hash)

    def test_manifest_reproduces(self):
        a, b = pl.Store(), pl.Store()
        pl.close_and_publish_rating(a, W1, 0, Config(), 3, 3, reg_hash="r", commit="abc")
        pl.close_and_publish_rating(b, list(reversed(W1)), 0, Config(), 3, 3, reg_hash="r", commit="abc")
        ma, mb = a.manifests[0], b.manifests[0]
        self.assertEqual((ma.input_checksum, ma.config_hash, ma.input_revisions, ma.run_id), (mb.input_checksum, mb.config_hash, mb.input_revisions, mb.run_id))
        self.assertEqual(a.official[0].ratings, b.official[0].ratings)
        self.assertEqual(ma.source_commit, "abc")
        self.assertTrue(ma.converged and ma.covariance_valid)


class Competition(unittest.TestCase):
    def test_correction_creates_a_revision_and_keeps_the_original_publication(self):
        st = pl.Store()
        first = pl.publish_standings(st, "session:s1", [CompMatch("1", "s1", "2026-12-07", ("a", "b"), ("c", "d"), 6, 4)], watermark=1)
        second = pl.publish_standings(st, "session:s1", [CompMatch("1", "s1", "2026-12-07", ("a", "b"), ("c", "d"), 4, 6)], watermark=2)
        self.assertEqual((first.status, second.status, second.supersedes), ("published", "revised", first.version))
        self.assertEqual(len(st.standings), 2)
        self.assertIn('"player": "a"', st.standings[0].rows[0])  # the original champion remains in the history


class PreMatch(unittest.TestCase):
    def test_pre_match_record_is_frozen_once_and_never_rewritten(self):
        st = pl.Store()
        pl.close_and_publish_rating(st, W1, 0, Config(), 3, 3)
        pl.open_session(st)
        s, ids = session(4, courts=1)
        prop = ame.propose(s, 0, ame.Skills(x=st.current_official().x(), version="official-1"))
        rec = pl.freeze_pre_match(st, "m1", prop, prop.assignments[0])
        self.assertEqual(rec["official_version"], 1)
        self.assertFalse(rec["public"])
        with self.assertRaises(ValueError):
            pl.freeze_pre_match(st, "m1", prop, prop.assignments[0])
        pl.close_and_publish_rating(st, W1 + W2, 1, Config(), 4, 4)  # a later publication
        self.assertEqual(st.frozen_predictions["m1"]["official_version"], 1)


if __name__ == "__main__":
    unittest.main()
