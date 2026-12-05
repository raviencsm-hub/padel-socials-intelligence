"""Independent ACR implementation written from docs/11 only (before reading acr.ts / mmc_ref).

Reading of the spec (my own choices where docs/11 is silent are marked [CHOICE]):
 - one latent state per player per week from entry week to publication week (Delta=1 chain).
   [CHOICE] entry week = explicit registration week if given else week of first ranked set.
 - J(x) = -sum log L_m(v^T x) + sum x_entry^2/(2 s0^2) + sum (x_t-x_{t-1})^2/(2 tau^2)
 - L_m = 1/sqrt(pi) sum_j w_j P(a,b | sigmoid(d + sqrt2*sm*z_j)), h = p, GH order 24
 - covariance = inverse Hessian at the mode (Laplace)
 - prediction: d ~ N(v^T x_hat, v^T Sigma v) plus u ~ N(0, sm^2); set-win = E[Q(sigmoid(d+u))]
"""
import math
import numpy as np
from numpy.polynomial.hermite import hermgauss
from scipy.optimize import minimize

COEF = {}
for b in range(5):
    COEF[(6, b)] = math.comb(5 + b, b)
COEF[(7, 5)] = 252
COEF[(7, 6)] = 504  # C(10,5) * 2 ; exponents p^7 q^6 with h = p


def legal(a, b):
    hi, lo = max(a, b), min(a, b)
    return (hi, lo) in COEF


def logP(a, b, d):
    """log P(score a-b | game logit d), independent games, vectorised in d."""
    d = np.asarray(d, float)
    if a > b:
        c, ea, eb = COEF[(a, b)], a, b
        return math.log(c) + ea * (-np.logaddexp(0, -d)) + eb * (-np.logaddexp(0, d))
    c, ea, eb = COEF[(b, a)], b, a
    return math.log(c) + ea * (-np.logaddexp(0, d)) + eb * (-np.logaddexp(0, -d))


def gterms(a, b, d):
    """d logP/dd and d2 logP/dd2."""
    p = 1 / (1 + np.exp(-d))
    return a * (1 - p) - b * p, -(a + b) * p * (1 - p)


class GH:
    def __init__(self, order=24):
        self.z, self.w = hermgauss(order)

    def marg(self, a, b, d, sm):
        """returns logL, dlogL/dd, d2logL/dd2 of marginal score likelihood."""
        if sm == 0:
            g, h = gterms(a, b, d)
            return float(logP(a, b, d)), float(g), float(h)
        u = d + math.sqrt(2) * sm * self.z
        lp = logP(a, b, u) + np.log(self.w) - 0.5 * math.log(math.pi)
        m = lp.max()
        r = np.exp(lp - m)
        s = r.sum()
        logL = m + math.log(s)
        r = r / s
        g, h = gterms(a, b, u)
        g1 = (r * g).sum()
        g2 = (r * (g * g + h)).sum() - g1 * g1
        return logL, g1, g2


def Qset(p):
    """P(team A wins a set) under independent games, h=p."""
    q = 1 - p
    s = sum(math.comb(5 + b, b) * p ** 6 * q ** b for b in range(5))
    return s + 252 * p ** 7 * q ** 5 + 504 * p ** 7 * q ** 6


def predict(mean, var_skill, sm, order=64):
    """posterior predictive set-win prob; d+u ~ N(mean, var_skill+sm^2)."""
    z, w = hermgauss(order)
    sd = math.sqrt(max(var_skill, 0) + sm * sm)
    d = mean + math.sqrt(2) * sd * z
    return float((w * Qset(1 / (1 + np.exp(-d)))).sum() / math.sqrt(math.pi))


def fit(matches, pub_week, sigma0=0.5, tau=0.05, sm=0.25, entry=None, order=24):
    """matches: list of dict(week, a=[p,p], b=[p,p], sa, sb). Returns dict."""
    gh = GH(order)
    entry = dict(entry or {})
    for m in sorted(matches, key=lambda m: m['week']):
        for p in m['a'] + m['b']:
            entry.setdefault(p, m['week'])
            entry[p] = min(entry[p], m['week'])
    players = sorted(entry)
    idx = {}
    for p in players:
        for w in range(entry[p], pub_week + 1):
            idx[(p, w)] = len(idx)
    n = len(idx)

    def J(x, want_h=False):
        f = 0.0
        g = np.zeros(n)
        H = np.zeros((n, n)) if want_h else None
        for m in matches:
            ii = [idx[(p, m['week'])] for p in m['a']] + [idx[(p, m['week'])] for p in m['b']]
            v = np.array([1, 1, -1, -1.0])
            d = float(v @ x[ii])
            l, g1, g2 = gh.marg(m['sa'], m['sb'], d, sm)
            f -= l
            g[ii] -= g1 * v
            if want_h:
                H[np.ix_(ii, ii)] -= g2 * np.outer(v, v)
        for p in players:
            i0 = idx[(p, entry[p])]
            f += x[i0] ** 2 / (2 * sigma0 ** 2)
            g[i0] += x[i0] / sigma0 ** 2
            if want_h:
                H[i0, i0] += 1 / sigma0 ** 2
            for w in range(entry[p] + 1, pub_week + 1):
                i, j = idx[(p, w)], idx[(p, w - 1)]
                dd = x[i] - x[j]
                f += dd * dd / (2 * tau * tau)
                g[i] += dd / tau ** 2
                g[j] -= dd / tau ** 2
                if want_h:
                    H[i, i] += 1 / tau ** 2
                    H[j, j] += 1 / tau ** 2
                    H[i, j] -= 1 / tau ** 2
                    H[j, i] -= 1 / tau ** 2
        return (f, g, H) if want_h else (f, g)

    x = np.zeros(n)
    # Newton with backtracking (objective observed convex enough); fall back to L-BFGS
    for it in range(200):
        f, g, H = J(x, True)
        if np.abs(g).max() < 1e-10:
            break
        try:
            step = np.linalg.solve(H, -g)
        except np.linalg.LinAlgError:
            step = -g
        t = 1.0
        while t > 1e-8:
            f2, _ = J(x + t * step)
            if f2 <= f + 1e-4 * t * (g @ step):
                break
            t /= 2
        x = x + t * step
    f, g, H = J(x, True)
    if np.abs(g).max() > 1e-6:
        r = minimize(lambda y: J(y), x, jac=True, method='L-BFGS-B', options=dict(gtol=1e-10, maxiter=5000))
        x = r.x
        f, g, H = J(x, True)
    Sigma = np.linalg.inv(H)
    cur = {p: idx[(p, pub_week)] for p in players}
    return dict(players=players, x={p: float(x[cur[p]]) for p in players},
                sd={p: float(math.sqrt(Sigma[cur[p], cur[p]])) for p in players},
                R={p: float(math.exp(x[cur[p]])) for p in players},
                Sigma=Sigma, cur=cur, obj=float(f), gmax=float(np.abs(g).max()),
                eigmin=float(np.linalg.eigvalsh(H).min()), xall=x, idx=idx)


def predict_match(fitres, a, b, sm=0.25, sigma0=0.5):
    """pre-match prediction from a fit; unseen players have x=0, var sigma0^2, uncorrelated."""
    S, cur = fitres['Sigma'], fitres['cur']
    mean = 0.0
    known = [(p, 1.0) for p in a if p in cur] + [(p, -1.0) for p in b if p in cur]
    var = sum(sigma0 ** 2 for p in a + b if p not in cur)
    for p, s in known:
        mean += s * fitres['x'][p]
        for p2, s2 in known:
            var += s * s2 * S[cur[p], cur[p2]]
    return dict(d=mean, var=var, p_game=1 / (1 + math.exp(-mean)), q_set=predict(mean, var, sm),
                q_plugin=float(Qset(1 / (1 + math.exp(-mean)))))


if __name__ == '__main__':
    tot = sum(math.exp(logP(a, b, 0.3)) for (a, b) in [(6, 0), (6, 1), (6, 2), (6, 3), (6, 4), (7, 5), (7, 6)]) + \
          sum(math.exp(logP(b, a, 0.3)) for (a, b) in [(6, 0), (6, 1), (6, 2), (6, 3), (6, 4), (7, 5), (7, 6)])
    print('sum of 14 outcomes', tot, 'Q(.5)', Qset(.5))
    r = fit([dict(week=0, a=['A', 'B'], b=['C', 'D'], sa=6, sb=0)], 0)
    print(r['x'], r['sd'], r['R'])
