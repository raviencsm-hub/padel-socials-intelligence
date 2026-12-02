"""Adaptive Matchmaking Engine: standalone reference (docs/03, docs/11 sections 11.5, 11.6, 11.8, docs/12.1).

Fairness comes from the Fair Rotation Engine and is never traded for match quality or rating.

What is decided here, in strict lexicographic order (docs/11.8):
  1. protected players are served first                      } fixed by the fairness tiers:
  2. as many legal courts start as there are full quartets   } every admissible solution takes all
  3. the best possible fairness-tier counts, tier by tier    } players above the boundary tier
  4. fewest immediate repeats of a winning partnership (zero when feasible)
  5. most winner continuation, only among fairness-equivalent players and only for players the
     triggering court just released
  6. fewest immediate repeats of a losing partnership
  7. highest total match quality
  8. a seeded, stable tie-break

Objectives 1-3 are exact in every mode: the players in tiers above the boundary are mandatory and
the remaining places can only be filled from the single boundary tier, whose members are
fairness-equivalent. Only the choice inside that tier, the grouping into quartets, the pairing and the
sides are searched for objectives 4-8.

Match quality (docs/11.6), every term in [0, 1]:
    Q = .30 B + .25 S + .20 K + .10 P + .10 I + .05 V
    B  uncertainty-aware balance  1 - 2 E_d[ |Qset(d) - 1/2| ],  d ~ Normal(mean, v' Sigma v),
       Qset already integrates the match shock
    S  skill compatibility        exp(-(max x - min x) / s0)
    K  challenge progression      mean_i exp(-| mean_{j != i} x_j - SCI_i | / k0)
    P  partner novelty            mean over the two pairs exp(-r_ij / p0),  r = sum 2^(-age_days / half_life)
    I  information gain           min(1, G / G_ref),  G = 1/2 log(1 + I_F(d) v' Sigma v)
    V  variety                    (O + Side) / 2: opponent novelty and side compatibility

No predicted probability is returned for public display; proposals carry them for the organizer and
for the frozen pre-match record only.
"""
from __future__ import annotations

import itertools
import time
from dataclasses import dataclass, field
from math import exp, log, sqrt

import numpy as np

from .det import Rng, hash53
from .fre import MIN, Session
from .likelihood import LEGAL_SCORES, gauss_hermite, match_loglik, set_win_probability

VERSION = "ame-ref-2.0-candidate.1"


@dataclass(frozen=True)
class Params:
    compatibility_scale: float = 0.50
    challenge_scale: float = 0.40
    partner_half_life_days: float = 28.0
    partner_scale: float = 2.0
    opponent_scale: float = 4.0
    info_ref: float = 0.25
    weights: tuple = (0.30, 0.25, 0.20, 0.10, 0.10, 0.05)  # B S K P I V
    sigma_match: float = 0.25
    solver_budget_ms: int = 1500
    proposal_ttl_sec: int = 30
    exhaustive_limit: int = 400_000  # assignments evaluated exactly before the bounded search is used
    restarts: int = 24  # seeded restarts of the bounded search
    quadrature_order: int = 24


@dataclass
class Skills:
    """Proposal-time skill snapshot. With no published or live estimate everyone is 0 with the entry prior."""

    x: dict = field(default_factory=dict)  # live latent estimate
    sci: dict = field(default_factory=dict)  # session challenge index (latent)
    cov: dict = field(default_factory=dict)  # {(i, j): covariance}, i <= j; missing pairs are 0
    default_var: float = 0.25  # sigma0^2 for players with no estimate
    valid_cov: bool = True
    version: str = "none"

    def xi(self, p):
        return self.x.get(p, 0.0)

    def scii(self, p):
        return self.sci.get(p, self.xi(p))

    def contrast_var(self, ta, tb):
        ps = [(ta[0], 1.0), (ta[1], 1.0), (tb[0], -1.0), (tb[1], -1.0)]
        v = 0.0
        for (i, si), (j, sj) in itertools.product(ps, ps):
            if i == j:
                v += self.cov.get((i, i), self.default_var)
            else:
                v += si * sj * self.cov.get((min(i, j), max(i, j)), 0.0)
        return max(v, 0.0)


@dataclass
class History:
    """Past ranked partnerships and oppositions, as (player, player) -> list of ages in days. Past data only."""

    partners: dict = field(default_factory=dict)
    opponents: dict = field(default_factory=dict)
    side_pref: dict = field(default_factory=dict)  # player -> ("left" | "right" | "either", mandatory: bool)

    @staticmethod
    def _key(a, b):
        return (a, b) if a <= b else (b, a)

    def r(self, table, a, b, half_life):
        return sum(2.0 ** (-age / half_life) for age in table.get(self._key(a, b), ()))


# ---------------------------------------------------------------- tabulated likelihood quantities
class _Tables:
    def __init__(self, sigma_match: float, order: int):
        self.grid = np.linspace(-10.0, 10.0, 4001)
        self.qset = np.array([set_win_probability(d, 0.0, sigma_match) for d in self.grid])
        fisher = np.zeros_like(self.grid)
        for a, b in LEGAL_SCORES:  # I_F(d) = sum_s L_s(d) * (d log L_s / dd)^2
            ll, d1, _ = match_loglik(self.grid, np.full_like(self.grid, a), np.full_like(self.grid, b), sigma_match, order)
            fisher += np.exp(ll) * d1 * d1
        self.fisher = fisher

    def q(self, d):
        return np.interp(d, self.grid, self.qset)

    def info(self, d):
        return float(np.interp(d, self.grid, self.fisher))


_TABLES: dict = {}


def tables(p: Params) -> _Tables:
    key = (p.sigma_match, p.quadrature_order)
    if key not in _TABLES:
        _TABLES[key] = _Tables(*key)
    return _TABLES[key]


# ---------------------------------------------------------------- quality of one match
def side_score(team, hist: History):
    """Best side assignment for a pair. Returns None when both assignments break a mandatory requirement."""
    best = None
    for left, right in ((team[0], team[1]), (team[1], team[0])):
        total, ok = 0.0, True
        for player, side in ((left, "left"), (right, "right")):
            pref, mandatory = hist.side_pref.get(player, ("either", False))
            if pref in ("either", side):
                total += 1.0
            elif mandatory:
                ok = False
            else:
                total += 0.5
        if ok and (best is None or total > best[0]):
            best = (total, {left: "left", right: "right"})
    return best


def match_quality(ta, tb, skills: Skills, hist: History, p: Params = Params()):
    """Quality terms for team ta against team tb. Returns None when a hard side requirement cannot be met."""
    sa, sb = side_score(ta, hist), side_score(tb, hist)
    if sa is None or sb is None:
        return None
    T = tables(p)
    four = [*ta, *tb]
    x = {q: skills.xi(q) for q in four}
    d = x[ta[0]] + x[ta[1]] - x[tb[0]] - x[tb[1]]
    var = skills.contrast_var(ta, tb) if skills.valid_cov else 0.0
    if var > 0:
        z, lw = gauss_hermite(p.quadrature_order)
        B = 1.0 - 2.0 * float((np.exp(lw) * np.abs(T.q(d + sqrt(2.0 * var) * z) - 0.5)).sum())
    else:
        B = 1.0 - 2.0 * abs(float(T.q(d)) - 0.5)
    S = exp(-(max(x.values()) - min(x.values())) / p.compatibility_scale)
    K = sum(exp(-abs(sum(x[j] for j in four if j != i) / 3.0 - skills.scii(i)) / p.challenge_scale) for i in four) / 4.0
    P = sum(exp(-hist.r(hist.partners, t[0], t[1], p.partner_half_life_days) / p.partner_scale) for t in (ta, tb)) / 2.0
    O = sum(exp(-hist.r(hist.opponents, i, j, p.partner_half_life_days) / p.opponent_scale) for i in ta for j in tb) / 4.0
    side = (sa[0] + sb[0]) / 4.0
    V = (O + side) / 2.0
    if skills.valid_cov:
        G = 0.5 * log(1.0 + T.info(d) * var)
        I = min(1.0, G / p.info_ref)
    else:
        I = 0.0  # no valid covariance: information gain is unavailable, never invented
    w = p.weights
    terms = {"B": B, "S": S, "K": K, "P": P, "I": I, "V": V}
    q = w[0] * B + w[1] * S + w[2] * K + w[3] * P + w[4] * I + w[5] * V
    return {"Q": q, "terms": terms, "d": d, "d_var": var, "set_win_a": set_win_probability(d, var, p.sigma_match), "sides": {**sa[1], **sb[1]}, "info_available": skills.valid_cov}


PAIRINGS = (((0, 1), (2, 3)), ((0, 2), (1, 3)), ((0, 3), (1, 2)))


def _repeat(sess: Session, a: str, b: str, won: bool) -> bool:
    """a and b were partners in the last ranked match of both, with the given result, and neither has played ranked since."""
    pa, pb = sess.players[a], sess.players[b]
    return pa.last_ranked_partner == b and pb.last_ranked_partner == a and pa.last_ranked_won is won and pb.last_ranked_won is won


@dataclass
class Assignment:
    court: str
    team_a: tuple
    team_b: tuple
    quality: dict


@dataclass
class Proposal:
    version: str
    input_version: int  # session event count the proposal was computed on
    at: int
    expires_at: int
    assignments: list
    objective: tuple
    exact: bool
    approximate_reason: str | None
    mandatory: list
    boundary_tier_pool: list
    fairness: dict
    relaxations: list
    waiting_reason: str | None
    protected_unserved: list
    alternatives: list
    explanation: list
    skill_version: str
    evaluated: int
    elapsed_ms: float


class StaleProposal(Exception):
    pass


def _tie(seed: str, groups) -> int:
    canon = "|".join(sorted(",".join(sorted([*a, "/", *b])) for a, b in groups))
    return hash53(f"{seed}#{canon}")


def propose(sess: Session, t: int, skills: Skills | None = None, hist: History | None = None, p: Params = Params(), exhaustive: bool | None = None) -> Proposal:
    """Joint proposal for every court that can legally start now. Previewing changes nothing in the session."""
    t0 = time.perf_counter()
    skills, hist = skills or Skills(), hist or History()
    sess.advance(t)
    courts = sess.startable_courts(t)
    order = sess.priority_order(t)
    tiers = {q: sess.fairness_tier(q, t) for q in order}
    k = min(len(courts), len(order) // 4)
    base = dict(version=VERSION, input_version=len(sess.log), at=t, expires_at=t + p.proposal_ttl_sec * 1000, fairness={q: tiers[q] for q in order}, skill_version=skills.version)
    if k == 0:
        reason = "no court can legally start a full set" if not courts else f"only {len(order)} player(s) available; a set needs four"
        prot = [{"player": q, "reason": reason} for q in order if sess.is_protected(sess.players[q])]
        return Proposal(**base, assignments=[], objective=(), exact=True, approximate_reason=None, mandatory=[], boundary_tier_pool=[], relaxations=[], waiting_reason=reason, protected_unserved=prot, alternatives=[], explanation=[reason], evaluated=0, elapsed_ms=0.0)

    need = 4 * k
    boundary = tiers[order[need - 1]]
    mandatory = [q for q in order if tiers[q] > boundary]
    pool = [q for q in order if tiers[q] == boundary]
    r = need - len(mandatory)
    just_released_winner = {q for q in pool if sess.players[q].released_at == t and sess.players[q].last_ranked_won}

    cache: dict = {}

    def best_pairing(four):
        """For a quartet: the admissible pairings as (win_repeats, lose_repeats, -Q, teams, quality), best first."""
        key = tuple(sorted(four))
        if key not in cache:
            opts = []
            for (i, j), (m, n) in PAIRINGS:
                ta, tb = (key[i], key[j]), (key[m], key[n])
                q = match_quality(ta, tb, skills, hist, p)
                if q is None:
                    continue  # hard side requirement: never relaxed
                wr = sum(_repeat(sess, *pair, True) for pair in (ta, tb))
                lr = sum(_repeat(sess, *pair, False) for pair in (ta, tb))
                opts.append((wr, lr, -round(q["Q"], 9), ta, tb, q))  # 9 dp: a symmetric tie must not hang on the last bit
            opts.sort(key=lambda o: (o[0], o[1], o[2], o[3], o[4]))
            cache[key] = opts
        return cache[key]

    def evaluate(groups):
        """Objective vector for a set of quartets, with the best lexicographic pairing choice per quartet.

        Winning-partner repeats come first across the whole assignment, then continuation (a property of
        who was selected), then losing repeats, then quality. Because a quartet's pairing does not
        affect any other quartet, choosing per quartet by (win, lose, -Q) is jointly optimal.
        """
        chosen, wr, lr, q = [], 0, 0, 0.0
        for g in groups:
            opts = best_pairing(g)
            if not opts:
                return None
            o = opts[0]
            wr, lr, q = wr + o[0], lr + o[1], q - o[2]
            chosen.append(o)
        cont = sum(1 for g in groups for x in g if x in just_released_winner)
        teams = [(o[3], o[4]) for o in chosen]
        return (-wr, cont, -lr, round(q, 9), -_tie(sess.seed + str(sess.dispatches), teams)), chosen

    def partitions(players):
        players = sorted(players)
        if not players:
            yield []
            return
        first, rest = players[0], players[1:]
        for trio in itertools.combinations(rest, 3):
            remaining = [x for x in rest if x not in trio]
            for tail in partitions(remaining):
                yield [(first, *trio), *tail]

    def count_partitions(n):
        c, m = 1, n
        while m > 0:
            c *= (m - 1) * (m - 2) * (m - 3) // 6
            m -= 4
        return c

    from math import comb

    total = comb(len(pool), r) * count_partitions(need)
    exact = exhaustive if exhaustive is not None else total <= p.exhaustive_limit
    evaluated, best, runners = 0, None, []
    deadline = t0 + p.solver_budget_ms / 1000.0
    approx_reason = None

    def consider(groups):
        nonlocal best, evaluated
        evaluated += 1
        res = evaluate(groups)
        if res is None:
            return False
        obj, chosen = res
        if best is None or obj > best[0]:
            if best is not None:
                runners.append(best)
            best = (obj, chosen, groups)
            return True
        runners.append((obj, chosen, groups))
        if len(runners) > 60:
            runners.sort(key=lambda z: z[0], reverse=True)
            del runners[20:]
        return False

    timed_out = False
    if exact:
        for extra in itertools.combinations(pool, r):
            for groups in partitions([*mandatory, *extra]):
                consider(groups)
                if evaluated % 256 == 0 and time.perf_counter() >= deadline:
                    timed_out = True
                    break
            if timed_out:
                break
        if timed_out:  # the budget applies to the exhaustive pass too: keep the best found and say so
            exact = False
            approx_reason = f"exhaustive search stopped at the {p.solver_budget_ms} ms budget after {evaluated} of {total} assignments"
    if not exact and not timed_out:
        # Bounded search. Start from the fairness-first choice (winners released by the triggering court
        # preferred inside the boundary tier), then improve by exchanges that keep objectives 1-3 fixed.
        approx_reason = f"{total} candidate assignments exceed the exhaustive limit of {p.exhaustive_limit}; bounded exchange search used"
        def climb():
            """First-improvement exchange search from the current best, until no exchange improves it."""
            improved = True
            while improved and time.perf_counter() < deadline:
                improved = False
                cur = [list(g) for g in best[2]]
                out_pool = [q for q in pool if all(q not in g for g in cur)]
                moves = [("swap", gi, a, gj, b) for gi, gj in itertools.combinations(range(k), 2) for a in range(4) for b in range(4)]
                moves += [("in", gi, a, q, None) for gi in range(k) for a in range(4) if cur[gi][a] in pool for q in out_pool]
                for mv in moves:
                    if time.perf_counter() >= deadline:
                        return
                    trial = [list(g) for g in cur]
                    if mv[0] == "swap":
                        _, gi, a, gj, b = mv
                        trial[gi][a], trial[gj][b] = trial[gj][b], trial[gi][a]
                    else:
                        _, gi, a, q, _ = mv
                        trial[gi][a] = q
                    if consider([tuple(g) for g in trial]):
                        improved = True
                        break

        pick = sorted(pool, key=lambda q: (q not in just_released_winner, order.index(q)))[:r]
        sel = [*mandatory, *pick]
        consider([tuple(sel[4 * i : 4 * i + 4]) for i in range(k)])
        climb()
        # Seeded restarts: other groupings and other boundary-tier choices, each climbed, best kept.
        rng = Rng(_tie(sess.seed + str(sess.dispatches), [(tuple(mandatory), tuple(pool))]))
        overall = best
        for _ in range(p.restarts):
            if time.perf_counter() >= deadline:
                approx_reason += "; time budget reached"
                break
            extra = rng.sample(pool, r)
            sel = [*mandatory, *extra]
            rng.shuffle(sel)
            best = None
            consider([tuple(sel[4 * i : 4 * i + 4]) for i in range(k)])
            if best is None:
                best = overall
                continue
            climb()
            if best[0] > overall[0]:
                overall = best
            best = overall

    if best is None:
        reason = "no pairing satisfies the mandatory side requirements"
        return Proposal(**base, assignments=[], objective=(), exact=exact, approximate_reason=approx_reason, mandatory=mandatory, boundary_tier_pool=pool, relaxations=[], waiting_reason=reason, protected_unserved=[], alternatives=[], explanation=[reason], evaluated=evaluated, elapsed_ms=(time.perf_counter() - t0) * 1000)

    obj, chosen, groups = best
    # courts are interchangeable: a seeded order, so no quartet is entitled to a particular court
    court_order = sorted(courts[:k], key=lambda c: (hash53(f"{sess.seed}|{sess.dispatches}|{c}"), c))
    assignments = [Assignment(court_order[i], o[3], o[4], o[5]) for i, o in enumerate(chosen)]
    relax = []
    for o in chosen:
        for pair in (o[3], o[4]):
            if _repeat(sess, *pair, True):
                relax.append({"type": "winning_pair_not_split", "pair": list(pair), "reason": "no admissible assignment at this fairness splits them", "requires_organizer_approval": True})
    selected = {x for g in groups for x in g}
    prot_left = [{"player": q, "reason": "more protected players than places"} for q in order if q not in selected and sess.is_protected(sess.players[q])]
    alts = []
    seen = {tuple(sorted((o[3], o[4]) for o in chosen))}
    for a_obj, a_chosen, _ in sorted(runners, key=lambda z: z[0], reverse=True):
        key = tuple(sorted((o[3], o[4]) for o in a_chosen))
        if key in seen:
            continue
        seen.add(key)
        alts.append({"objective": a_obj, "matches": [{"team_a": o[3], "team_b": o[4], "Q": o[5]["Q"]} for o in a_chosen]})
        if len(alts) == 2:
            break
    expl = []
    for q in sorted(selected, key=order.index):
        pl = sess.players[q]
        if sess.is_protected(pl):
            expl.append(f"{q}: protected after {pl.skips} missed turns")
        elif pl.starts == 0:
            expl.append(f"{q}: waiting for a first match")
    if obj[0] == 0:
        expl.append("no winning pair plays together again")
    if obj[1] > 0:
        expl.append(f"{obj[1]} winner(s) continue, at equal fairness only")
    return Proposal(**base, assignments=assignments, objective=obj, exact=exact, approximate_reason=approx_reason, mandatory=mandatory, boundary_tier_pool=pool, relaxations=relax, waiting_reason=None, protected_unserved=prot_left, alternatives=alts, explanation=expl, evaluated=evaluated, elapsed_ms=(time.perf_counter() - t0) * 1000)


def fallback(sess: Session, t: int, skills: Skills | None = None, p: Params = Params()) -> Proposal:
    """Deterministic fairness-first fallback (docs/03 AME-006, docs/12.1), for use when the optimiser is unavailable.

    Players strictly in priority order, four per legal court; for each quartet the pairing that splits
    winning partners, then losing partners, then is most even on the last valid official skill.
    """
    skills = skills or Skills()
    sess.advance(t)
    pick = sess.select_fair(t)
    order = sess.priority_order(t)
    assignments, relax = [], []
    for court, four in zip(pick["courts"], pick["groups"]):
        four = sorted(four)
        opts = []
        for (i, j), (m, n) in PAIRINGS:
            ta, tb = (four[i], four[j]), (four[m], four[n])
            wr = sum(_repeat(sess, *pair, True) for pair in (ta, tb))
            lr = sum(_repeat(sess, *pair, False) for pair in (ta, tb))
            gap = abs(skills.xi(ta[0]) + skills.xi(ta[1]) - skills.xi(tb[0]) - skills.xi(tb[1]))
            opts.append((wr, lr, round(gap, 12), ta, tb))
        wr, lr, _, ta, tb = min(opts)
        if wr:
            relax.append({"type": "winning_pair_not_split", "pair": list(ta if _repeat(sess, *ta, True) else tb), "requires_organizer_approval": True})
        assignments.append(Assignment(court, ta, tb, {"Q": None, "terms": None}))
    return Proposal(version=VERSION + "+fallback", input_version=len(sess.log), at=t, expires_at=t + p.proposal_ttl_sec * 1000, assignments=assignments, objective=(), exact=False, approximate_reason="deterministic fairness-first fallback", mandatory=pick["players"], boundary_tier_pool=[], fairness={q: sess.fairness_tier(q, t) for q in order}, relaxations=relax, waiting_reason=None if assignments else "no feasible quartet", protected_unserved=pick["protected_unserved"], alternatives=[], explanation=["fallback: fairness order, winners split"], skill_version=skills.version, evaluated=len(assignments) * 3, elapsed_ms=0.0)


def approve(sess: Session, prop: Proposal, t: int, match_ids: list[str]) -> list[str]:
    """Organizer approval: revalidates and reserves the whole batch atomically, or nothing (docs/12.1).

    A proposal is stale when any event has been recorded since it was computed, or its time has run out.
    """
    if len(sess.log) != prop.input_version:
        raise StaleProposal("the session changed after this proposal was made; refresh")
    if t > prop.expires_at:
        raise StaleProposal("the proposal expired; refresh")
    ok = set(sess.assignable(t))
    legal = set(sess.startable_courts(t))
    for a in prop.assignments:  # validate everything before reserving anything
        if a.court not in legal or any(q not in ok for q in (*a.team_a, *a.team_b)):
            raise StaleProposal("a court or player in this proposal is no longer available; refresh")
    for a, mid in zip(prop.assignments, match_ids):
        sess.confirm(mid, a.court, (*a.team_a, *a.team_b), t, teams=(a.team_a, a.team_b))
    return match_ids


def freeze_prediction(prop: Proposal, a: Assignment) -> dict:
    """Immutable pre-match record stored at the actual start (docs/16). Never recomputed with later data."""
    q = a.quality
    return {
        "ame_version": prop.version,
        "skill_version": prop.skill_version,
        "proposal_input_version": prop.input_version,
        "team_a": list(a.team_a),
        "team_b": list(a.team_b),
        "contrast_mean": q.get("d"),
        "contrast_var": q.get("d_var"),
        "set_win_a": q.get("set_win_a"),
        "quality": q.get("Q"),
        "terms": q.get("terms"),
        "info_available": q.get("info_available"),
        "fairness_objective": list(prop.objective),
        "relaxations": prop.relaxations,
        "public": False,  # predicted probabilities are not shown publicly before play (docs/03 AME-005)
    }
