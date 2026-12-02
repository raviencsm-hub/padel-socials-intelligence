"""Fair Rotation Engine: standalone reference (docs/04, docs/11 sections 11.7-11.8, docs/12 section 12.1, docs/15).

Court entitlement depends only on availability and what a player has already received. No field in
this module holds skill, rating, wins, rank or organizer status.

One session = one ledger. There is no cross-week debt; the only history that crosses sessions is the
opening history used to break ties for the first round (docs/11.8).

Time is integer milliseconds. Ledgers are exact rationals (fractions), so replay is deterministic.

Ledgers per player
------------------
time (minutes):   E_T  expected physical minutes, actionable    T  actual minutes on court
                  E_T_booked  the same against booked capacity (diagnostic only)
                  D_T = E_T - T
starts:           E_M  expected ranked starts   starts  actual ranked starts
                  D_M = E_M - starts
wait:             continuous eligible wait of the current spell

For an interval dt with N eligible players (waiting, reserved or playing) and C usable courts:
    f = min(4C, 4*floor(N/4)) / N        each eligible player's E_T grows by f*dt
The actionable ledger counts a court only if a ranked set could legally start on it or a match is
in flight on it, and counts nothing during a global pause. The booked ledger counts every booked court.

For a dispatch (starts sharing one timestamp) with k ranked starts and N_e eligible just before it:
    each eligible player's E_M grows by 4k/N_e; each starter's starts grows by 1.
Cancelled reservations and rejected proposals change nothing.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from fractions import Fraction
from math import floor

from .det import hash53

MIN = 60_000


@dataclass(frozen=True)
class Params:
    protected_bypasses: int = 2
    match_bucket: Fraction = Fraction(1, 4)  # starts
    time_bucket_min: int = 5
    wait_bucket_min: int = 5
    max_consecutive_preferred: int = 2
    opening_history_sessions: int = 4
    assignment_grace_min: int = 2
    duration_quantile: float = 0.90
    initial_cutoff_min: int = 38
    min_duration_samples: int = 30


def bucket(value, width) -> int:
    """floor(value / width), exact, including negatives: -0.01 is bucket -1, not 0."""
    return floor(Fraction(value) / Fraction(width))


def conservative_duration_min(samples_min: list[float], p: Params = Params()) -> float:
    """Minutes a new full set is assumed to need: the configured quantile of observed durations once
    there are enough comparable samples, else the initial cutoff."""
    if len(samples_min) < p.min_duration_samples:
        return float(p.initial_cutoff_min)
    s = sorted(samples_min)
    pos = p.duration_quantile * (len(s) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


ELIGIBLE = {"waiting", "reserved", "playing"}


@dataclass
class Player:
    id: str
    status: str = "expected"  # expected | waiting | reserved | playing | resting | unavailable | departed | no_show
    planned_departure: int | None = None
    e_time: Fraction = Fraction(0)  # minutes, actionable
    e_time_booked: Fraction = Fraction(0)
    actual_min: Fraction = Fraction(0)
    ranked_min: Fraction = Fraction(0)
    unranked_min: Fraction = Fraction(0)
    e_starts: Fraction = Fraction(0)
    starts: int = 0
    completed: int = 0
    incomplete: int = 0
    wait_since: int | None = None
    feasible_wait_ms: int = 0  # waiting while a ranked set could start or play was in flight
    tail_wait_ms: int = 0  # waiting while nothing could legally start (end-of-session tail, pause)
    max_wait_ms: int = 0
    skips: int = 0  # feasible committed dispatches this player was passed over in
    protected_since: int | None = None
    consecutive: int = 0  # ranked sets started without sitting out a dispatch in between
    match: str | None = None
    # facts recorded for the matchmaking engine; never used for entitlement
    last_ranked_partner: str | None = None
    last_ranked_won: bool | None = None
    released_at: int | None = None

    def match_debt(self) -> Fraction:
        return self.e_starts - self.starts

    def time_debt(self) -> Fraction:
        return self.e_time - self.actual_min


@dataclass
class Court:
    id: str
    windows: list[tuple[int, int]] = field(default_factory=list)
    blocked: bool = False
    match: str | None = None
    state: str = "free"  # free | reserved | occupied


@dataclass
class MatchRec:
    id: str
    court: str
    players: tuple[str, ...]
    teams: tuple[tuple[str, str], tuple[str, str]] | None
    ranked: bool
    state: str = "confirmed"  # confirmed | playing | finalized | abandoned | canceled
    confirmed_at: int = 0
    started_at: int | None = None
    ended_at: int | None = None


class FairnessError(Exception):
    pass


class Session:
    """Event-driven session ledger. Events must be applied in (effective time, sequence) order."""

    def __init__(self, params: Params = Params(), cutoff_min: float | None = None, opening_history: dict | None = None, seed: str = ""):
        self.p = params
        self.cutoff_ms = int(round((cutoff_min if cutoff_min is not None else params.initial_cutoff_min) * MIN))
        self.players: dict[str, Player] = {}
        self.courts: dict[str, Court] = {}
        self.matches: dict[str, MatchRec] = {}
        self.clock: int | None = None
        self.paused = False
        self.dispatches = 0
        self.log: list[dict] = []
        # opening_history[player] = {"starts_last_openings": int, "previous_opening_wait_ms": int}
        self.opening_history = opening_history or {}
        self.seed = seed
        self.booked_court_ms = 0
        self.usable_court_ms = 0
        self.occupied_court_ms = 0
        self.idle_reasons: dict[str, int] = {}

    # ------------------------------------------------------------------ setup
    def add_player(self, pid: str, planned_departure: int | None = None):
        self.players.setdefault(pid, Player(pid, planned_departure=planned_departure))

    def add_court(self, cid: str, windows: list[tuple[int, int]]):
        self.courts[cid] = Court(cid, sorted(windows))

    # ------------------------------------------------------------------ court facts
    def _window(self, c: Court, t: int):
        for s, e in c.windows:
            if s <= t < e:
                return s, e
        return None

    def court_booked(self, c: Court, t: int) -> bool:
        return not c.blocked and self._window(c, t) is not None

    def court_can_start(self, c: Court, t: int) -> bool:
        """A ranked full set may legally start: free, booked now, and the booking outlasts the conservative duration."""
        w = self._window(c, t)
        return not self.paused and not c.blocked and c.state == "free" and w is not None and w[1] - t >= self.cutoff_ms

    def _in_flight(self, c: Court) -> bool:
        return c.state == "occupied"

    def startable_courts(self, t: int) -> list[str]:
        return sorted(c.id for c in self.courts.values() if self.court_can_start(c, t))

    def idle_reason(self, cid: str, t: int) -> str | None:
        c = self.courts[cid]
        if c.state != "free":
            return None
        if self.paused:
            return "session paused"
        if c.blocked:
            return "court blocked"
        w = self._window(c, t)
        if w is None:
            return "outside the booking"
        if w[1] - t < self.cutoff_ms:
            return "too close to the end of the booking for a full set"
        if len(self.assignable(t)) < 4:
            return "fewer than four players available"
        return "awaiting organizer approval"

    # ------------------------------------------------------------------ ledger integration
    def _breakpoints(self, a: int, b: int) -> list[int]:
        pts = {a, b}
        for c in self.courts.values():
            for s, e in c.windows:
                for x in (s, e, e - self.cutoff_ms):
                    if a < x < b:
                        pts.add(x)
        return sorted(pts)

    def advance(self, t: int):
        """Integrate both time ledgers from the last event to t. Called before any state change."""
        if self.clock is None:
            self.clock = t
            return
        if t < self.clock:
            raise FairnessError("events must be applied in effective-time order; replay from the earliest affected event instead")
        pts = self._breakpoints(self.clock, t)
        for a, b in zip(pts, pts[1:]):
            mid = (a + b) // 2
            dt = Fraction(b - a, MIN)
            elig = [p for p in self.players.values() if p.status in ELIGIBLE]
            n = len(elig)
            booked = [c for c in self.courts.values() if self.court_booked(c, mid)]
            actionable = 0 if self.paused else sum(1 for c in self.courts.values() if self._in_flight(c) or self.court_can_start(c, mid) or (c.state == "reserved" and self._window(c, mid) is not None and not c.blocked))
            in_flight = sum(1 for c in self.courts.values() if self._in_flight(c))
            if self.paused:
                actionable = in_flight  # physical minutes continue; no new entitlement beyond play in flight
            self.booked_court_ms += len(booked) * (b - a)
            self.usable_court_ms += actionable * (b - a)
            self.occupied_court_ms += in_flight * (b - a)
            if n:
                f_act = Fraction(min(4 * actionable, 4 * (n // 4)), n)
                f_book = Fraction(min(4 * len(booked), 4 * (n // 4)), n)
                for p in elig:
                    p.e_time += f_act * dt
                    p.e_time_booked += f_book * dt
            for m in self.matches.values():
                if m.state == "playing":
                    for pid in m.players:
                        p = self.players[pid]
                        p.actual_min += dt
                        if m.ranked:
                            p.ranked_min += dt
                        else:
                            p.unranked_min += dt
            something_possible = actionable > 0
            for p in self.players.values():
                if p.status in ("waiting", "reserved") and p.wait_since is not None:
                    if something_possible:
                        p.feasible_wait_ms += b - a
                    else:
                        p.tail_wait_ms += b - a
            for c in self.courts.values():
                r = self.idle_reason(c.id, mid) if c.state == "free" and self._window(c, mid) is not None else None
                if r:
                    self.idle_reasons[r] = self.idle_reasons.get(r, 0) + (b - a)
        self.clock = t

    def _event(self, t: int, kind: str, **kw):
        self.advance(t)
        self.log.append({"t": t, "seq": len(self.log) + 1, "kind": kind, **kw})

    # ------------------------------------------------------------------ availability events
    def _begin_wait(self, p: Player, t: int):
        p.status, p.wait_since = "waiting", t

    def _end_wait(self, p: Player, t: int):
        if p.wait_since is not None:
            p.max_wait_ms = max(p.max_wait_ms, t - p.wait_since)
        p.wait_since = None

    def check_in(self, pid: str, t: int):
        """Arrival (or return after leaving): entitlement starts now. Earlier debt is kept; nothing is back-dated."""
        self._event(t, "check_in", player=pid)
        self.add_player(pid)
        p = self.players[pid]
        if p.status in ELIGIBLE:
            return
        self._begin_wait(p, t)

    def rest(self, pid: str, t: int, reason: str = "voluntary rest"):
        """Voluntary rest, or a declined assignment: no new entitlement, wait clock stops, debt is frozen."""
        p = self.players[pid]
        if p.status == "playing":
            raise FairnessError("a playing participant must resolve the match first")
        self._event(t, "rest", player=pid, reason=reason)
        if p.status == "reserved":
            self._cancel_match(self.matches[p.match], t, "player became unavailable")
        self._end_wait(p, t)
        p.status = "resting"
        p.consecutive = 0

    def decline(self, pid: str, t: int):
        """Declining an assignment makes the player unavailable until they say they are ready. It never earns priority."""
        self.rest(pid, t, "declined assignment")
        self.players[pid].status = "unavailable"

    def return_(self, pid: str, t: int):
        p = self.players[pid]
        if p.status not in ("resting", "unavailable"):
            raise FairnessError(f"{pid} is not resting")
        self._event(t, "return", player=pid)
        self._begin_wait(p, t)

    def depart(self, pid: str, t: int):
        p = self.players[pid]
        if p.status == "playing":
            raise FairnessError("a playing participant must resolve the match first")
        self._event(t, "depart", player=pid)
        if p.status == "reserved":
            self._cancel_match(self.matches[p.match], t, "player departed")
        self._end_wait(p, t)
        p.status = "departed"

    def set_planned_departure(self, pid: str, when: int | None, t: int):
        self._event(t, "planned_departure", player=pid, when=when)
        self.players[pid].planned_departure = when

    def no_show(self, pid: str, t: int):
        self._event(t, "no_show", player=pid)
        self.players[pid].status = "no_show"

    # ------------------------------------------------------------------ court events
    def set_windows(self, cid: str, windows: list[tuple[int, int]], t: int, drop: bool = True):
        """Booking change or approved extension. Reservations that no longer fit are cancelled (no debit).

        drop=False is for replaying recorded history, where any cancellation is its own recorded event.
        """
        self._event(t, "court_windows", court=cid, windows=windows)
        c = self.courts.setdefault(cid, Court(cid))
        c.windows = sorted(windows)
        if drop:
            self._drop_impossible(c, t)

    def block_court(self, cid: str, t: int, reason: str):
        self._event(t, "court_blocked", court=cid, reason=reason)
        c = self.courts[cid]
        c.blocked = True
        self._drop_impossible(c, t)

    def _drop_impossible(self, c: Court, t: int):
        if c.state == "reserved":
            w = self._window(c, t)
            if c.blocked or w is None or w[1] - t < self.cutoff_ms:
                self._cancel_match(self.matches[c.match], t, "court no longer available")

    def pause(self, t: int, reason: str):
        self._event(t, "pause", reason=reason)
        self.paused = True

    def resume(self, t: int):
        self._event(t, "resume")
        self.paused = False

    # ------------------------------------------------------------------ eligibility and priority
    def can_finish(self, p: Player, t: int) -> bool:
        return p.planned_departure is None or p.planned_departure - t >= self.cutoff_ms

    def assignable(self, t: int) -> list[str]:
        """Players who may be chosen now: checked in, waiting, not reserved or playing, and able to finish a full set."""
        return sorted(p.id for p in self.players.values() if p.status == "waiting" and self.can_finish(p, t))

    def is_protected(self, p: Player) -> bool:
        return p.skips >= self.p.protected_bypasses

    def wait_ms(self, p: Player, t: int) -> int:
        return 0 if p.wait_since is None else max(0, t - p.wait_since)

    def others_waiting(self) -> bool:
        return sum(1 for p in self.players.values() if p.status == "waiting") > 0

    def fairness_tier(self, pid: str, t: int) -> tuple:
        """Lexicographic fairness vector (docs/11.8). Larger compares as higher priority.

        Two players are fairness-equivalent exactly when their tiers are equal (same buckets), which
        is transitive, unlike a pairwise tolerance. No skill, win or rating field appears here.
        """
        p = self.players[pid]
        prot = self.is_protected(p)
        wb = bucket(Fraction(self.wait_ms(p, t), MIN), self.p.wait_bucket_min)
        opening = self.dispatches == 0
        hist = self.opening_history.get(pid, {})
        return (
            1 if prot else 0,
            p.skips if prot else 0,
            wb if prot else 0,
            -(p.protected_since or 0) if prot else 0,  # older protection first
            1 if p.starts == 0 else 0,
            bucket(p.match_debt(), self.p.match_bucket),
            bucket(p.time_debt(), self.p.time_bucket_min),
            wb,
            -p.consecutive if self.others_waiting() else 0,
            p.incomplete,
            -hist.get("starts_last_openings", 0) if opening else 0,
            hist.get("previous_opening_wait_ms", 0) if opening else 0,
        )

    def _tie(self, pid: str) -> int:
        """Deterministic tie seed from session seed, dispatch number and the stable id (portable hash)."""
        return hash53(f"{self.seed}|{self.dispatches}|{pid}")

    def priority_order(self, t: int) -> list[str]:
        return sorted(self.assignable(t), key=lambda q: (tuple(-x for x in self.fairness_tier(q, t)), self._tie(q), q))

    def select_fair(self, t: int, slots: int | None = None) -> dict:
        """Deterministic fairness-first choice of who plays next (the fallback of docs/12.1, no quality terms).

        Fills as many legal courts as there are complete quartets, taking players strictly in priority
        order. Returns the chosen players, the courts, and protected players left out with the reason.
        """
        courts = self.startable_courts(t)
        order = self.priority_order(t)
        k = min(len(courts), len(order) // 4) if slots is None else min(slots, len(courts), len(order) // 4)
        chosen = order[: 4 * k]
        left = [q for q in order[4 * k :] if self.is_protected(self.players[q])]
        return {
            "courts": courts[:k],
            "players": chosen,
            "groups": [chosen[4 * i : 4 * i + 4] for i in range(k)],
            "protected_unserved": [{"player": q, "reason": "more protected players than places" if k else "no court can legally start a full set"} for q in left],
        }

    # ------------------------------------------------------------------ assignment events
    def confirm(self, mid: str, cid: str, players: tuple[str, ...], t: int, teams=None, ranked: bool = True, force: bool = False):
        """Organizer-approved reservation. Atomic: either all four players and the court are reserved or nothing is.

        force=True records an assignment that actually happened (replay of history, or an approved organizer
        override): the ledger follows the facts and the legality checks are not applied.
        """
        self.advance(t)
        c = self.courts[cid]
        if mid in self.matches:
            raise FairnessError("duplicate match id")
        if not force:
            if len(set(players)) != 4:
                raise FairnessError("a match needs four distinct players")
            if not self.court_can_start(c, t):
                raise FairnessError(f"court {cid} cannot legally start a full set now: {self.idle_reason(cid, t) or c.state}")
            ok = set(self.assignable(t))
            bad = [q for q in players if q not in ok]
            if bad:
                raise FairnessError(f"not assignable: {', '.join(bad)}")
        self._event(t, "confirm", match=mid, court=cid, players=list(players), ranked=ranked)
        self.matches[mid] = MatchRec(mid, cid, tuple(players), teams, ranked, confirmed_at=t)
        c.state, c.match = "reserved", mid
        for q in players:
            p = self.players[q]
            p.status, p.match = "reserved", mid  # still waiting: the wait clock runs until the actual start

    def _cancel_match(self, m: MatchRec, t: int, reason: str):
        m.state, m.ended_at = "canceled", t
        c = self.courts[m.court]
        c.state, c.match = "free", None
        for q in m.players:
            p = self.players[q]
            if p.status == "reserved":
                p.status, p.match = "waiting", None  # back in the queue; wait spell continues; no debit
        self.log.append({"t": t, "seq": len(self.log) + 1, "kind": "canceled", "match": m.id, "reason": reason})

    def cancel(self, mid: str, t: int, reason: str = "canceled before start"):
        self.advance(t)
        m = self.matches[mid]
        if m.state != "confirmed":
            raise FairnessError("only a confirmed reservation can be canceled")
        self._cancel_match(m, t, reason)

    def expire_grace(self, t: int) -> list[str]:
        """Reservations not started within the grace window are released. The organizer must approve what follows."""
        self.advance(t)
        out = []
        for m in list(self.matches.values()):
            if m.state == "confirmed" and t - m.confirmed_at >= self.p.assignment_grace_min * MIN:
                self._cancel_match(m, t, "grace window expired")
                out.append(m.id)
        return out

    def start(self, mids: list[str], t: int, force: bool = False):
        """Actual start of one or more matches at the same instant: one dispatch.

        Debits happen here and only here. Each eligible player accrues 4k/N_e expected starts for the k
        ranked starts; starters get +1. Bypass counts rise once per dispatch for waiting players who
        could feasibly have been included.
        """
        self.advance(t)
        ms = [self.matches[i] for i in mids]
        for m in ms:
            if m.state != "confirmed":
                raise FairnessError(f"match {m.id} is not a confirmed reservation")
            w = self._window(self.courts[m.court], t)
            if not force and (w is None or self.courts[m.court].blocked or self.paused):
                raise FairnessError(f"court {m.court} cannot be used now")
        ranked = [m for m in ms if m.ranked]
        elig = [p for p in self.players.values() if p.status in ELIGIBLE]
        feasible_bystanders = [p for p in self.players.values() if p.status == "waiting" and self.can_finish(p, t)] if ranked else []
        self._event(t, "start", matches=list(mids), ranked_starts=len(ranked), eligible=len(elig))
        if ranked and elig:
            share = Fraction(4 * len(ranked), len(elig))
            for p in elig:
                p.e_starts += share
        for m in ms:
            m.state, m.started_at = "playing", t
            c = self.courts[m.court]
            c.state = "occupied"
            for q in m.players:
                p = self.players[q]
                self._end_wait(p, t)
                p.status = "playing"
                if m.ranked:
                    p.starts += 1
                    p.consecutive += 1
                    p.skips, p.protected_since = 0, None  # served
        if ranked:
            self.dispatches += 1
            for p in feasible_bystanders:
                p.skips += 1
                p.consecutive = 0
                if p.skips >= self.p.protected_bypasses and p.protected_since is None:
                    p.protected_since = t

    def relocate(self, mid: str, cid: str, t: int):
        """A match in play moves to another court with the same players: one match, play continues (docs/15)."""
        self.advance(t)
        m = self.matches[mid]
        if m.state != "playing":
            raise FairnessError("only a match in play can be relocated")
        dest = self.courts[cid]
        if dest.state != "free":
            raise FairnessError(f"court {cid} is in use")
        self._event(t, "relocate", match=mid, court=cid)
        old = self.courts[m.court]
        old.state, old.match = "free", None
        dest.state, dest.match = "occupied", mid
        m.court = cid

    def finish(self, mid: str, t: int, completed: bool = True, winners: tuple[str, str] | None = None, reason: str = ""):
        """End of play at the actual end time (not the time the score was entered).

        completed=False is an abandoned or cut-off set: the start already consumed the opportunity, the
        minutes count, there is no result.
        """
        self.advance(t)
        m = self.matches[mid]
        if m.state != "playing":
            raise FairnessError("only a match in play can finish")
        self._event(t, "finish", match=mid, completed=completed, reason=reason)
        m.state, m.ended_at = ("finalized" if completed else "abandoned"), t
        c = self.courts[m.court]
        c.state, c.match = "free", None
        for q in m.players:
            p = self.players[q]
            p.match = None
            p.released_at = t
            if m.ranked:
                if completed:
                    p.completed += 1
                    if m.teams and winners:
                        team = m.teams[0] if q in m.teams[0] else m.teams[1]
                        p.last_ranked_partner = next(x for x in team if x != q)
                        p.last_ranked_won = q in winners
                else:
                    p.incomplete += 1
            self._begin_wait(p, t)

    # ------------------------------------------------------------------ report
    def report(self, t: int) -> dict:
        self.advance(t)
        rows = []
        for p in sorted(self.players.values(), key=lambda x: x.id):
            rows.append(
                {
                    "player": p.id,
                    "status": p.status,
                    "expected_min": p.e_time,
                    "expected_min_booked": p.e_time_booked,
                    "actual_min": p.actual_min,
                    "time_debt": p.time_debt(),
                    "expected_starts": p.e_starts,
                    "starts": p.starts,
                    "match_debt": p.match_debt(),
                    "completed": p.completed,
                    "incomplete": p.incomplete,
                    "max_wait_min": Fraction(max(p.max_wait_ms, self.wait_ms(p, t)), MIN),
                    "feasible_wait_min": Fraction(p.feasible_wait_ms, MIN),
                    "tail_wait_min": Fraction(p.tail_wait_ms, MIN),
                    "skips": p.skips,
                    "protected": self.is_protected(p),
                }
            )
        return {
            "players": rows,
            "booked_utilization": Fraction(self.occupied_court_ms, self.booked_court_ms) if self.booked_court_ms else None,
            "usable_utilization": Fraction(self.occupied_court_ms, self.usable_court_ms) if self.usable_court_ms else None,
            "idle_reasons_min": {k: Fraction(v, MIN) for k, v in sorted(self.idle_reasons.items())},
            "dispatches": self.dispatches,
        }


def replay(events: list[tuple], params: Params = Params(), **kw) -> Session:
    """Rebuild a session from events sorted by (effective time, sequence). Used after a back-dated correction:
    the ledger is recomputed from the earliest affected event; assignments that actually happened are not changed."""
    s = Session(params, **kw)
    for ev in sorted(events, key=lambda e: (e[0], e[1])):
        _, _, name, args = ev
        getattr(s, name)(*args)
    return s
