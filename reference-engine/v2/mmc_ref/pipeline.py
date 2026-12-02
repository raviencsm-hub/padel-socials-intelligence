"""Rating and competition publication pipeline: reference contracts (docs/12.2, docs/15, docs/16).

Separates four things that must never be confused:
  official rating   published only at session close, atomically, after validation; immutable snapshots
  live estimate     internal refit on the validated sets of the session in progress; never published
  shadow run        a candidate model on the same data; no official side effect
  competition       points and standings; published independently of any rating job

Every run records a manifest: what went in (checksum, watermark), which model and configuration
(version, hash), what came out (diagnostics), so the same inputs reproduce the same result.
"""
from __future__ import annotations

import hashlib
import json
import platform
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

from . import acr, ame, fre
from .acr import Config, FitResult, Match, fit
from .competition import CompMatch, points_board

REGISTRY = Path(__file__).resolve().parents[2] / "parameters.json"


def load_registry(path: Path = REGISTRY) -> dict:
    raw = path.read_bytes()
    data = json.loads(raw)
    return {"data": data, "hash": hashlib.sha256(raw).hexdigest()[:16], "version": data["version"], "status": data["status"]}


def configs_from_registry(reg: dict):
    """Engine configurations built from the machine-readable registry, so no value is duplicated by hand."""
    from fractions import Fraction

    d = reg["data"]
    r, m, o = d["rating"], d["matchmaking"], d["rotation"]
    w = m["quality_weights"]
    return (
        Config(sigma0=r["sigma0"], tau=r["tau"], sigma_match=r["sigma_match"], quadrature_order=r["quadrature_order"], gradient_tol=r["gradient_tol"], min_established_matches=r["min_established_matches"], min_established_partners=r["min_established_partners"], min_established_opponents=r["min_established_opponents"], established_sigma_max=r["established_sigma_max"]),
        fre.Params(protected_bypasses=o["protected_bypasses"], match_bucket=Fraction(str(o["match_bucket"])), time_bucket_min=o["time_bucket_min"], wait_bucket_min=o["wait_bucket_min"], max_consecutive_preferred=o["max_consecutive_preferred"], opening_history_sessions=o["opening_history_sessions"], assignment_grace_min=o["assignment_grace_min"], duration_quantile=o["duration_quantile"], initial_cutoff_min=o["initial_cutoff_min"], min_duration_samples=o["min_duration_samples"]),
        ame.Params(compatibility_scale=m["compatibility_scale"], challenge_scale=m["challenge_scale"], partner_half_life_days=m["partner_half_life_days"], partner_scale=m["partner_scale"], opponent_scale=m["opponent_scale"], info_ref=m["info_ref"], weights=(w["B"], w["S"], w["K"], w["P"], w["I"], w["V"]), sigma_match=r["sigma_match"], solver_budget_ms=m["solver_budget_ms"], proposal_ttl_sec=o["proposal_ttl_sec"]),
        {"sci_alpha": m["sci_alpha"], "sci_cap": m["sci_cap"]},
    )


@dataclass(frozen=True)
class RunManifest:
    run_id: str
    kind: str  # official | live | shadow
    tenant: str
    as_of_week: int
    model_version: str
    config_hash: str
    registry_hash: str
    input_checksum: str
    input_watermark: int
    input_revisions: tuple  # sorted (match id, revision)
    source_commit: str
    libraries: tuple
    tolerance: float
    converged: bool
    covariance_valid: bool
    diagnostics: tuple
    seconds: float
    status: str  # validated | failed
    failure: str | None


@dataclass(frozen=True)
class OfficialSnapshot:
    version: int
    run_id: str
    as_of_week: int
    watermark: int
    model_version: str
    config_hash: str
    ratings: tuple  # ((player, x, sigma, status), ...)

    def x(self) -> dict:
        return {p: v for p, v, _, _ in self.ratings}

    def sigma(self) -> dict:
        return {p: s for p, _, s, _ in self.ratings}


@dataclass(frozen=True)
class StandingsPublication:
    version: int
    period: str
    watermark: int
    status: str  # published | revised
    rows: tuple
    supersedes: int | None


@dataclass
class Store:
    """In-memory stand-in for the authoritative store. Official, live and shadow outputs are kept apart."""

    tenant: str = "pilot"
    official: list = field(default_factory=list)  # OfficialSnapshot, append-only
    manifests: list = field(default_factory=list)  # RunManifest, append-only (includes failures)
    shadow: list = field(default_factory=list)
    standings: list = field(default_factory=list)  # StandingsPublication, append-only
    live: dict | None = None
    opening: dict | None = None
    rating_status: str = "none"  # none | published | pending
    frozen_predictions: dict = field(default_factory=dict)

    def current_official(self) -> OfficialSnapshot | None:
        return self.official[-1] if self.official else None


def _manifest(store, kind, result: FitResult | None, matches, as_of, watermark, cfg: Config, reg_hash, commit, seconds, failure=None):
    ms = acr.canonicalize(matches)
    return RunManifest(
        run_id=hashlib.sha256(f"{kind}|{as_of}|{watermark}|{cfg.hash()}|{len(store.manifests)}".encode()).hexdigest()[:12],
        kind=kind,
        tenant=store.tenant,
        as_of_week=as_of,
        model_version=result.model_version if result else acr.MODEL_VERSION,
        config_hash=cfg.hash(),
        registry_hash=reg_hash,
        input_checksum=result.input_checksum if result else "",
        input_watermark=watermark,
        input_revisions=tuple((m.id, m.revision) for m in ms if m.week <= as_of),
        source_commit=commit,
        libraries=(("python", platform.python_version()), ("numpy", np.__version__)),
        tolerance=cfg.gradient_tol,
        converged=bool(result and result.converged),
        covariance_valid=bool(result and result.covariance_valid),
        diagnostics=tuple(sorted((k, v) for k, v in (result.diagnostics if result else {}).items())),
        seconds=seconds,
        status="failed" if failure else "validated",
        failure=failure,
    )


def open_session(store: Store) -> dict:
    """Freeze the opening official estimates for the session (docs/11.5). New players open at exactly 0."""
    snap = store.current_official()
    store.opening = {"x": snap.x() if snap else {}, "sigma": snap.sigma() if snap else {}, "official_version": snap.version if snap else 0}
    store.live = None
    return store.opening


def live_refit(store: Store, matches: list[Match], week: int, cfg: Config, reg_hash="", commit="") -> FitResult:
    """Internal estimate on the validated sets so far, same objective, each set once. Never published."""
    t0 = time.perf_counter()
    r = fit(matches, week, cfg)
    store.manifests.append(_manifest(store, "live", r, matches, week, len(matches), cfg, reg_hash, commit, time.perf_counter() - t0))
    store.live = {"x": {p: e.x for p, e in r.players.items()}, "result": r}
    return r


def sci_for_session(store: Store, played: set, alpha=0.50, cap=0.30) -> dict:
    """Session Challenge Index per player from the frozen opening estimate and the live one. Not added to either."""
    x_open = store.opening["x"] if store.opening else {}
    x_live = store.live["x"] if store.live else {}
    players = set(x_open) | set(x_live) | set(played)
    return {p: acr.session_challenge_index(x_open.get(p, 0.0), x_live.get(p, x_open.get(p, 0.0)), p in played, alpha, cap) for p in players}


def freeze_pre_match(store: Store, match_id: str, proposal, assignment) -> dict:
    """Stored once at the actual start. A later correction or refit never rewrites it."""
    if match_id in store.frozen_predictions:
        raise ValueError("a pre-match record is immutable")
    snap = store.current_official()
    rec = ame.freeze_prediction(proposal, assignment)
    four = [*assignment.team_a, *assignment.team_b]
    rec.update(
        official_version=snap.version if snap else 0,
        official_x={p: (snap.x().get(p, 0.0) if snap else 0.0) for p in four},
        live_x={p: (store.live["x"].get(p) if store.live else None) for p in four},
        stale=store.live is None and snap is None,
    )
    store.frozen_predictions[match_id] = rec
    return rec


def close_and_publish_rating(store: Store, matches: list[Match], week: int, cfg: Config, run_watermark: int, current_watermark, reg_hash="", commit="", fit_fn=fit) -> OfficialSnapshot | None:
    """Official run at session close. Publishes atomically, or keeps the last official rating and marks it pending.

    current_watermark may be a callable, read at publication time, so a correction that lands while the
    job runs makes the run stale.
    """
    t0 = time.perf_counter()
    failure, result = None, None
    try:
        result = fit_fn(matches, week, cfg)
        cw = current_watermark() if callable(current_watermark) else current_watermark
        acr.publish([], result, run_watermark, cw)  # validation only: stale, convergence, covariance, finite
    except Exception as e:  # noqa: BLE001 - every failure keeps the last valid official rating
        failure = f"{type(e).__name__}: {e}"
    store.manifests.append(_manifest(store, "official", result, matches, week, run_watermark, cfg, reg_hash, commit, time.perf_counter() - t0, failure))
    if failure:
        store.rating_status = "pending"
        return None
    snap = OfficialSnapshot(len(store.official) + 1, store.manifests[-1].run_id, week, run_watermark, result.model_version, cfg.hash(), tuple((p.player, p.x, p.sigma, p.status) for p in sorted(result.players.values(), key=lambda q: q.player)))
    store.official.append(snap)
    store.rating_status = "published"
    return snap


def shadow_run(store: Store, matches: list[Match], week: int, cfg: Config, label: str) -> FitResult:
    """A candidate model on the same data. Recorded apart; changes nothing official or operational."""
    r = fit(matches, week, cfg)
    store.shadow.append({"label": label, "as_of_week": week, "config_hash": cfg.hash(), "x": {p: e.x for p, e in r.players.items()}})
    return r


def publish_standings(store: Store, period: str, matches: list[CompMatch], watermark: int) -> StandingsPublication:
    """Competition publication. Independent of the rating: it never waits for, or is rolled back by, a rating job.

    A later publication for the same period is a revision; the earlier one stays in the history.
    """
    rows, _ = points_board(matches)
    prev = [s for s in store.standings if s.period == period]
    pub = StandingsPublication(len(store.standings) + 1, period, watermark, "revised" if prev else "published", tuple(json.dumps(r, sort_keys=True) for r in rows), prev[-1].version if prev else None)
    store.standings.append(pub)
    return pub


def manifest_dict(m: RunManifest) -> dict:
    return asdict(m)
