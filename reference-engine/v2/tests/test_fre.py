"""Fair Rotation Engine reference tests: FRE-T01..T04 (docs/18), worked examples W5, W6, W9 (docs/14)."""
import sys
import unittest
from fractions import Fraction as F
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mmc_ref import fre  # noqa: E402
from mmc_ref.fre import MIN, Params, Session, bucket, conservative_duration_min  # noqa: E402

H = 60 * MIN


def session(n, courts=3, minutes=240, cutoff=38, **kw):
    s = Session(cutoff_min=cutoff, **kw)
    for c in range(courts):
        s.add_court(f"c{c + 1}", [(0, minutes * MIN)])
    ids = [f"p{i:02d}" for i in range(n)]
    for i in ids:
        s.add_player(i)
        s.check_in(i, 0)
    return s, ids


def start_batch(s, t, groups):
    mids = []
    for (cid, four) in groups:
        mid = f"m{len(s.matches) + 1}"
        s.confirm(mid, cid, tuple(four), t, teams=((four[0], four[1]), (four[2], four[3])))
        mids.append(mid)
    s.start(mids, t)
    return mids


class TimeLedger(unittest.TestCase):
    def test_W5_entitlement_18_players_3_courts_240_minutes(self):
        s, ids = session(18)
        # keep three courts in flight for the whole window so the capacity is constant
        mids = start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        s.advance(120 * MIN)
        self.assertEqual(s.players[ids[0]].e_time, F(80))
        self.assertEqual(s.players[ids[15]].e_time, F(80))
        self.assertEqual(s.players[ids[0]].actual_min, F(120))
        self.assertEqual(s.players[ids[15]].time_debt(), F(80))  # has not played
        self.assertEqual(s.players[ids[0]].time_debt(), F(-40))
        del mids

    def test_W5_debt_examples(self):
        self.assertEqual(F(80) - F(49), F(31))
        self.assertEqual(F(80) - F(95), F(-15))

    def test_capacity_is_capped_by_complete_quartets(self):
        s, ids = session(6, courts=3, minutes=60)
        start_batch(s, 0, [("c1", ids[0:4])])
        s.advance(30 * MIN)
        # 6 players can fill one court only: f = min(12, 4) / 6
        self.assertEqual(s.players[ids[5]].e_time, F(30) * F(4, 6))

    def test_FRE_T01_late_arrival_earns_only_from_check_in(self):
        s, ids = session(8, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.add_player("late")
        s.check_in("late", 60 * MIN)
        s.advance(90 * MIN)
        self.assertEqual(s.players["late"].e_time, F(30) * F(8, 9))
        self.assertEqual(s.players["late"].e_starts, 0)  # the earlier dispatch is not back-dated
        self.assertGreater(s.players[ids[0]].e_time, s.players["late"].e_time)

    def test_FRE_T01_rest_freezes_debt_and_stops_the_wait_clock(self):
        s, ids = session(9, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.advance(20 * MIN)
        before = s.players[ids[8]].e_time
        s.rest(ids[8], 20 * MIN)
        s.advance(50 * MIN)
        self.assertEqual(s.players[ids[8]].e_time, before)
        self.assertEqual(s.wait_ms(s.players[ids[8]], 50 * MIN), 0)
        s.return_(ids[8], 50 * MIN)
        s.advance(60 * MIN)
        self.assertGreater(s.players[ids[8]].e_time, before)  # accrual resumes, prior debt kept
        self.assertEqual(s.wait_ms(s.players[ids[8]], 60 * MIN), 10 * MIN)  # a new wait spell

    def test_FRE_T01_departure_ends_eligibility_and_return_keeps_prior_debt(self):
        s, ids = session(9, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.depart(ids[8], 30 * MIN)
        kept = s.players[ids[8]].e_time
        s.advance(60 * MIN)
        self.assertEqual(s.players[ids[8]].e_time, kept)
        s.check_in(ids[8], 60 * MIN)
        s.advance(70 * MIN)
        self.assertGreater(s.players[ids[8]].e_time, kept)

    def test_no_actionable_entitlement_inside_the_cutoff_but_play_in_flight_continues(self):
        s, ids = session(8, courts=1, minutes=60, cutoff=38)
        start_batch(s, 0, [("c1", ids[0:4])])
        s.finish("m1", 30 * MIN, True)
        # 30 minutes left < 38: nothing can legally start and nothing is in flight
        e = s.players[ids[7]].e_time
        s.advance(60 * MIN)
        self.assertEqual(s.players[ids[7]].e_time, e)
        self.assertGreater(s.players[ids[7]].e_time_booked, e)  # the booked ledger still shows the theoretical loss
        self.assertEqual(s.players[ids[7]].tail_wait_ms, 30 * MIN)
        self.assertIn("too close to the end of the booking for a full set", s.report(60 * MIN)["idle_reasons_min"])

    def test_pause_gives_no_new_entitlement(self):
        s, ids = session(8, courts=2)
        s.pause(0, "rain")
        s.advance(30 * MIN)
        self.assertEqual(s.players[ids[0]].e_time, 0)
        s.resume(30 * MIN)
        s.advance(40 * MIN)
        self.assertGreater(s.players[ids[0]].e_time, 0)


class StartLedger(unittest.TestCase):
    def test_W5_three_starts_together(self):
        s, ids = session(18)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        self.assertEqual(s.players[ids[0]].e_starts, F(2, 3))
        self.assertEqual(s.players[ids[0]].match_debt(), F(-1, 3))
        self.assertEqual(s.players[ids[17]].match_debt(), F(2, 3))
        self.assertEqual(s.dispatches, 1)

    def test_W5_next_single_start_adds_four_over_n(self):
        s, ids = session(18)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        s.finish("m1", 40 * MIN, True)
        start_batch(s, 40 * MIN, [("c1", ids[12:16])])
        self.assertEqual(s.players[ids[17]].e_starts, F(2, 3) + F(4, 18))
        self.assertEqual(sum(p.starts for p in s.players.values()), 16)
        self.assertEqual(sum(p.e_starts for p in s.players.values()), 16)  # expected and actual starts balance

    def test_FRE_T02_cancelled_reservation_changes_nothing(self):
        s, ids = session(8, courts=2)
        s.confirm("m1", "c1", tuple(ids[0:4]), 0)
        s.cancel("m1", MIN)
        self.assertTrue(all(p.e_starts == 0 and p.starts == 0 and p.skips == 0 for p in s.players.values()))
        self.assertEqual(s.players[ids[0]].status, "waiting")
        self.assertEqual(s.wait_ms(s.players[ids[0]], 5 * MIN), 5 * MIN)  # the wait spell was never interrupted

    def test_FRE_T02_incomplete_set_keeps_the_start_and_the_minutes_but_no_completion(self):
        s, ids = session(8, courts=2)
        start_batch(s, 0, [("c1", ids[0:4])])
        s.finish("m1", 25 * MIN, completed=False, reason="court closed")
        p = s.players[ids[0]]
        self.assertEqual((p.starts, p.completed, p.incomplete), (1, 0, 1))
        self.assertEqual(p.actual_min, F(25))

    def test_unranked_play_counts_minutes_only(self):
        s, ids = session(8, courts=2)
        s.confirm("coach", "c1", tuple(ids[0:4]), 0, ranked=False)
        s.start(["coach"], 0)
        s.advance(20 * MIN)
        p = s.players[ids[0]]
        self.assertEqual((p.starts, p.e_starts, s.dispatches), (0, 0, 0))
        self.assertEqual((p.unranked_min, p.ranked_min), (F(20), 0))

    def test_grace_expiry_releases_without_debit(self):
        s, ids = session(8, courts=2)
        s.confirm("m1", "c1", tuple(ids[0:4]), 0)
        self.assertEqual(s.expire_grace(MIN), [])
        self.assertEqual(s.expire_grace(2 * MIN), ["m1"])
        self.assertEqual(s.players[ids[0]].status, "waiting")
        self.assertEqual(s.players[ids[0]].starts, 0)


class BucketsAndProtection(unittest.TestCase):
    def test_W6_buckets(self):
        self.assertEqual(bucket(F("0.50"), F(1, 4)), 2)
        self.assertEqual(bucket(F("0.62"), F(1, 4)), 2)
        self.assertEqual(bucket(12, 5), 2)
        self.assertEqual(bucket(13, 5), 2)
        self.assertEqual(bucket(F("1.25"), F(1, 4)), 5)
        self.assertEqual(bucket(F("-0.01"), F(1, 4)), -1)

    def test_W5_13_players_the_one_who_waited_is_first(self):
        s, ids = session(13)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        s.finish("m1", 35 * MIN, True, winners=(ids[0], ids[1]))
        order = s.priority_order(35 * MIN)
        self.assertEqual(order[0], ids[12])
        self.assertEqual(set(order[1:]), set(ids[0:4]))

    def test_higher_debt_bucket_outranks_regardless_of_anything_else(self):
        s, ids = session(18)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8]), ("c3", ids[8:12])])
        s.finish("m1", 40 * MIN, True, winners=(ids[0], ids[1]))
        order = s.priority_order(40 * MIN)
        self.assertTrue(set(order[:6]) == set(ids[12:18]))  # six who have not played yet come before the four just released
        self.assertGreater(s.fairness_tier(ids[12], 40 * MIN), s.fairness_tier(ids[0], 40 * MIN))

    def test_winner_status_is_not_in_the_fairness_vector(self):
        s, ids = session(8, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.finish("m1", 40 * MIN, True, winners=(ids[0], ids[1]))
        t = 40 * MIN
        self.assertEqual(s.fairness_tier(ids[0], t), s.fairness_tier(ids[2], t))  # winner and loser of the same set
        import inspect

        src = inspect.getsource(Session.fairness_tier)
        for word in ("won", "rating", "skill", "points"):
            self.assertNotIn(word, src.split('"""')[2])

    def test_W6_two_feasible_bypasses_create_protection_and_serving_clears_it(self):
        s, ids = session(9, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        self.assertEqual(s.players[ids[8]].skips, 1)  # one dispatch, counted once although two courts started
        s.finish("m1", 40 * MIN, True)
        start_batch(s, 40 * MIN, [("c1", ids[0:4])])
        p = s.players[ids[8]]
        self.assertEqual(p.skips, 2)
        self.assertTrue(s.is_protected(p))
        s.finish("m2", 45 * MIN, True)
        self.assertEqual(s.priority_order(45 * MIN)[0], ids[8])
        start_batch(s, 45 * MIN, [("c2", [ids[8], *ids[4:7]])])
        self.assertEqual((p.skips, s.is_protected(p)), (0, False))

    def test_W6_busy_resting_or_leaving_players_are_not_bypassed(self):
        s, ids = session(11, courts=2)
        s.rest(ids[8], 0)
        s.set_planned_departure(ids[9], 20 * MIN, 0)  # cannot finish a full set
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        self.assertEqual(s.players[ids[8]].skips, 0)
        self.assertEqual(s.players[ids[9]].skips, 0)
        self.assertEqual(s.players[ids[10]].skips, 1)
        self.assertEqual(s.players[ids[0]].skips, 0)

    def test_W6_rejected_proposals_create_no_bypass(self):
        s, ids = session(9, courts=2)
        for k in range(3):  # the organizer looks at three proposals and confirms none
            s.priority_order(k * MIN)
            s.select_fair(k * MIN)
        self.assertTrue(all(p.skips == 0 for p in s.players.values()))

    def test_W6_five_protected_for_four_places(self):
        s, ids = session(5, courts=1)
        for i, pid in enumerate(ids):
            s.players[pid].skips = 2 + (1 if i == 4 else 0)
            s.players[pid].protected_since = i * MIN
        pick = s.select_fair(10 * MIN)
        self.assertEqual(pick["players"][0], ids[4])  # most skipped first
        self.assertEqual(pick["players"][1:], ids[0:3])  # then the oldest protection
        self.assertEqual(pick["protected_unserved"][0]["player"], ids[3])
        s.confirm("m", "c1", tuple(pick["players"]), 10 * MIN)
        s.start(["m"], 10 * MIN)
        self.assertTrue(s.is_protected(s.players[ids[3]]))  # keeps protection, and the skip is counted
        self.assertEqual(s.players[ids[3]].skips, 3)

    def test_decline_makes_unavailable_and_never_earns_priority(self):
        s, ids = session(9, courts=2)
        s.confirm("m1", "c1", tuple(ids[0:4]), 0)
        s.decline(ids[0], MIN)
        self.assertEqual(s.matches["m1"].state, "canceled")
        self.assertEqual(s.players[ids[0]].status, "unavailable")
        start_batch(s, 2 * MIN, [("c1", ids[1:5])])
        self.assertEqual(s.players[ids[0]].skips, 0)
        self.assertNotIn(ids[0], s.assignable(3 * MIN))

    def test_consecutive_sets_rank_below_an_equal_player_who_sat_out(self):
        s, ids = session(8, courts=1)
        a, b = s.players[ids[0]], s.players[ids[1]]
        a.consecutive, b.consecutive = 2, 0
        self.assertLess(s.fairness_tier(ids[0], 0), s.fairness_tier(ids[1], 0))

    def test_opening_history_breaks_ties_only_before_the_first_dispatch(self):
        hist = {"p00": {"starts_last_openings": 4, "previous_opening_wait_ms": 0}, "p01": {"starts_last_openings": 1, "previous_opening_wait_ms": 20 * MIN}}
        s, ids = session(9, courts=2, opening_history=hist)
        self.assertGreater(s.fairness_tier("p01", 0), s.fairness_tier("p00", 0))
        self.assertLess(s.priority_order(0).index("p01"), s.priority_order(0).index("p00"))
        start_batch(s, 0, [("c1", ids[2:6])])
        self.assertEqual(s.fairness_tier("p01", 0)[-2:], (0, 0))  # no historical term after the opening


class Cutoff(unittest.TestCase):
    def test_W9_no_ranked_start_inside_the_conservative_duration(self):
        s = Session(cutoff_min=38)
        end = 14 * H
        s.add_court("c1", [(10 * H, end)])
        for i in range(4):
            s.add_player(f"p{i}")
            s.check_in(f"p{i}", 13 * H)
        now = 13 * H + 35 * MIN
        self.assertEqual(s.startable_courts(now), [])
        self.assertEqual(s.select_fair(now)["players"], [])
        with self.assertRaises(fre.FairnessError):
            s.confirm("m", "c1", ("p0", "p1", "p2", "p3"), now)
        s.set_windows("c1", [(10 * H, end + 30 * MIN)], now)  # approved extension
        self.assertEqual(s.startable_courts(now), ["c1"])

    def test_player_leaving_before_a_full_set_is_not_assignable(self):
        s, ids = session(5, courts=1)
        s.set_planned_departure(ids[0], 30 * MIN, 0)
        self.assertNotIn(ids[0], s.assignable(0))
        s.set_planned_departure(ids[0], None, MIN)  # the organizer revises availability
        self.assertIn(ids[0], s.assignable(MIN))

    def test_conservative_duration_uses_the_quantile_only_with_enough_samples(self):
        self.assertEqual(conservative_duration_min([40.0] * 29), 38.0)
        self.assertAlmostEqual(conservative_duration_min([float(x) for x in range(30, 60)]), 30 + 0.9 * 29, places=9)

    def test_court_closure_cancels_impossible_reservations_without_debit(self):
        s, ids = session(8, courts=2)
        s.confirm("m1", "c1", tuple(ids[0:4]), 0)
        s.block_court("c1", MIN, "leak")
        self.assertEqual(s.matches["m1"].state, "canceled")
        self.assertEqual(s.players[ids[0]].starts, 0)


class Integrity(unittest.TestCase):
    def test_double_assignment_is_impossible(self):
        s, ids = session(8, courts=2)
        s.confirm("m1", "c1", tuple(ids[0:4]), 0)
        with self.assertRaises(fre.FairnessError):
            s.confirm("m2", "c2", (ids[3], *ids[4:7]), 0)
        with self.assertRaises(fre.FairnessError):
            s.confirm("m3", "c1", tuple(ids[4:8]), 0)

    def test_replay_is_deterministic_and_time_reconciles(self):
        ev = [(0, i, "add_player", (f"p{i}",)) for i in range(9)] + [(0, 20, "add_court", ("c1", [(0, 240 * MIN)])), (0, 21, "add_court", ("c2", [(0, 240 * MIN)]))]
        ev += [(0, 30 + i, "check_in", (f"p{i}", 0)) for i in range(9)]
        ev += [(0, 50, "confirm", ("m1", "c1", ("p0", "p1", "p2", "p3"), 0)), (0, 51, "confirm", ("m2", "c2", ("p4", "p5", "p6", "p7"), 0)), (0, 52, "start", (["m1", "m2"], 0))]
        ev += [(41 * MIN, 60, "finish", ("m1", 41 * MIN, True)), (50 * MIN, 61, "rest", ("p8", 50 * MIN))]
        a = fre.replay(ev).report(60 * MIN)
        b = fre.replay(list(reversed(ev))).report(60 * MIN)
        self.assertEqual(a, b)
        for row in a["players"]:
            self.assertGreaterEqual(row["expected_min"], 0)
        total_expected = sum(r["expected_min"] for r in a["players"])
        self.assertLessEqual(total_expected, 2 * 60 * 4)  # never more than the courts could deliver

    def test_no_cross_session_debt(self):
        s, ids = session(9, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.advance(60 * MIN)
        nxt, _ = session(9, courts=2)
        self.assertTrue(all(p.e_time == 0 and p.e_starts == 0 and p.skips == 0 for p in nxt.players.values()))


if __name__ == "__main__":
    unittest.main()


class OperationsAddendum(unittest.TestCase):
    """design/operations-addendum: entitlement share, rest comparison, attendance timeline (V2 engine)."""

    def test_share_table(self):
        for n, c, pct, per_hour in ((13, 3, 92.3, 55.4), (18, 2, 44.4, 26.7), (18, 3, 66.7, 40.0), (19, 3, 63.2, 37.9), (18, 4, 88.9, 53.3)):
            s, ids = session(n, courts=c, minutes=240)
            start_batch(s, 0, [(f"c{i + 1}", ids[4 * i : 4 * i + 4]) for i in range(min(c, n // 4))])
            s.advance(60 * MIN)
            got = float(s.players[ids[0]].e_time)
            self.assertAlmostEqual(got, per_hour, places=1)
            self.assertAlmostEqual(got / 60 * 100, pct, places=1)

    def test_no_eligible_players_means_no_entitlement(self):
        s = Session()
        s.add_court("c1", [(0, 240 * MIN)])
        s.add_player("a")
        s.advance(0)
        s.advance(60 * MIN)
        self.assertEqual(s.players["a"].e_time, 0)

    def test_rest_comparison_the_player_who_kept_waiting_has_priority(self):
        s, ids = session(9, courts=2)
        start_batch(s, 0, [("c1", ids[0:4]), ("c2", ids[4:8])])
        s.finish("m1", 30 * MIN, True)
        a, b = ids[0], ids[1]  # equal so far: one start each, same times
        s.rest(a, 60 * MIN)
        frozen = (s.players[a].e_time, s.players[a].e_starts, s.players[a].skips)
        s.finish("m2", 60 * MIN, True)
        start_batch(s, 60 * MIN, [("c2", ids[4:8])])  # a dispatch happens while a rests and b waits
        s.advance(100 * MIN)
        self.assertEqual((s.players[a].e_time, s.players[a].e_starts, s.players[a].skips), frozen)  # nothing accrues, no bypass
        self.assertGreater(s.players[b].e_time, frozen[0])
        self.assertEqual(s.players[b].skips, 1)
        s.return_(a, 100 * MIN)
        self.assertGreater(s.fairness_tier(b, 100 * MIN), s.fairness_tier(a, 100 * MIN))
        self.assertEqual(s.wait_ms(s.players[a], 100 * MIN), 0)  # a new spell
        self.assertEqual(s.players[a].starts, 1)  # history kept

    def test_attendance_timeline_18_19_17_18_17(self):
        s, ids = session(18)
        n = lambda: sum(1 for p in s.players.values() if p.status in fre.ELIGIBLE)
        self.assertEqual(n(), 18)
        s.add_player("late")
        s.check_in("late", 45 * MIN)
        self.assertEqual(n(), 19)
        s.rest(ids[0], 90 * MIN)
        s.rest(ids[1], 90 * MIN)
        self.assertEqual(n(), 17)
        s.return_(ids[0], 120 * MIN)
        self.assertEqual(n(), 18)
        s.depart(ids[2], 180 * MIN)
        self.assertEqual(n(), 17)
        self.assertEqual(s.players["late"].e_starts, 0)


class HistoricalReplay(unittest.TestCase):
    """Replaying recorded facts: the ledger follows what happened even where the V2 rules would have refused it."""

    def test_forced_assignment_inside_the_cutoff_is_recorded_and_debited(self):
        s, ids = session(8, courts=1, minutes=60, cutoff=38)
        t = 40 * MIN  # 20 minutes left: V2 would not allow a new set
        with self.assertRaises(fre.FairnessError):
            s.confirm("m1", "c1", tuple(ids[0:4]), t)
        s.confirm("m1", "c1", tuple(ids[0:4]), t, force=True)
        s.start(["m1"], t, force=True)
        self.assertEqual(s.players[ids[0]].starts, 1)
        self.assertEqual(s.players[ids[7]].e_starts, Fraction(4, 8))
        self.assertEqual(s.players[ids[7]].skips, 1)

    def test_history_replay_keeps_reservations_when_windows_change(self):
        s, ids = session(8, courts=1, minutes=120)
        s.confirm("m1", "c1", tuple(ids[0:4]), 0)
        s.set_windows("c1", [(0, 20 * MIN)], MIN, drop=False)
        self.assertEqual(s.matches["m1"].state, "confirmed")  # the recorded cancellation, if any, arrives as its own event

    def test_relocation_keeps_one_match_and_frees_the_old_court(self):
        s, ids = session(8, courts=2)
        start_batch(s, 0, [("c1", ids[0:4])])
        s.relocate("m1", "c2", 20 * MIN)
        self.assertEqual((s.courts["c1"].state, s.courts["c2"].state, s.matches["m1"].court), ("free", "occupied", "c2"))
        s.finish("m1", 40 * MIN, True)
        self.assertEqual(s.players[ids[0]].actual_min, Fraction(40))
        self.assertEqual(s.players[ids[0]].starts, 1)
        with self.assertRaises(fre.FairnessError):
            s.relocate("m1", "c1", 41 * MIN)
