import { decide, recommend, type Command } from '../../src/domain/decide';
import { SessionEngine, defaultContext, type SeasonContext } from '../../src/domain/engine';
import { replaySeason, type SessionLog } from '../../src/domain/replay';
import { MINUTE, type CourtWindow, type DomainEvent, type EventBody } from '../../src/domain/types';

export const T0 = Date.UTC(2026, 10, 9, 2, 0); // 10:00 Asia/Manila
export const at = (min: number) => T0 + min * MINUTE;
export const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);

export function win(startMin: number, endMin: number, status: CourtWindow['status'] = 'confirmed', purpose: CourtWindow['purpose'] = 'league'): CourtWindow {
  return { start: at(startMin), end: at(endMin), status, purpose };
}

/** In-memory harness that drives the real decider + engine and keeps the event log. */
export class Harness {
  events: DomainEvent[] = [];
  eng: SessionEngine;
  seq = 0;
  n = 0;
  constructor(
    public ctx: SeasonContext = defaultContext(Object.fromEntries(ids(30).map((id) => [id, `Player ${id}`]))),
    public sessionId = 's1',
  ) {
    this.eng = SessionEngine.create(sessionId, ctx);
  }
  raw(body: EventBody, minute: number) {
    const e = { ...body, id: `e${++this.n}`, seq: ++this.seq, sessionId: this.sessionId, occurredAt: at(minute), recordedAt: at(minute), actor: 'tester' } as DomainEvent;
    this.eng.apply(e);
    this.events.push(e);
    return e;
  }
  /** Run a command through decide() at minute `now` and apply its events. */
  cmd(c: Command, now: number) {
    if (this.eng.state.started && at(now) > this.eng.state.clock) this.eng.advanceTo(at(now));
    const d = decide(c, { engine: this.eng, now: at(now), actor: 'tester', newId: () => `m${++this.n}`, events: this.events });
    const corrective = ['attendance.corrected', 'rest.backdated', 'participation.corrected'];
    for (const ne of d.events) {
      const e = { ...ne, id: `e${++this.n}`, seq: ++this.seq, sessionId: this.sessionId, recordedAt: at(now), actor: 'tester' } as DomainEvent;
      if (e.occurredAt < this.eng.state.clock || corrective.includes(e.type)) {
        this.events.push(e);
        const clock = this.eng.state.clock;
        this.eng = this.replay().engines[this.sessionId];
        if (clock > this.eng.state.clock) this.eng.advanceTo(clock);
      } else {
        this.eng.apply(e);
        this.events.push(e);
      }
    }
    return d;
  }
  replay(extra: SessionLog[] = []) {
    return replaySeason(this.ctx, [...extra, { sessionId: this.sessionId, scheduledStart: T0, events: this.events }]);
  }
  /** Standard setup: courts, configure, activate at minute 0, check in players. */
  static live(opts: { courts?: CourtWindow[][]; players?: string[]; ctx?: SeasonContext } = {}) {
    const h = new Harness(opts.ctx);
    h.raw({ type: 'session.configured', scheduledStart: at(0), scheduledEnd: at(240), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: false }, -60);
    (opts.courts ?? [[win(0, 240)], [win(0, 240)], [win(0, 240)]]).forEach((w, i) => w.length && h.raw({ type: 'court.windows_set', court: i + 1, windows: w }, -60));
    h.raw({ type: 'session.activated' }, 0);
    for (const p of opts.players ?? ids(8)) h.cmd({ type: 'checkIn', playerId: p }, 0);
    return h;
  }
  recs(now: number) {
    if (at(now) > this.eng.state.clock) this.eng.advanceTo(at(now));
    return recommend(this.eng, at(now));
  }
  /** Reserve the current recommendation for a court and return the match id. */
  reserveRec(court: number, now: number) {
    const r = this.recs(now);
    const p = r.proposals.find((x) => x.court === court);
    if (!p) throw new Error(`no proposal for court ${court}: ${JSON.stringify(r.idle)}`);
    return this.cmd({ type: 'reserve', kind: p.kind, court, players: p.players, teams: p.teams, basisVersion: r.basisVersion }, now).matchId!;
  }
  startRec(court: number, now: number) {
    const id = this.reserveRec(court, now);
    this.cmd({ type: 'start', matchId: id }, now);
    return id;
  }
  done(id: string, now: number, score: { gamesA: number; gamesB: number } | null = { gamesA: 6, gamesB: 3 }) {
    this.cmd({ type: 'complete', matchId: id, score }, now);
  }
  play(court: number, now: number, minutes: number, score = { gamesA: 6, gamesB: 3 }) {
    const id = this.reserveRec(court, now);
    this.cmd({ type: 'start', matchId: id }, now);
    this.cmd({ type: 'complete', matchId: id, score }, now + minutes);
    return id;
  }
}
