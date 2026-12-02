"""Portable determinism: a hash and a pseudo-random generator defined so that the Python reference and
the TypeScript port produce identical values (no dependence on either language's standard library RNG).

hash53  : cyrb53 string hash, 53-bit result (exactly representable in a JS number).
Rng     : mulberry32, with integer draws, sample and shuffle (Fisher-Yates) built only from next_u32.
"""
from __future__ import annotations

M32 = 0xFFFFFFFF


def _imul(a: int, b: int) -> int:
    return ((a & M32) * (b & M32)) & M32


def hash53(text: str, seed: int = 0) -> int:
    h1 = (0xDEADBEEF ^ seed) & M32
    h2 = (0x41C6CE57 ^ seed) & M32
    data = text.encode("utf-16-le")
    for i in range(0, len(data), 2):
        c = data[i] | (data[i + 1] << 8)  # UTF-16 code unit, as JS charCodeAt
        h1 = _imul(h1 ^ c, 2654435761)
        h2 = _imul(h2 ^ c, 1597334677)
    h1 = _imul(h1 ^ (h1 >> 16), 2246822507) ^ _imul(h2 ^ (h2 >> 13), 3266489909)
    h2 = _imul(h2 ^ (h2 >> 16), 2246822507) ^ _imul(h1 ^ (h1 >> 13), 3266489909)
    return 4294967296 * (h2 & 0x1FFFFF) + (h1 & M32)


class Rng:
    def __init__(self, seed: int):
        self.s = seed & M32

    def next_u32(self) -> int:
        self.s = (self.s + 0x6D2B79F5) & M32
        t = self.s
        t = _imul(t ^ (t >> 15), t | 1)
        t = (t ^ ((t + _imul(t ^ (t >> 7), t | 61)) & M32)) & M32
        return (t ^ (t >> 14)) & M32

    def below(self, n: int) -> int:
        """Integer in [0, n). Modulo of a 32-bit draw: the tiny bias is irrelevant here and it ports exactly."""
        return self.next_u32() % n

    def shuffle(self, xs: list) -> None:
        for i in range(len(xs) - 1, 0, -1):
            j = self.below(i + 1)
            xs[i], xs[j] = xs[j], xs[i]

    def sample(self, xs: list, k: int) -> list:
        pool = list(xs)
        self.shuffle(pool)
        return pool[:k]
