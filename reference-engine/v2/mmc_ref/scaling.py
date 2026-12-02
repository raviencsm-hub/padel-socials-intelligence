"""Computation time and memory of the ACR reference fit at increasing community sizes.

The reference uses dense linear algebra on purpose (simple, easy to audit). This script measures
where that stops being practical. One thread, one process, nothing else running.

    python -m mmc_ref.scaling --out runs/<name>
"""
from __future__ import annotations

import argparse
import json
import os
import random
import time
import tracemalloc
from pathlib import Path

os.environ["OMP_NUM_THREADS"] = "1"
os.environ["OPENBLAS_NUM_THREADS"] = "1"

from .acr import Config, Match, fit  # noqa: E402
from .likelihood import LEGAL_SCORES  # noqa: E402


def community(n_players: int, weeks: int, seed: int = 1):
    """About 80% attendance, one court per six attendees, four rounds: roughly three sets per player per session."""
    rng = random.Random(seed)
    players = [f"p{i:03d}" for i in range(n_players)]
    ms, mid = [], 0
    for w in range(weeks):
        here = rng.sample(players, max(8, int(0.8 * n_players)))
        courts = max(1, len(here) // 6)
        for _ in range(4):
            rng.shuffle(here)
            for c in range(courts):
                four = here[4 * c : 4 * c + 4]
                if len(four) == 4:
                    a, b = rng.choice(LEGAL_SCORES)
                    ms.append(Match(f"m{mid}", w, (four[0], four[1]), (four[2], four[3]), a, b))
                    mid += 1
    return ms


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="runs/scaling")
    ap.add_argument("--max-states", type=int, default=7000)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    for weeks in (12, 52):
        for n in (16, 32, 64, 128, 256):
            ms = community(n, weeks)
            est_states = sum(len({m.week for m in ms if p in (*m.team_a, *m.team_b)}) for p in {q for m in ms for q in (*m.team_a, *m.team_b)})
            row = {"players": n, "weeks": weeks, "sets": len(ms), "states_estimate": est_states}
            if est_states > a.max_states:
                row["skipped"] = f"about {est_states} states: a dense Hessian needs {est_states * est_states * 8 / 1e9:.1f} GB per copy; outside the dense reference's range"
            else:
                tracemalloc.start()
                t0 = time.perf_counter()
                r = fit(ms, weeks - 1, Config())
                row.update(seconds=round(time.perf_counter() - t0, 3), peak_mb=round(tracemalloc.get_traced_memory()[1] / 1e6, 1), states=r.diagnostics["states"], iterations=r.diagnostics["iterations"], converged=r.converged, covariance_valid=r.covariance_valid, condition=r.diagnostics["hessian_condition"])
                tracemalloc.stop()
            rows.append(row)
            print(row, flush=True)
    (out / "scaling.json").write_text(json.dumps(rows, indent=1))


if __name__ == "__main__":
    main()
