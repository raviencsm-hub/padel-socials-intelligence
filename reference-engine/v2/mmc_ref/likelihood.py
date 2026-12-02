"""Exact set-score likelihood with a match-level random effect (docs/11 section 11.2).

For a legal final score (a, b) with game probability p for Team A and tiebreak probability h = p:

    P(a, b | p) = c(a, b) * p^a * q^b,   q = 1 - p

    c = C(5 + l, l)   for 6-l, l = 0..4
    c = C(10, 5)      for 7-5
    c = 2 * C(10, 5)  for 7-6   (10 games to 5-5, either order to 6-6, then the tiebreak as one game)

The exponents are simply the games each side won, which holds for both orientations.
With p(u) = sigmoid(d + u), u ~ Normal(0, sigma_match^2):

    L(d) = integral P(a, b | sigmoid(d + u)) Normal(u; 0, sigma_match^2) du
         ~ sum_j omega_j * P(a, b | sigmoid(d + sqrt(2) * sigma_match * z_j)),  omega_j = w_j / sqrt(pi)

evaluated in logs with log-sum-exp. Derivatives with respect to d are analytic.
"""
from __future__ import annotations

from functools import lru_cache
from math import comb, log, pi, sqrt

import numpy as np

WIN_SCORES = [(6, 0), (6, 1), (6, 2), (6, 3), (6, 4), (7, 5), (7, 6)]
LEGAL_SCORES = WIN_SCORES + [(b, a) for a, b in WIN_SCORES]


def is_legal(a: int, b: int) -> bool:
    return (a, b) in LEGAL_SCORES


def log_const(a: int, b: int) -> float:
    if not is_legal(a, b):
        raise ValueError(f"illegal set score {a}-{b}")
    w, l = max(a, b), min(a, b)
    if w == 6:
        return log(comb(5 + l, l))
    if l == 5:
        return log(comb(10, 5))
    return log(2 * comb(10, 5))


@lru_cache(maxsize=None)
def gauss_hermite(order: int):
    """Nodes z_j and log weights log(w_j / sqrt(pi)) for integrals against Normal(0, 1) with u = sqrt(2) z."""
    z, w = np.polynomial.hermite.hermgauss(order)
    return z, np.log(w) - 0.5 * log(pi)


def _log_sigmoid(x):
    return -np.logaddexp(0.0, -x)


def match_loglik(d, a, b, sigma_match: float, order: int = 24):
    """Marginal log-likelihood of scores (a, b) at team contrasts d, with first and second derivatives in d.

    d, a, b are arrays of equal length (one entry per match). Returns (logL, dlogL/dd, d2logL/dd2).
    """
    d = np.atleast_1d(np.asarray(d, dtype=float))
    a = np.atleast_1d(np.asarray(a, dtype=float))
    b = np.atleast_1d(np.asarray(b, dtype=float))
    c = np.array([log_const(int(x), int(y)) for x, y in zip(a, b)])
    if sigma_match <= 0:
        z, lw = np.zeros(1), np.zeros(1)
    else:
        z, lw = gauss_hermite(order)
    eta = d[:, None] + sqrt(2.0) * sigma_match * z[None, :]
    logp, logq = _log_sigmoid(eta), _log_sigmoid(-eta)
    ell = c[:, None] + a[:, None] * logp + b[:, None] * logq + lw[None, :]
    m = ell.max(axis=1, keepdims=True)
    logL = (m + np.log(np.exp(ell - m).sum(axis=1, keepdims=True)))[:, 0]
    r = np.exp(ell - logL[:, None])  # responsibilities, rows sum to 1
    p = np.exp(logp)
    g = a[:, None] - (a + b)[:, None] * p  # d ell / d eta
    h = -(a + b)[:, None] * p * (1.0 - p)  # d2 ell / d eta2
    d1 = (r * g).sum(axis=1)
    d2 = (r * (g * g + h)).sum(axis=1) - d1 * d1
    return logL, d1, d2


def score_probability(a: int, b: int, d: float, sigma_match: float, order: int = 24) -> float:
    return float(np.exp(match_loglik([d], [a], [b], sigma_match, order)[0][0]))


def set_win_given_p(p):
    """Probability Team A wins the set at fixed game probability p (h = p): sum of the seven A-win scores."""
    p = np.asarray(p, dtype=float)
    q = 1.0 - p
    out = np.zeros_like(p)
    for a, b in WIN_SCORES:
        out = out + np.exp(log_const(a, b)) * p**a * q**b
    return out


def set_win_probability(d_mean: float, d_var: float, sigma_match: float, order: int = 48) -> float:
    """Posterior-predictive set-win probability (docs/11.4).

    d ~ Normal(d_mean, d_var) is skill uncertainty; u ~ Normal(0, sigma_match^2) is the match shock.
    d + u is Normal(d_mean, d_var + sigma_match^2), so one quadrature integrates both. This is the
    expectation of the set probability, not the set probability at the expected game probability.
    """
    s = sqrt(max(d_var, 0.0) + sigma_match * sigma_match)
    if s == 0:
        return float(set_win_given_p(1.0 / (1.0 + np.exp(-d_mean))))
    z, lw = gauss_hermite(order)
    eta = d_mean + sqrt(2.0) * s * z
    return float((np.exp(lw) * set_win_given_p(1.0 / (1.0 + np.exp(-eta)))).sum())


def legacy_tempered(d, a, b, lam: float):
    """Legacy V1 comparator (docs/11.3): lam * independent-game log-likelihood, tiebreak as a game. Not V2."""
    d = np.atleast_1d(np.asarray(d, dtype=float))
    a = np.atleast_1d(np.asarray(a, dtype=float))
    b = np.atleast_1d(np.asarray(b, dtype=float))
    p = 1.0 / (1.0 + np.exp(-d))
    ll = lam * (a * _log_sigmoid(d) + b * _log_sigmoid(-d))
    return ll, lam * (a - (a + b) * p), -lam * (a + b) * p * (1.0 - p)
