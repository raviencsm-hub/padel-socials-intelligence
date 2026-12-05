// One four-week lab run on the REAL application engine: the same decide(), recommend() (legacy rotation or
// V2 fair rotation + matchmaking), SessionEngine, season replay, competition boards and rating candidate the
// app uses. Only the people are simulated: who attends, when they rest, and how each set ends (lab/model.ts).
// Time is virtual. Nothing here touches the app's storage, account backup or any network.

import { decide, type NewEvent } from '../src/domain/decide';
import { SessionEngine, countsInStandings, currentResult, defaultContext, type LedgerEntry } from '../src/domain/engine';
import { computeMetrics } from '../src/domain/metrics';
import { replaySeason, type SessionLog } from '../src/domain/replay';
import { mix, rng } from '../src/domain/rng';
import { assertNoOverlap, runTrajectory, type PlanPlayer } from '../src/domain/runner';
import { pointsBoard, champions, type CompMatch } from '../src/domain/competition';
import { DEFAULT_OPERATIONAL_RULES, MINUTE, SIMPLE_TIME_RULES, V2_ROTATION_RULES, type CourtWindow, type DomainEvent, type OperationalRules, type SetScore, type Teams } from '../src/domain/types';
import { ACR_MODEL_VERSION, DEFAULT_ACR_CONFIG, fit, type AcrMatch, type FitResult } from '../src/domain/v2/acr';
import { APP_AME_PARAMS, configureAmeRuntime, protectedWaiting, v2LedgerView } from '../src/domain/v2/advisor';
import { hash53 } from '../src/domain/v2/det';
import { isLegal, setWinGivenP } from '../src/domain/v2/likelihood';
import { PI_VERSION, performanceIndex, type PiMatch } from '../src/domain/v2/performance';
import { LAB_MODEL_VERSION, buildWorld, misEntered, playSet, type Generator, type LabWorld, type PlannedSet } from './model';

export type EngineArm = 'v2' | 'legacy';
export interface LabConfig {
  weeks: number;
  courts: number;
  sessionMinutes: number;
  roster: string[];
  engine: EngineArm;
  generator: Generator;
  /** Share of sets first keyed with a wrong score and corrected after the session. */
  misEntryRate: number;
  lateRate: number;
  earlyRate: number;
  restRate: number;
  transitionMinutes: number;
  keepEvents: boolean;
  /** Experiment only: override rating parameters. The rating is in shadow, so the recorded sets are identical with and without it. */
  acr?: Partial<typeof DEFAULT_ACR_CONFIG>;
}
export const DEFAULT_LAB: Omit<LabConfig, 'roster' | 'engine' | 'generator'> = { weeks: 4, courts: 3, sessionMinutes: 240, misEntryRate: 0.03, lateRate: 0.18, earlyRate: 0.12, restRate: 0.1, transitionMinutes: 1, keepEvents: false };

export const RULES: Record<EngineArm, OperationalRules> = {
  // What the season's rules become when the organizer switches V2 on in the app.
  v2: { ...DEFAULT_OPERATIONAL_RULES, ...V2_ROTATION_RULES },
  // What the live app runs today.
  legacy: { ...DEFAULT_OPERATIONAL_RULES, ...SIMPLE_TIME_RULES },
};
/** Cutoff used to classify idle court time, the same for both arms so they can be compared. */
const CUTOFF_MIN = V2_ROTATION_RULES.startBufferMinutes;

export interface Failure {
  code: string;
  severity: 'S1-integrity' | 'S2-fairness' | 'S3-math' | 'S4-operations';
  kind: 'hard-invariant' | 'target';
  requirement: string;
  session: string | null;
  detail: string;
}

const T0 = Date.UTC(2030, 0, 7, 2, 0); // a Monday, 10:00 in Manila
const sig = (z: number) => 1 / (1 + Math.exp(-z));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const q = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
function spearman(a: number[], b: number[]): number | null {
  if (a.length < 3) return null;
  const rank = (xs: number[]) => {
    const idx = xs.map((x, i) => [x, i] as [number, number]).sort((u, v) => u[0] - v[0]);
    const r = new Array<number>(xs.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  };
  return pearson(rank(a), rank(b));
}
function pearson(a: number[], b: number[]): number | null {
  if (a.length < 3) return null;
  const ma = mean(a)!;
  const mb = mean(b)!;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < a.length; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

interface SetRecord {
  id: string;
  week: number;
  sessionId: string;
  teams: Teams;
  truth: SetScore;
  recorded: SetScore;
  plan: PlannedSet;
  startedAt: number;
  winnersTogether: number;
  snapshotEngine: string | null;
  exact: boolean | null;
}

class Scorer {
  n = 0;
  ll = 0;
  brier = 0;
  add(p: number, won: number) {
    const pc = Math.min(1 - 1e-12, Math.max(1e-12, p));
    this.n++;
    this.ll += -(won ? Math.log(pc) : Math.log(1 - pc));
    this.brier += (p - won) ** 2;
  }
  out() {
    return { sets: this.n, logLoss: this.n ? this.ll / this.n : null, brier: this.n ? this.brier / this.n : null };
  }
}
/** Comparators, with the reference benchmark's settings (reference-engine/v2/mmc_ref/baselines.py). Not V2. */
class Elo {
  x: Record<string, number> = {};
  constructor(readonly scoreAware: boolean) {}
  d(m: { teams: Teams }) {
    const g = (p: string) => this.x[p] ?? 0;
    return g(m.teams[0][0]) + g(m.teams[0][1]) - g(m.teams[1][0]) - g(m.teams[1][1]);
  }
  predict(m: { teams: Teams }) {
    return this.scoreAware ? setWinGivenP(sig(this.d(m))) : sig(2 * this.d(m));
  }
  update(m: { teams: Teams }, s: SetScore, dFrozen?: number) {
    const d = dFrozen ?? this.d(m);
    const delta = this.scoreAware ? 0.02 * (s.gamesA - (s.gamesA + s.gamesB) * sig(d)) : 0.1 * ((s.gamesA > s.gamesB ? 1 : 0) - sig(2 * d));
    for (const p of m.teams[0]) this.x[p] = (this.x[p] ?? 0) + delta;
    for (const p of m.teams[1]) this.x[p] = (this.x[p] ?? 0) - delta;
  }
}

export function runSeason(seed: number, cfg: LabConfig) {
  const world: LabWorld = buildWorld(seed, cfg.generator, cfg.roster, cfg.weeks);
  const failures: Failure[] = [];
  const fail = (f: Failure) => failures.push(f);
  const ctx = defaultContext(Object.fromEntries(world.ids.map((id) => [id, id])));
  const rules = RULES[cfg.engine];
  ctx.ruleVersions = [{ effectiveAt: 0, rules }];
  // Reproducible search budget: the 300 ms wall-clock budget becomes 30,000 clock readings.
  let ticks = 0;
  configureAmeRuntime({ params: APP_AME_PARAMS, clock: () => ++ticks * 0.01 });

  const at = (w: number, m: number) => T0 + w * 7 * 24 * 60 * MINUTE + m * MINUTE;
  const ledger: Record<string, LedgerEntry> = {};
  const engines: Record<string, SessionEngine> = {};
  const logs: SessionLog[] = [];
  const prior: { at: number; teams: Teams }[] = [];
  const sets: SetRecord[] = [];
  const latency: number[] = [];
  const sessions: Record<string, unknown>[] = [];
  let fallbackProposals = 0;
  let ameProposals = 0;
  let approxProposals = 0;
  let protectedBypass = 0;
  let protectedInfeasible = 0;
  let corrections = 0;
  let v2Errors = 0;

  for (let w = 0; w < cfg.weeks; w++) {
    const sid = `s${seed}-w${w + 1}`;
    const ra = rng(mix(seed, 'attendance', w));
    const eligible = world.ids.filter((id) => world.traits[id].entryWeek <= w);
    const keyed = eligible.map((id) => ({ id, here: ra() < world.traits[id].attend || world.traits[id].entryWeek === w, tie: ra() }));
    let here = keyed.filter((x) => x.here).map((x) => x.id);
    if (here.length < 12) here = [...here, ...keyed.filter((x) => !x.here).sort((a, b) => a.tie - b.tie).slice(0, 12 - here.length).map((x) => x.id)];
    const plan: PlanPlayer[] = here.map((id) => {
      const r = rng(mix(seed, 'availability', w, id));
      const late = r() < cfg.lateRate ? 5 + 45 * r() : 0;
      const leave = r() < cfg.earlyRate ? cfg.sessionMinutes - (30 + 60 * r()) : null;
      return { id, arrival: at(w, late), departure: leave === null ? null : at(w, leave) };
    });

    const eng = SessionEngine.create(sid, ctx, ledger);
    eng.priorPairs = [...prior];
    const events: DomainEvent[] = [];
    let seq = 0;
    const setup = (b: object, m: number) => {
      const e = { id: `${sid}-c${seq}`, seq: ++seq, sessionId: sid, occurredAt: at(w, m), recordedAt: at(w, m), actor: 'lab', ...b } as DomainEvent;
      eng.apply(e);
      events.push(e);
    };
    setup({ type: 'session.configured', scheduledStart: at(w, 0), scheduledEnd: at(w, cfg.sessionMinutes), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: false }, -10);
    for (let c = 1; c <= cfg.courts; c++) setup({ type: 'court.windows_set', court: c, windows: [{ start: at(w, 0), end: at(w, cfg.sessionMinutes), status: 'confirmed', purpose: 'league' } as CourtWindow] }, -10);
    setup({ type: 'session.activated' }, 0);

    // Court-time accounting between consecutive events.
    const end = at(w, cfg.sessionMinutes);
    const time = { booked: cfg.courts * cfg.sessionMinutes, played: 0, called: 0, idleNoPlayers: 0, idleCutoff: 0, idleAvoidable: 0 };
    let lastT = at(w, 0);
    let snap = { playing: 0, called: 0, free: cfg.courts, ready: 0 };
    const account = (t: number) => {
      const upTo = Math.min(t, end);
      const dt = (upTo - lastT) / MINUTE;
      if (dt > 0) {
        time.played += snap.playing * dt;
        time.called += snap.called * dt;
        // Split the interval at the cutoff: a free court after it cannot start a full set.
        const cut = end - CUTOFF_MIN * MINUTE;
        const before = Math.max(0, (Math.min(upTo, cut) - lastT) / MINUTE);
        const after = dt - before;
        const fillable = Math.min(snap.free, Math.floor(snap.ready / 4));
        time.idleAvoidable += fillable * before;
        time.idleNoPlayers += (snap.free - fillable) * before;
        time.idleCutoff += snap.free * after;
        lastT = upTo;
      }
      let playing = 0;
      let called = 0;
      for (const c of Object.values(eng.state.courts)) {
        const m = c.matchId ? eng.state.matches[c.matchId] : null;
        if (m?.status === 'in_progress') playing++;
        else if (m?.status === 'reserved') called++;
      }
      // "Waiting" means assignable under the fairness ledger (present, ready and able to finish a set), not merely present.
      let ready = Object.values(eng.state.players).filter((p) => p.present && p.status === 'ready').length;
      if (eng.v2 && !eng.v2Error) {
        const now = Math.round(Math.min(t, end));
        const fre = eng.v2.clone();
        fre.advance(Math.max(now, fre.clock ?? now));
        ready = fre.assignable(now).length;
      }
      snap = { playing, called, free: cfg.courts - playing - called, ready };
    };

    const setsToday: Record<string, number> = {};
    const last: Record<string, { partner: string; won: boolean } | undefined> = {};
    const bySet = new Map<string, SetRecord>();
    const seenProposal = new Set<string>();
    try {
      runTrajectory(eng, plan, {
        rng: rng(mix(seed, 'trajectory', w)),
        endAt: end,
        restProbability: cfg.restRate,
        restMinMinutes: 10,
        restMaxMinutes: 25,
        transitionMinutes: cfg.transitionMinutes,
        durationMedian: 42,
        durationLogSd: 0.32,
        outcome: () => {
          throw new Error('lab sets are planned at the start');
        },
        planSet: (teams, _r, startedAt, matchId) => {
          const four = [...teams[0], ...teams[1]];
          // The result depends on who plays and how many sets they have played today, not on scheduling order.
          const r = rng(mix(seed, 'set', w, [...teams[0]].sort().join('+'), [...teams[1]].sort().join('+'), four.map((p) => setsToday[p] ?? 0).join('.')));
          const ps = playSet(world, w, [teams[0], teams[1]], four.map((p) => setsToday[p] ?? 0), r);
          const recorded = r() < cfg.misEntryRate ? misEntered(ps.score, r) : ps.score;
          const together = teams.filter(([a, b]) => last[a]?.partner === b && last[b]?.partner === a && last[a]!.won && last[b]!.won).length;
          const snapshot = eng.state.matches[matchId].snapshot as { engine?: string; ame?: { exact?: boolean } | null };
          const rec: SetRecord = { id: matchId, week: w, sessionId: sid, teams, truth: ps.score, recorded, plan: ps, startedAt, winnersTogether: together, snapshotEngine: snapshot.engine ?? null, exact: snapshot.ame?.exact ?? null };
          bySet.set(matchId, rec);
          for (const p of four) setsToday[p] = (setsToday[p] ?? 0) + 1;
          return { score: recorded, minutes: ps.minutes };
        },
        onDispatch: (recs, t, e, ms) => {
          if (!recs.proposals.length) return;
          const key = `${recs.basisVersion}@${t}`;
          if (seenProposal.has(key)) return;
          seenProposal.add(key);
          latency.push(ms);
          for (const p of recs.proposals) {
            const s = p.snapshot as { engine?: string; ame?: { exact?: boolean } | null };
            if (s.engine === 'v2-ame') ameProposals++;
            if (s.engine === 'v2-fre') fallbackProposals++;
            if (s.engine === 'v2-ame' && s.ame?.exact === false) approxProposals++;
          }
          // Protected players (passed over twice or more) must be served before anyone else when they can be.
          const chosen = new Set(recs.proposals.flatMap((p) => p.players));
          const prot = protectedWaiting(e, t);
          const left = prot.filter((p) => !chosen.has(p));
          if (left.length && [...chosen].some((p) => !prot.includes(p))) {
            const explained = left.filter((p) => recs.notes.some((n) => n.includes(p)));
            protectedInfeasible += explained.length;
            if (left.length > explained.length) {
              protectedBypass += left.length - explained.length;
              // The legacy rotation has no protected-priority rule; there this is a comparison, not a defect of V2.
              fail({ code: 'FRE-PROTECTED-BYPASS', severity: 'S2-fairness', kind: cfg.engine === 'v2' ? 'hard-invariant' : 'target', requirement: cfg.engine === 'v2' ? 'FRE protected priority (docs/04, docs/12)' : 'V2 protected priority measured on the legacy rotation, which does not implement it', session: sid, detail: `${left.filter((p) => !explained.includes(p)).join(',')} protected and waiting at minute ${Math.round((t - at(w, 0)) / MINUTE)} but not chosen, with no stated reason` });
            }
          }
        },
        onEvent: (e) => {
          account(e.occurredAt);
          events.push(e);
          if (e.type === 'match.completed' && e.score) {
            const rec = bySet.get(e.matchId);
            if (rec) {
              const aWon = rec.recorded.gamesA > rec.recorded.gamesB;
              rec.teams.forEach((t, side) => t.forEach((p, i) => (last[p] = { partner: t[1 - i], won: (side === 0) === aWon })));
            }
          }
        },
        assertInvariants: true,
        idPrefix: `${sid}-`,
        actor: 'lab-organizer',
      });
    } catch (err) {
      fail({ code: 'ENGINE-EXCEPTION', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'No double booking; engine must not throw', session: sid, detail: String((err as Error).message).slice(0, 300) });
    }
    account(end + 1);

    // Scorekeeper corrections after the session, the way the organizer does it: reopen with a reason,
    // replace the mis-keyed score by a revision, close again.
    let cseq = eng.state.lastSeq;
    const act = (cmd: Parameters<typeof decide>[0], when: number) => {
      const d = decide(cmd, { engine: eng, now: when, actor: 'lab-organizer', newId: () => `${sid}-x${cseq}`, form: {} });
      for (const ne of d.events as NewEvent[]) {
        const e = { ...ne, id: `${sid}-k${cseq + 1}`, seq: ++cseq, sessionId: sid, recordedAt: when, actor: 'lab-organizer' } as DomainEvent;
        eng.apply(e);
        events.push(e);
      }
    };
    const wrong = [...bySet.values()].filter((rec) => {
      const m = eng.state.matches[rec.id];
      return m && m.status === 'completed' && countsInStandings(m) && (rec.recorded.gamesA !== rec.truth.gamesA || rec.recorded.gamesB !== rec.truth.gamesB);
    });
    if (wrong.length) {
      let when = Math.max(end, eng.state.clock) + 10 * MINUTE;
      try {
        act({ type: 'reopen', reason: 'Lab: correct mis-keyed scores' }, when);
        for (const rec of wrong) {
          when += MINUTE;
          act({ type: 'correctResult', matchId: rec.id, score: rec.truth, reason: 'Lab: mis-keyed score corrected' }, when);
          corrections++;
        }
        act({ type: 'close' }, when + MINUTE);
      } catch (err) {
        fail({ code: 'COMP-CORRECTION-REFUSED', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'Score corrections by revision (docs/16)', session: sid, detail: String((err as Error).message).slice(0, 200) });
      }
    }

    engines[sid] = eng;
    logs.push({ sessionId: sid, scheduledStart: at(w, 0), events });
    for (const id of eng.state.matchOrder) {
      const m = eng.state.matches[id];
      if (m.kind === 'ranked' && m.teams && m.startedAt !== null) prior.push({ at: m.startedAt, teams: m.teams });
    }
    for (const rec of bySet.values()) sets.push(rec);

    // ---- per-session checks and measures
    if (eng.v2Error) {
      v2Errors++;
      fail({ code: 'FRE-LEDGER-LOST', severity: 'S2-fairness', kind: 'hard-invariant', requirement: 'V2 ledger follows every event', session: sid, detail: eng.v2Error });
    }
    if (eng.state.status !== 'closed') fail({ code: 'OPS-NOT-CLOSED', severity: 'S4-operations', kind: 'hard-invariant', requirement: 'Session closes', session: sid, detail: eng.state.status });
    try {
      assertNoOverlap(eng);
    } catch (err) {
      fail({ code: 'OPS-DOUBLE-BOOKING', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'No double booking', session: sid, detail: String((err as Error).message) });
    }
    for (const p of Object.values(eng.state.players)) {
      const attended = p.intervals.reduce((s, iv) => s + ((iv.end ?? end) - iv.start) / MINUTE, 0);
      const sum = p.readyWait + p.reservedWait + p.rankedPlay + p.coachPlay + p.partialPlay + p.rest;
      if (Math.abs(attended - sum) > 1e-6) fail({ code: 'FRE-TIME-RECONCILE', severity: 'S2-fairness', kind: 'hard-invariant', requirement: 'Attended time = wait + play + rest', session: sid, detail: `${p.id}: attended ${attended.toFixed(3)} vs accounted ${sum.toFixed(3)}` });
    }
    const started = Object.values(eng.state.matches).filter((m) => m.startedAt !== null);
    const startsOf = (id: string) => started.filter((m) => m.kind === 'ranked' && m.players.includes(id)).length;
    const full = plan.filter((p) => p.arrival === at(w, 0) && p.departure === null && eng.state.players[p.id] && eng.state.players[p.id].rest === 0).map((p) => p.id);
    const fullStarts = full.map(startsOf);
    const spread = fullStarts.length ? Math.max(...fullStarts) - Math.min(...fullStarts) : null;
    const courtMin = (id: string) => started.filter((m) => m.players.includes(id)).reduce((s, m) => s + ((m.endedAt ?? end) - m.startedAt!) / MINUTE, 0);
    const fullMin = full.map(courtMin);
    const minuteSpread = fullMin.length ? Math.max(...fullMin) - Math.min(...fullMin) : null;
    // Sets in which at least three of the four had also shared their previous set (the same group going straight back on).
    const prevSet: Record<string, string[]> = {};
    let sameGroup = 0;
    const together = new Map<string, number>();
    const startedRanked = started.filter((m) => m.kind === 'ranked').sort((a, b) => a.startedAt! - b.startedAt!);
    for (const m of startedRanked) {
      const overlap = Math.max(...m.players.map((p) => (prevSet[p] ? m.players.filter((x) => prevSet[p].includes(x)).length : 0)));
      if (overlap >= 3) sameGroup++;
      for (const p of m.players) prevSet[p] = m.players;
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
        const k = m.players[i] < m.players[j] ? `${m.players[i]}|${m.players[j]}` : `${m.players[j]}|${m.players[i]}`;
        together.set(k, (together.get(k) ?? 0) + 1);
      }
    }
    const v2 = v2LedgerView(eng, end);
    const debts = v2 && !v2.error ? v2.players.filter((p) => p.expectedMin > 0) : [];
    const usable = time.booked - time.idleNoPlayers - time.idleCutoff;
    // Longest run of sets a player played back to back (next set called within 3 minutes of the last one ending).
    let maxConsecutive = 0;
    for (const id of here) {
      const mine = started.filter((m) => m.players.includes(id)).sort((a, b) => a.startedAt! - b.startedAt!);
      let run = 0;
      let prevEnd = -Infinity;
      for (const m of mine) {
        run = m.reservedAt - prevEnd <= 3 * MINUTE ? run + 1 : 1;
        prevEnd = m.endedAt ?? end;
        maxConsecutive = Math.max(maxConsecutive, run);
      }
    }
    const waits = Object.values(eng.state.players).filter((p) => p.intervals.length).map((p) => p.readyWait);
    sessions.push({
      session: sid,
      week: w + 1,
      attendance: here.length,
      late: plan.filter((p) => p.arrival > at(w, 0)).length,
      leftEarly: plan.filter((p) => p.departure !== null).length,
      setsCompleted: Object.values(eng.state.matches).filter((m) => m.kind === 'ranked' && countsInStandings(m)).length,
      setsInterrupted: Object.values(eng.state.matches).filter((m) => m.status === 'interrupted').length,
      fullWindowPlayers: full.length,
      startSpreadFullWindow: spread,
      courtMinuteSpreadFullWindow: minuteSpread,
      sameGroupShare: startedRanked.length ? sameGroup / startedRanked.length : null,
      maxSetsSharedByTwoPlayers: together.size ? Math.max(...together.values()) : null,
      maxConsecutiveSets: maxConsecutive,
      waitTotalMeanMin: mean(waits),
      waitTotalMaxMin: waits.length ? Math.max(...waits) : null,
      absTimeDebtMeanMin: mean(debts.map((p) => Math.abs(p.timeDebtMin))),
      absTimeDebtMaxMin: debts.length ? Math.max(...debts.map((p) => Math.abs(p.timeDebtMin))) : null,
      absMatchDebtMax: debts.length ? Math.max(...debts.map((p) => Math.abs(p.matchDebt))) : null,
      utilizationBooked: time.played / time.booked,
      utilizationUsable: usable > 0 ? time.played / usable : null,
      idleAvoidableMin: time.idleAvoidable,
      idleCutoffMin: time.idleCutoff,
      idleNoPlayersMin: time.idleNoPlayers,
      calledNotStartedMin: time.called,
    });
    if (time.idleAvoidable > 1e-6) fail({ code: 'FRE-AVOIDABLE-IDLE', severity: 'S4-operations', kind: 'target', requirement: 'No free court while four players wait and a set can start', session: sid, detail: `${time.idleAvoidable.toFixed(1)} court-minutes` });
    if (usable > 0 && time.played / usable < 0.9) fail({ code: 'FRE-UTILIZATION', severity: 'S4-operations', kind: 'target', requirement: '>= 90% usable court utilization (docs/08, candidate)', session: sid, detail: `${((100 * time.played) / usable).toFixed(1)}% usable, ${((100 * time.played) / time.booked).toFixed(1)}% booked` });
    if (spread !== null && spread > 1) fail({ code: 'FRE-START-SPREAD', severity: 'S2-fairness', kind: 'target', requirement: 'One-match opportunity disparity among full-window players where feasible (candidate)', session: sid, detail: `starts ${fullStarts.join(',')} among ${full.length} full-window players; court minutes ${fullMin.map((x) => Math.round(x)).join(',')}; ${here.length} attended` });
    const worstPair = together.size ? Math.max(...together.values()) : 0;
    if (worstPair >= 5) fail({ code: 'AME-SAME-GROUP', severity: 'S4-operations', kind: 'target', requirement: 'Partner and opponent variety (docs/03; player criticism "always the same people")', session: sid, detail: `two players shared a court in ${worstPair} sets of one session; ${sameGroup} of ${startedRanked.length} sets were mostly the previous group; ${here.length} attended` });
  }
  configureAmeRuntime(null);

  // ---- recovery: a full replay of the recorded events must rebuild exactly the same season
  const fingerprint = (r: { engines: Record<string, SessionEngine>; ledger: Record<string, LedgerEntry> }) =>
    hash53(
      JSON.stringify(
        logs.map((l) => {
          const s = r.engines[l.sessionId].state;
          return [s.status, s.matchOrder.map((id) => [id, s.matches[id].status, s.matches[id].players, currentResult(s.matches[id])?.score ?? null]), Object.values(s.players).map((p) => [p.id, Math.round(p.readyWait * 1000), Math.round(p.rankedPlay * 1000)])];
        }),
      ) + JSON.stringify(Object.entries(r.ledger).sort()),
    );
  let replayEqual = false;
  let replay = { ledger, engines, order: logs.map((l) => l.sessionId) };
  try {
    const again = replaySeason(ctx, logs);
    replayEqual = fingerprint(again) === fingerprint({ engines, ledger });
    if (!replayEqual) fail({ code: 'OPS-REPLAY-MISMATCH', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'Restart recovery: replay rebuilds the same state (docs/16)', session: null, detail: 'state after replay differs from the state the session ended in' });
    else replay = again;
  } catch (err) {
    fail({ code: 'OPS-REPLAY-FAILED', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'Restart recovery: replay rebuilds the same state (docs/16)', session: null, detail: String((err as Error).message).slice(0, 300) });
  }

  // ---- competition: every counted win is one point, recounted from the generator's own record
  const comp: CompMatch[] = [];
  for (const l of logs) {
    const s = replay.engines[l.sessionId].state;
    const date = new Date(l.scheduledStart + 8 * 3600_000).toISOString().slice(0, 10);
    for (const id of s.matchOrder) {
      const m = s.matches[id];
      if (!countsInStandings(m) || !m.teams) continue;
      const r = currentResult(m)!;
      comp.push({ id: m.id, sessionId: l.sessionId, date, teams: [m.teams[0], m.teams[1]], gamesA: r.score!.gamesA, gamesB: r.score!.gamesB, preSkill: null });
    }
  }
  const truthOf = new Map(sets.map((s) => [s.id, s]));
  const ownWins: Record<string, number> = {};
  let illegal = 0;
  let wrongScore = 0;
  for (const m of comp) {
    if (!isLegal(m.gamesA, m.gamesB)) illegal++;
    const t = truthOf.get(m.id);
    if (!t || t.truth.gamesA !== m.gamesA || t.truth.gamesB !== m.gamesB) wrongScore++;
    const src = t?.truth ?? { gamesA: m.gamesA, gamesB: m.gamesB };
    for (const p of m.teams[src.gamesA > src.gamesB ? 0 : 1]) ownWins[p] = (ownWins[p] ?? 0) + 1;
  }
  if (illegal) fail({ code: 'COMP-ILLEGAL-SCORE', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'No invalid finalized score', session: null, detail: `${illegal} sets` });
  if (wrongScore) fail({ code: 'COMP-SCORE-NOT-CORRECTED', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'Final score equals the true score after correction', session: null, detail: `${wrongScore} sets` });
  if (new Set(comp.map((m) => m.id)).size !== comp.length) fail({ code: 'COMP-DUPLICATE-RESULT', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'No duplicate results', session: null, detail: 'a set id appears twice' });
  const board = pointsBoard(comp, world.ids);
  const pts = Object.fromEntries(board.rows.map((r) => [r.player, r.points]));
  const mismatch = world.ids.filter((p) => (pts[p] ?? 0) !== (ownWins[p] ?? 0));
  if (mismatch.length) fail({ code: 'COMP-POINTS-MISMATCH', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'One point per finalized ranked win (CLAUDE.md, docs/05)', session: null, detail: mismatch.map((p) => `${p}: board ${pts[p] ?? 0}, recount ${ownWins[p] ?? 0}`).join('; ') });
  if (board.rows.reduce((s, r) => s + r.points, 0) !== 2 * comp.length) fail({ code: 'COMP-POINT-TOTAL', severity: 'S1-integrity', kind: 'hard-invariant', requirement: 'Two points per set in total', session: null, detail: `${board.rows.reduce((s, r) => s + r.points, 0)} points for ${comp.length} sets` });
  // Session champions and how unequal their opportunity was.
  const champs = logs.map((l) => {
    const ms = comp.filter((m) => m.sessionId === l.sessionId);
    const b = pointsBoard(ms);
    const c = champions(b.rows);
    const played = b.rows.map((r) => r.played);
    const champPlayed = b.rows.filter((r) => c.includes(r.player)).map((r) => r.played);
    const sorted = [...played].sort((x, y) => x - y);
    return { session: l.sessionId, champions: c.length, championSets: champPlayed.length ? Math.max(...champPlayed) : null, medianSets: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null, maxSets: sorted.length ? sorted[sorted.length - 1] : null, minSets: sorted.length ? sorted[0] : null, topIsStrongestByTruth: c.length ? c.includes([...new Set(ms.flatMap((m) => m.teams.flat()))].sort((x, y) => world.skill[logs.indexOf(l)][y] - world.skill[logs.indexOf(l)][x])[0]) : null };
  });

  // ---- matchmaking as realized
  const counted = sets.filter((s) => comp.some((m) => m.id === s.id));
  const margin = (s: SetScore) => Math.abs(s.gamesA - s.gamesB);
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const partnerCount = new Map<string, number>();
  let repeatInSession = 0;
  let partnerships = 0;
  for (const l of logs) {
    const seen = new Map<string, number>();
    for (const s of sets.filter((x) => x.sessionId === l.sessionId))
      for (const t of s.teams) {
        const k = pairKey(t[0], t[1]);
        partnerships++;
        if (seen.has(k)) repeatInSession++;
        seen.set(k, (seen.get(k) ?? 0) + 1);
        partnerCount.set(k, (partnerCount.get(k) ?? 0) + 1);
      }
  }
  const winnersTogether = sets.reduce((s, x) => s + x.winnersTogether, 0);
  const afterWin = sets.reduce((s, x) => s + x.winnersTogether, 0);
  void afterWin;
  if (cfg.engine === 'v2' && winnersTogether > 0) fail({ code: 'AME-WINNERS-TOGETHER', severity: 'S2-fairness', kind: 'target', requirement: 'Split prior winning partners wherever feasible (CLAUDE.md)', session: null, detail: `${winnersTogether} pairs kept together in their next set` });
  const ame = {
    setsStarted: sets.length,
    closeShare: counted.length ? counted.filter((s) => margin(s.truth) <= 2).length / counted.length : null,
    blowoutShare: counted.length ? counted.filter((s) => Math.min(s.truth.gamesA, s.truth.gamesB) <= 1).length / counted.length : null,
    meanMarginGames: mean(counted.map((s) => margin(s.truth))),
    hiddenImbalanceMean: mean(sets.map((s) => Math.abs(s.plan.pTrue - 0.5))),
    winnersKeptTogether: winnersTogether,
    repeatPartnerInSessionShare: partnerships ? repeatInSession / partnerships : null,
    distinctPartnershipsShare: partnerships ? partnerCount.size / partnerships : null,
    proposalsAme: ameProposals,
    proposalsFallback: fallbackProposals,
    proposalsApproximate: approxProposals,
    latencyMsP50: q(latency, 0.5),
    latencyMsP95: q(latency, 0.95),
    latencyMsMax: latency.length ? Math.max(...latency) : null,
    scoreCounts: Object.fromEntries([...new Set(counted.map((s) => `${Math.max(s.truth.gamesA, s.truth.gamesB)}-${Math.min(s.truth.gamesA, s.truth.gamesB)}`))].sort().map((k) => [k, counted.filter((s) => `${Math.max(s.truth.gamesA, s.truth.gamesB)}-${Math.min(s.truth.gamesA, s.truth.gamesB)}` === k).length])),
  };

  // ---- rating candidate in shadow: frozen before each session, never shown to the scheduler
  const weekOf = new Map(logs.map((l, i) => [l.sessionId, i]));
  const toAcr = (m: CompMatch): AcrMatch => ({ id: m.id, week: weekOf.get(m.sessionId)!, teamA: [m.teams[0][0], m.teams[0][1]], teamB: [m.teams[1][0], m.teams[1][1]], gamesA: m.gamesA, gamesB: m.gamesB });
  const acrScore = new Scorer();
  const acrScoreLater = new Scorer();
  const coin = new Scorer();
  const eloOnline = { win: new Elo(false), score: new Elo(true) };
  const eloFrozen = { win: new Elo(false), score: new Elo(true) };
  const sc = { winOnline: new Scorer(), scoreOnline: new Scorer(), winFrozen: new Scorer(), scoreFrozen: new Scorer(), winFrozenLater: new Scorer(), scoreFrozenLater: new Scorer() };
  const cal = [0.5, 0.55, 0.6, 0.65, 0.7, 0.8, 0.9].map((from, i, a) => ({ from, to: a[i + 1] ?? 1.0000001, n: 0, p: 0, won: 0 }));
  const piMatches: PiMatch[] = [];
  const weekly: Record<string, unknown>[] = [];
  const trajectories: Record<string, unknown>[] = [];
  const fits: FitResult[] = [];
  let acrProblems = 0;
  let absentMoved = 0;
  let absentMoveSum = 0;
  let roseAfterLosingWeek = 0;
  let fellAfterWinningWeek = 0;
  let firstWeekMaxMove: number | null = null;
  const evidence: AcrMatch[] = [];
  for (let w = 0; w <= cfg.weeks; w++) {
    // Fit on everything before week w (w = weeks: the final state after the last session).
    let r: FitResult | null = null;
    try {
      r = fit(evidence, Math.min(w, cfg.weeks - 1), { ...DEFAULT_ACR_CONFIG, ...(cfg.acr ?? {}) });
      if (!r.converged || (!r.covarianceValid && evidence.length > 0)) {
        acrProblems++;
        fail({ code: 'ACR-FIT-INVALID', severity: 'S3-math', kind: 'hard-invariant', requirement: 'Official ACR validated and atomic: no publication from an unconverged fit', session: null, detail: `before week ${w + 1}: converged ${r.converged}, covariance ${r.covarianceValid}` });
      }
    } catch (err) {
      acrProblems++;
      fail({ code: 'ACR-FIT-THREW', severity: 'S3-math', kind: 'hard-invariant', requirement: 'Rating job must not fail', session: null, detail: String((err as Error).message).slice(0, 200) });
    }
    if (r) fits.push(r);
    if (r && w > 0) {
      // How well the estimate after week w tracks the hidden skill of that week.
      const ids = Object.keys(r.players).filter((p) => r!.players[p].sets > 0);
      const est = ids.map((p) => r!.players[p].x);
      const tru = ids.map((p) => world.skill[w - 1][p]);
      const mE = mean(est) ?? 0;
      const mT = mean(tru) ?? 0;
      const withSigma = ids.filter((p) => r!.players[p].sigma !== null);
      const covered = withSigma.filter((p) => Math.abs(r!.players[p].x - mE - (world.skill[w - 1][p] - mT)) <= 1.96 * r!.players[p].sigma!).length;
      const prev = fits[fits.length - 2];
      const playedThisWeek = new Set(comp.filter((m) => weekOf.get(m.sessionId) === w - 1).flatMap((m) => m.teams.flat()));
      if (prev) {
        for (const p of Object.keys(prev.players)) {
          if (!(p in r.players)) continue;
          const dx = r.players[p].x - prev.players[p].x;
          if (!playedThisWeek.has(p) && prev.players[p].sets > 0) {
            if (Math.abs(dx) > 1e-6) absentMoved++;
            absentMoveSum += Math.abs(dx);
          }
        }
      }
      for (const p of playedThisWeek) {
        const ms = comp.filter((m) => weekOf.get(m.sessionId) === w - 1 && m.teams.flat().includes(p));
        const wins = ms.filter((m) => m.teams[m.gamesA > m.gamesB ? 0 : 1].includes(p)).length;
        const before = prev?.players[p]?.x ?? 0;
        const dx = (r.players[p]?.x ?? 0) - before;
        if (wins * 2 < ms.length && dx > 1e-6) roseAfterLosingWeek++;
        if (wins * 2 > ms.length && dx < -1e-6) fellAfterWinningWeek++;
      }
      if (w === 1) firstWeekMaxMove = ids.length ? Math.max(...ids.map((p) => Math.abs(r!.players[p].rating - 1))) : null;
      weekly.push({ afterWeek: w, ratedPlayers: ids.length, spearmanHidden: spearman(est, tru), pearsonHidden: pearson(est, tru), rmseCentered: ids.length ? Math.sqrt(mean(ids.map((p) => (r!.players[p].x - mE - (world.skill[w - 1][p] - mT)) ** 2))!) : null, interval95Coverage: withSigma.length ? covered / withSigma.length : null, meanSigma: mean(withSigma.map((p) => r!.players[p].sigma!)), maxAbsRatingMove: ids.length ? Math.max(...ids.map((p) => Math.abs(r!.players[p].rating - (prev?.players[p]?.rating ?? 1)))) : null });
      for (const p of ids) trajectories.push({ player: p, archetype: world.traits[p].archetype, afterWeek: w, hiddenSkill: world.skill[w - 1][p], estimate: r.players[p].x, candidateRating: r.players[p].rating, sigma: r.players[p].sigma, sets: r.players[p].sets, status: r.players[p].status });
    }
    if (w === cfg.weeks) break;
    const ms = comp.filter((m) => weekOf.get(m.sessionId) === w);
    const frozenD = { win: new Map<string, number>(), score: new Map<string, number>() };
    for (const m of ms) {
      const a: [string, string] = [m.teams[0][0], m.teams[0][1]];
      const b: [string, string] = [m.teams[1][0], m.teams[1][1]];
      const won = m.gamesA > m.gamesB ? 1 : 0;
      const known = r ? [...a, ...b].some((p) => p in r!.players) : false;
      const p = r && known ? r.predictSetWin(a, b) : r ? 0.5 : null;
      piMatches.push({ id: m.id, teams: m.teams, gamesA: m.gamesA, gamesB: m.gamesB, qA: p });
      coin.add(0.5, won);
      if (p !== null) {
        acrScore.add(p, won);
        if (w > 0) acrScoreLater.add(p, won);
        const fav = Math.max(p, 1 - p);
        const bin = cal.find((c) => fav >= c.from && fav < c.to)!;
        bin.n++;
        bin.p += fav;
        bin.won += Math.abs(p - 0.5) < 1e-9 ? 0.5 : p >= 0.5 ? won : 1 - won;
      }
      const t = { teams: m.teams as unknown as Teams };
      const s = { gamesA: m.gamesA, gamesB: m.gamesB };
      sc.winOnline.add(eloOnline.win.predict(t), won);
      sc.scoreOnline.add(eloOnline.score.predict(t), won);
      eloOnline.win.update(t, s);
      eloOnline.score.update(t, s);
      sc.winFrozen.add(eloFrozen.win.predict(t), won);
      sc.scoreFrozen.add(eloFrozen.score.predict(t), won);
      if (w > 0) {
        sc.winFrozenLater.add(eloFrozen.win.predict(t), won);
        sc.scoreFrozenLater.add(eloFrozen.score.predict(t), won);
      }
      frozenD.win.set(m.id, eloFrozen.win.d(t));
      frozenD.score.set(m.id, eloFrozen.score.d(t));
    }
    // The frozen comparators learn only after the session, like the weekly rating.
    for (const m of ms) {
      const t = { teams: m.teams as unknown as Teams };
      const s = { gamesA: m.gamesA, gamesB: m.gamesB };
      eloFrozen.win.update(t, s, frozenD.win.get(m.id));
      eloFrozen.score.update(t, s, frozenD.score.get(m.id));
    }
    for (const m of ms) evidence.push(toAcr(m));
  }

  // ---- Performance Index (experimental): team-result residual against the frozen predictions
  const pi = performanceIndex(piMatches, world.ids).filter((r) => r.available);
  const later = performanceIndex(piMatches.filter((m) => weekOf.get(comp.find((c) => c.id === m.id)!.sessionId)! > 0), world.ids).filter((r) => r.available);
  const finalFit = fits[fits.length - 1];
  const lastSkill = world.skill[cfg.weeks - 1];
  const piOut = {
    version: PI_VERSION,
    players: pi.length,
    meanPi: mean(pi.map((r) => r.pi!)),
    sdPi: pi.length > 1 ? Math.sqrt(mean(pi.map((r) => (r.pi! - mean(pi.map((x) => x.pi!))!) ** 2))!) : null,
    meanSetsPerPlayer: mean(pi.map((r) => r.n)),
    missingPredictions: piMatches.filter((m) => m.qA === null || m.qA === undefined).length,
    // After week 1 the predictions carry information; before that every q is exactly 0.5.
    laterPlayers: later.length,
    laterFlaggedShare: later.length ? later.filter((r) => r.se! > 0 && Math.abs(r.pi!) > 2 * r.se!).length / later.length : null,
    laterCorrWithHiddenSkill: pearson(later.map((r) => r.pi!), later.map((r) => lastSkill[r.player])),
    laterCorrWithUnderRating: finalFit ? pearson(later.map((r) => r.pi!), later.map((r) => lastSkill[r.player] - (fits[1]?.players[r.player]?.x ?? 0))) : null,
    week1CorrWithHiddenSkill: (() => {
      const first = performanceIndex(piMatches.filter((m) => weekOf.get(comp.find((c) => c.id === m.id)!.sessionId)! === 0)).filter((r) => r.available);
      return pearson(first.map((r) => r.pi!), first.map((r) => world.skill[0][r.player]));
    })(),
    byArchetype: Object.fromEntries([...new Set(later.map((r) => world.traits[r.player].archetype))].sort().map((a) => [a, mean(later.filter((r) => world.traits[r.player].archetype === a).map((r) => r.pi!))])),
  };

  const m = computeMetrics(ctx, replay);
  const result = {
    seed,
    engine: cfg.engine,
    generator: cfg.generator,
    versions: { labModel: LAB_MODEL_VERSION, acr: ACR_MODEL_VERSION, pi: PI_VERSION, rotationEngine: rules.rotationEngine ?? 'legacy' },
    sessions,
    competition: { sets: comp.length, points: board.rows.reduce((s, r) => s + r.points, 0), corrections, champions: champs, replayEqual, reconciles: m.totals.reconciles },
    fre: { protectedBypass, protectedInfeasible, v2Errors, waitP50: m.waitP50, waitP90: m.waitP90, waitMax: m.waitMax, giniPerEligibleHour: m.giniPerEligibleHour, seasonCohortGap: m.seasonCohortGap, repeatPartnerRateSeason: m.repeatPartnerRate },
    ame,
    acr: {
      problems: acrProblems,
      all: acrScore.out(),
      weeks2plus: acrScoreLater.out(),
      coin: coin.out(),
      eloWinOnline: sc.winOnline.out(),
      eloScoreOnline: sc.scoreOnline.out(),
      eloWinFrozen: sc.winFrozen.out(),
      eloScoreFrozen: sc.scoreFrozen.out(),
      eloWinFrozenWeeks2plus: sc.winFrozenLater.out(),
      eloScoreFrozenWeeks2plus: sc.scoreFrozenLater.out(),
      calibration: cal.map((c) => ({ from: c.from, to: Math.min(1, c.to), sets: c.n, predictedSum: c.p, wonSum: c.won })),
      weekly,
      absentPlayersMoved: absentMoved,
      absentMoveAbsSum: absentMoveSum,
      roseAfterLosingWeek,
      fellAfterWinningWeek,
      firstWeekMaxRatingMove: firstWeekMaxMove,
    },
    pi: piOut,
    failures,
  };
  const { latencyMsP50: _a, latencyMsP95: _b, latencyMsMax: _c, ...ameStable } = ame;
  const digest = hash53(JSON.stringify({ ...result, ame: ameStable }));
  return { result: { ...result, digest }, trajectories, events: cfg.keepEvents ? logs : null, sets: cfg.keepEvents ? sets.map((s) => ({ id: s.id, week: s.week + 1, teams: s.teams, score: s.truth, firstKeyed: s.recorded, hiddenDifference: s.plan.d, minutes: s.plan.minutes, engine: s.snapshotEngine, exact: s.exact })) : null };
}
