"""Adaptive Competitive Rating: standalone reference fit (docs/02, docs/11 sections 11.1-11.5).

Candidate model, shadow only. Nothing in this module publishes a rating.

Model
-----
Each player i has a latent skill state x[i, t] at every week t in which they have evidence, at their
entry week, and at the as-of (publication) week. Public rating R = exp(x_hat).

    entry prior      x[i, w_i]           ~ Normal(0, sigma0^2)
    random walk      x[i, t] | x[i, s]   ~ Normal(x[i, s], tau^2 * (t - s))   for successive state weeks s < t
    evidence         each valid ranked set once, through the marginal score likelihood L_m(d_m),
                     d_m = x[A] + x[B] - x[C] - x[D] at the match week

The estimate is the mode of the posterior, i.e. the minimiser of

    J(x) = - sum_m log L_m(d_m) + sum_i x[i, w_i]^2 / (2 sigma0^2)
           + sum_{i, successive s<t} (x[i, t] - x[i, s])^2 / (2 tau^2 (t - s))

found by damped Newton with the exact Hessian. Covariance is the Laplace approximation H^-1 at the
mode, reported only when H is positive definite and well conditioned.

States are kept only where needed. Dropping intermediate weeks with no evidence is exact: the random
walk between two kept weeks marginalises to Normal(x_s, tau^2 * gap), which is the term used.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from math import exp, sqrt

import numpy as np

from .likelihood import is_legal, legacy_tempered, match_loglik, set_win_probability

MODEL_VERSION = "acr-ref-2.0-candidate.1"


@dataclass(frozen=True)
class Config:
    sigma0: float = 0.50
    tau: float = 0.05
    sigma_match: float = 0.25
    quadrature_order: int = 24
    gradient_tol: float = 1e-5  # registry acceptance tolerance (infinity norm)
    solver_tol: float = 1e-9  # the reference iterates well past the acceptance tolerance
    max_iterations: int = 200
    max_condition: float = 1e10
    min_established_matches: int = 25
    min_developing_matches: int = 10
    min_established_partners: int = 5
    min_established_opponents: int = 8
    established_sigma_max: float = 0.25
    static: bool = False  # comparator: one state per player, no random walk
    legacy_lambda: float | None = None  # comparator: V1 tempered independent-game objective

    def hash(self) -> str:
        return hashlib.sha256(json.dumps(asdict(self), sort_keys=True).encode()).hexdigest()[:16]


@dataclass(frozen=True)
class Match:
    id: str
    week: int
    team_a: tuple[str, str]
    team_b: tuple[str, str]
    games_a: int
    games_b: int
    revision: int = 1


class InputError(ValueError):
    pass


def canonicalize(matches: list[Match]) -> list[Match]:
    """Validate and sort evidence deterministically. Each match id may appear once (its current revision)."""
    seen: set[str] = set()
    for m in matches:
        if m.id in seen:
            raise InputError(f"duplicate match id {m.id}: a corrected result replaces the evidence, it is not added")
        seen.add(m.id)
        players = [*m.team_a, *m.team_b]
        if len(set(players)) != 4:
            raise InputError(f"match {m.id} does not have four distinct players")
        if not is_legal(m.games_a, m.games_b):
            raise InputError(f"match {m.id} has an illegal set score {m.games_a}-{m.games_b}")
    return sorted(matches, key=lambda m: (m.week, m.id, m.revision))


def input_checksum(matches: list[Match], entry_weeks: dict[str, int], as_of_week: int) -> str:
    payload = {
        "matches": [[m.id, m.revision, m.week, sorted(m.team_a), sorted(m.team_b), m.games_a, m.games_b, list(m.team_a), list(m.team_b)] for m in matches],
        "entry": sorted(entry_weeks.items()),
        "as_of": as_of_week,
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


@dataclass
class PlayerEstimate:
    player: str
    x: float  # latent skill at the as-of week (MAP)
    rating: float  # exp(x), unrounded
    sigma: float | None  # Laplace marginal SD; None when the covariance is not valid
    interval: tuple[float, float] | None  # approximate 95% interval on the rating scale
    sets: int
    partners: int
    opponents: int
    component: int | None  # None for a player with no evidence
    weak_contrast: bool  # cannot be separated from another player by the evidence (e.g. partners never split)
    status: str  # provisional | developing | established
    status_reasons: list[str]
    history: list[tuple[int, float]]  # (week, x) for every state of this player


@dataclass
class FitResult:
    model_version: str
    config_hash: str
    input_checksum: str
    as_of_week: int
    players: dict[str, PlayerEstimate]
    converged: bool
    covariance_valid: bool
    diagnostics: dict
    components: list[list[str]]
    comparable_globally: bool  # False when more than one connected component has evidence
    _index: dict = field(default_factory=dict, repr=False)
    _x: np.ndarray | None = field(default=None, repr=False)
    _cov: np.ndarray | None = field(default=None, repr=False)

    def state(self, player: str, week: int | None = None) -> float:
        """Fitted skill of a player at a week (latest state at or before it). Unknown or pre-entry: 0."""
        weeks = sorted(w for (p, w) in self._index if p == player)
        if not weeks:
            return 0.0
        wk = self.as_of_week if week is None else week
        usable = [w for w in weeks if w <= wk]
        return float(self._x[self._index[(player, usable[-1])]]) if usable else 0.0

    def contrast(self, team_a: tuple[str, str], team_b: tuple[str, str]) -> tuple[float, float | None]:
        """Mean and variance of d = x_A + x_B - x_C - x_D at the as-of states."""
        v = np.zeros(len(self._x))
        mean = 0.0
        extra_var = 0.0  # players with no state: independent prior, mean 0
        for sign, team in ((1.0, team_a), (-1.0, team_b)):
            for p in team:
                key = (p, self.as_of_week)
                if key in self._index:
                    v[self._index[key]] += sign
                    mean += sign * self._x[self._index[key]]
                else:
                    extra_var += self.diagnostics["sigma0"] ** 2
        if self._cov is None:
            return float(mean), None
        return float(mean), float(v @ self._cov @ v + extra_var)

    def predict_set_win(self, team_a: tuple[str, str], team_b: tuple[str, str], cfg: Config) -> float:
        """Posterior-predictive probability Team A wins the set. Falls back to the point estimate if covariance is invalid."""
        mean, var = self.contrast(team_a, team_b)
        return set_win_probability(mean, var or 0.0, cfg.sigma_match)


def _components(players: list[str], matches: list[Match]) -> dict[str, int]:
    parent = {p: p for p in players}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for m in matches:
        ps = [*m.team_a, *m.team_b]
        for p in ps[1:]:
            ra, rb = find(ps[0]), find(p)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)
    roots = sorted({find(p) for p in players if any(p in (*m.team_a, *m.team_b) for m in matches)})
    label = {r: i for i, r in enumerate(roots)}
    return {p: label[find(p)] for p in players if find(p) in label}


def _weak_contrasts(players: list[str], matches: list[Match], comp: dict[str, int]) -> set[str]:
    """Players the evidence cannot separate from someone else.

    Within a component the team contrasts v_m span at most n - 1 directions (a common shift never
    changes any d). Any further null direction of the contrast matrix means some difference between
    players is informed by the prior alone, for example two partners who have never been split.
    """
    weak: set[str] = set()
    for c in sorted(set(comp.values())):
        ps = sorted(p for p in players if comp.get(p) == c)
        col = {p: i for i, p in enumerate(ps)}
        rows = []
        for m in matches:
            if comp.get(m.team_a[0]) != c:
                continue
            r = np.zeros(len(ps))
            for p in m.team_a:
                r[col[p]] += 1
            for p in m.team_b:
                r[col[p]] -= 1
            rows.append(r)
        V = np.array(rows)
        _, s, vt = np.linalg.svd(V, full_matrices=True)
        rank = int((s > 1e-9 * max(1.0, s.max())).sum())
        null = vt[rank:]  # includes the common shift
        if len(null) <= 1:
            continue
        ones = np.ones(len(ps)) / sqrt(len(ps))
        for vec in null:
            resid = vec - (vec @ ones) * ones
            if np.linalg.norm(resid) > 1e-7:
                for i, p in enumerate(ps):
                    if abs(resid[i]) > 1e-7:
                        weak.add(p)
    return weak


def fit(matches: list[Match], as_of_week: int, cfg: Config = Config(), entry_weeks: dict[str, int] | None = None, x0: dict | None = None) -> FitResult:
    """Fit the full history as of a week. Uses only matches with week <= as_of_week (no future evidence)."""
    entry_weeks = dict(entry_weeks or {})
    ms = [m for m in canonicalize(matches) if m.week <= as_of_week]
    players = sorted({p for m in ms for p in (*m.team_a, *m.team_b)} | {p for p, w in entry_weeks.items() if w <= as_of_week})
    first_match = {}
    for m in ms:
        for p in (*m.team_a, *m.team_b):
            first_match.setdefault(p, m.week)
    for p in players:
        entry_weeks[p] = min(entry_weeks.get(p, first_match.get(p, as_of_week)), first_match.get(p, as_of_week))

    # ---- states (deterministic order: player id, then week)
    index: dict[tuple[str, int], int] = {}
    weeks_of: dict[str, list[int]] = {}
    for p in players:
        if cfg.static:
            wk = [as_of_week]
        else:
            wk = sorted({entry_weeks[p], as_of_week} | {m.week for m in ms if p in (*m.team_a, *m.team_b)})
        weeks_of[p] = wk
        for w in wk:
            index[(p, w)] = len(index)
    n = len(index)

    def sidx(p, w):
        return index[(p, as_of_week if cfg.static else w)]

    M = len(ms)
    idx = np.array([[sidx(p, m.week) for p in (*m.team_a, *m.team_b)] for m in ms], dtype=int).reshape(M, 4)
    sign = np.array([1.0, 1.0, -1.0, -1.0])
    a = np.array([m.games_a for m in ms], dtype=float)
    b = np.array([m.games_b for m in ms], dtype=float)

    # ---- prior precision (constant, tridiagonal per player)
    P = np.zeros((n, n))
    for p in players:
        wk = weeks_of[p]
        P[index[(p, wk[0])], index[(p, wk[0])]] += 1.0 / cfg.sigma0**2
        for s, t in zip(wk, wk[1:]):
            k = 1.0 / (cfg.tau**2 * (t - s))
            i, j = index[(p, s)], index[(p, t)]
            P[i, i] += k
            P[j, j] += k
            P[i, j] -= k
            P[j, i] -= k

    def like(d):
        if cfg.legacy_lambda is not None:
            return legacy_tempered(d, a, b, cfg.legacy_lambda)
        return match_loglik(d, a, b, cfg.sigma_match, cfg.quadrature_order)

    def objective(x):
        if M == 0:
            return 0.5 * x @ P @ x, P @ x, P.copy()
        d = (x[idx] * sign).sum(axis=1)
        ll, d1, d2 = like(d)
        J = -ll.sum() + 0.5 * x @ P @ x
        g = P @ x
        np.add.at(g, idx, -(d1[:, None] * sign[None, :]))
        H = P.copy()
        outer = sign[:, None] * sign[None, :]
        for r in range(4):
            for c in range(4):
                np.add.at(H, (idx[:, r], idx[:, c]), -d2 * outer[r, c])
        return J, g, H

    x = np.zeros(n)
    if x0:  # warm start is only an initial iterate, never extra evidence
        for key, v in x0.items():
            if key in index:
                x[index[key]] = v
    J, g, H = objective(x)
    iterations, max_damping, converged = 0, 0.0, False
    for iterations in range(1, cfg.max_iterations + 1):
        if n == 0 or np.abs(g).max() <= cfg.solver_tol:
            converged = True
            break
        lam = 0.0
        while True:
            try:
                L = np.linalg.cholesky(H + lam * np.eye(n))
                break
            except np.linalg.LinAlgError:
                lam = max(1e-8, lam * 10 if lam else 1e-8)
        max_damping = max(max_damping, lam)
        step = -np.linalg.solve(L.T, np.linalg.solve(L, g))
        t = 1.0
        while True:
            xn = x + t * step
            Jn, gn, Hn = objective(xn)
            if np.isfinite(Jn) and Jn <= J + 1e-4 * t * (g @ step):
                break
            t *= 0.5
            if t < 1e-12:
                break
        if t < 1e-12:
            break
        stalled = (J - Jn) <= 1e-14 * max(1.0, abs(J)) and np.abs(gn).max() <= cfg.gradient_tol
        x, J, g, H = xn, Jn, gn, Hn
        if stalled:  # floating-point floor reached, already inside the acceptance tolerance
            break
    grad_inf = float(np.abs(g).max()) if n else 0.0
    converged = bool(n == 0 or grad_inf <= cfg.gradient_tol) and bool(np.all(np.isfinite(x)))

    # ---- covariance (Laplace), with validity checks: never fabricate confidence
    cov, cov_valid, cond, min_eig = None, False, None, None
    if n:
        try:
            eig = np.linalg.eigvalsh(H)
            min_eig, cond = float(eig.min()), float(eig.max() / eig.min()) if eig.min() > 0 else float("inf")
            if min_eig > 0 and cond <= cfg.max_condition and converged:
                cov = np.linalg.inv(H)
                cov = 0.5 * (cov + cov.T)
                cov_valid = bool(np.all(np.diag(cov) > 0))
                if not cov_valid:
                    cov = None
        except np.linalg.LinAlgError:
            pass

    comp = _components(players, ms)
    weak = _weak_contrasts(players, ms, comp)
    partners: dict[str, set] = {p: set() for p in players}
    opponents: dict[str, set] = {p: set() for p in players}
    sets = {p: 0 for p in players}
    for m in ms:
        for team, other in ((m.team_a, m.team_b), (m.team_b, m.team_a)):
            for p in team:
                sets[p] += 1
                partners[p] |= set(team) - {p}
                opponents[p] |= set(other)

    out: dict[str, PlayerEstimate] = {}
    for p in players:
        i = index[(p, as_of_week)]
        xi = float(x[i])
        sig = float(sqrt(cov[i, i])) if cov is not None else None
        reasons: list[str] = []
        if sets[p] < cfg.min_developing_matches:
            status = "provisional"
            reasons.append(f"{sets[p]} valid sets (provisional below {cfg.min_developing_matches})")
        else:
            checks = [
                (sets[p] >= cfg.min_established_matches, f"{sets[p]} of {cfg.min_established_matches} sets"),
                (len(partners[p]) >= cfg.min_established_partners, f"{len(partners[p])} of {cfg.min_established_partners} distinct partners"),
                (len(opponents[p]) >= cfg.min_established_opponents, f"{len(opponents[p])} of {cfg.min_established_opponents} distinct opponents"),
                (sig is not None and sig <= cfg.established_sigma_max, "uncertainty not yet valid" if sig is None else f"uncertainty {sig:.3f} vs limit {cfg.established_sigma_max}"),
                (p not in weak, "cannot yet be separated from another player by the evidence"),
            ]
            status = "established" if all(ok for ok, _ in checks) else "developing"
            reasons = [text for ok, text in checks if not ok] or ["all evidence thresholds met"]
        out[p] = PlayerEstimate(
            player=p,
            x=xi,
            rating=exp(xi),
            sigma=sig,
            interval=(exp(xi - 1.96 * sig), exp(xi + 1.96 * sig)) if sig is not None else None,
            sets=sets[p],
            partners=len(partners[p]),
            opponents=len(opponents[p]),
            component=comp.get(p),
            weak_contrast=p in weak,
            status=status,
            status_reasons=reasons,
            history=[(w, float(x[index[(p, w)]])) for w in weeks_of[p]],
        )

    groups: dict[int, list[str]] = {}
    for p, c in comp.items():
        groups.setdefault(c, []).append(p)
    return FitResult(
        model_version=MODEL_VERSION + ("+static" if cfg.static else "") + ("+legacy" if cfg.legacy_lambda is not None else ""),
        config_hash=cfg.hash(),
        input_checksum=input_checksum(ms, {p: entry_weeks[p] for p in players}, as_of_week),
        as_of_week=as_of_week,
        players=out,
        converged=converged,
        covariance_valid=cov_valid,
        diagnostics={
            "states": n,
            "matches": M,
            "iterations": iterations,
            "objective": float(J),
            "gradient_inf_norm": grad_inf,
            "max_damping": max_damping,
            "hessian_min_eigenvalue": min_eig,
            "hessian_condition": cond,
            "sigma0": cfg.sigma0,
        },
        components=[sorted(v) for _, v in sorted(groups.items())],
        comparable_globally=len(groups) <= 1,
        _index=index,
        _x=x,
        _cov=cov,
    )


# ---------------------------------------------------------------- Session Challenge Index (docs/11.5)
def session_challenge_index(x_open: float, x_live: float, played_this_session: bool, alpha: float = 0.50, cap: float = 0.30) -> float:
    """SCI = x_open + clip(alpha * (x_live - x_open), -cap, cap). Latent units.

    Only a player's own participation in the current session moves their SCI: with no ranked start
    or result this session, delta is 0 even if the live refit moved their estimate indirectly.
    SCI is never added to the live estimate and resets next session.
    """
    delta = (x_live - x_open) if played_this_session else 0.0
    return x_open + max(-cap, min(cap, alpha * delta))


# ---------------------------------------------------------------- publication (docs/12.2, 16)
@dataclass(frozen=True)
class Publication:
    version: int
    watermark: int  # authoritative input revision the run was fitted on
    model_version: str
    config_hash: str
    input_checksum: str
    as_of_week: int
    ratings: tuple  # ((player, x, sigma, status), ...) immutable snapshot


class PublicationRefused(Exception):
    pass


def publish(history: list[Publication], result: FitResult, run_watermark: int, current_watermark: int) -> list[Publication]:
    """Append an official snapshot atomically, or refuse and leave the previous one in force.

    Refused when the run is stale (evidence changed after the run read it), did not converge, has
    non-finite values, or has no valid covariance. Earlier publications are never rewritten.
    """
    if run_watermark != current_watermark:
        raise PublicationRefused(f"stale run: fitted on watermark {run_watermark}, authoritative is {current_watermark}")
    if not result.converged:
        raise PublicationRefused("fit did not converge")
    if not result.covariance_valid:
        raise PublicationRefused("covariance is not valid: no confidence is published")
    if not all(np.isfinite(p.x) and p.rating > 0 for p in result.players.values()):
        raise PublicationRefused("non-finite estimate")
    snap = tuple((p.player, p.x, p.sigma, p.status) for p in sorted(result.players.values(), key=lambda q: q.player))
    return [*history, Publication(len(history) + 1, run_watermark, result.model_version, result.config_hash, result.input_checksum, result.as_of_week, snap)]


def explain(before: FitResult | None, after: FitResult, player: str, session_week_matches: list[Match]) -> dict:
    """Qualitative explanation (docs/02 ACR-007). No additive attribution is invented."""
    b = before.players[player].x if before and player in before.players else 0.0
    a = after.players[player]
    direct = sum(1 for m in session_week_matches if player in (*m.team_a, *m.team_b))
    return {
        "player": player,
        "before": exp(b),
        "after": a.rating,
        "direct_sets": direct,
        "kind": "direct results" if direct else ("network reassessment" if abs(a.x - b) > 1e-9 else "no change"),
        "status": a.status,
        "model_version": after.model_version,
        "as_of_week": after.as_of_week,
    }
