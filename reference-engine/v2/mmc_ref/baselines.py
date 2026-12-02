"""Simple sequential comparators for benchmarking (docs/02 Validation). Never used for publication.

Both keep one latent number per player (start 0, i.e. public 1.00) and update after each set.
  winner-only Elo:  E = sigmoid(scale * d),  x_i += sign_i * K * (won - E)
  score Elo:        E = sigmoid(d) per game, x_i += sign_i * K * (games_a - (games_a + games_b) * E)
K (and scale) are tuned on training seeds only.
"""
from __future__ import annotations

from math import exp

from .likelihood import set_win_given_p


def _sig(z):
    return 1.0 / (1.0 + exp(-z)) if z >= 0 else exp(z) / (1.0 + exp(z))


class WinElo:
    name = "winner-only Elo"

    def __init__(self, k=0.10, scale=2.0):
        self.k, self.scale, self.x = k, scale, {}

    def d(self, m):
        g = self.x.get
        return g(m.team_a[0], 0.0) + g(m.team_a[1], 0.0) - g(m.team_b[0], 0.0) - g(m.team_b[1], 0.0)

    def predict(self, m):
        return _sig(self.scale * self.d(m))

    def update(self, m):
        delta = self.k * ((1.0 if m.games_a > m.games_b else 0.0) - self.predict(m))
        for p in m.team_a:
            self.x[p] = self.x.get(p, 0.0) + delta
        for p in m.team_b:
            self.x[p] = self.x.get(p, 0.0) - delta


class ScoreElo(WinElo):
    name = "score-aware Elo"

    def __init__(self, k=0.02):
        super().__init__(k, 1.0)

    def predict(self, m):
        return float(set_win_given_p(_sig(self.d(m))))

    def update(self, m):
        delta = self.k * (m.games_a - (m.games_a + m.games_b) * _sig(self.d(m)))
        for p in m.team_a:
            self.x[p] = self.x.get(p, 0.0) + delta
        for p in m.team_b:
            self.x[p] = self.x.get(p, 0.0) - delta
