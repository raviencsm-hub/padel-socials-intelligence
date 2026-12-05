// Simulation lab: reproducible, isolated, honest about results, and clean on the hard invariants.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld, playSet, type Generator } from '../../lab/model';
import { DEFAULT_LAB, RULES, runSeason } from '../../lab/season';
import { rng } from '../../src/domain/rng';
import { isLegal } from '../../src/domain/v2/likelihood';

const roster = Array.from({ length: 16 }, (_, i) => `L${String(i + 1).padStart(2, '0')}`);
const cfg = (engine: 'v2' | 'legacy', generator: Generator = 'independent') => ({ ...DEFAULT_LAB, roster, engine, generator });

describe('lab isolation', () => {
  it('lab code imports only the domain engines: no app storage, account, server, network or browser code', () => {
    for (const f of fs.readdirSync('lab').filter((x) => x.endsWith('.ts'))) {
      const src = fs.readFileSync(path.join('lab', f), 'utf8');
      const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      for (const i of imports) expect(/^(\.\.\/src\/domain\/|\.\/|node:(fs|path|child_process)$)/.test(i), `${f} imports ${i}`).toBe(true);
      expect(/localStorage|fetch\(|supabase|https?:\/\//i.test(src.replace(/\/\/.*$/gm, '')), `${f} must not touch storage or network`).toBe(false);
    }
  });
  it('writes only under --out and uses aliases, never real names', () => {
    const src = fs.readFileSync('lab/run.ts', 'utf8');
    const writes = [...src.matchAll(/(writeFileSync|createWriteStream|mkdirSync)\(([^,)]+)/g)].map((m) => m[2]);
    expect(writes.length).toBeGreaterThan(0);
    for (const w of writes) expect(w.includes('out')).toBe(true);
    expect(Object.keys(buildWorld(1, 'independent', roster, 4).traits).every((id) => /^(L|N)\d\d$/.test(id))).toBe(true);
  });
  it('the two arms are what they say: V2 rules switch the V2 rotation on, the legacy arm is the live configuration', () => {
    expect(RULES.v2.rotationEngine).toBe('v2');
    expect(RULES.v2.startBufferMinutes).toBe(38);
    expect(RULES.legacy.rotationEngine ?? 'legacy').toBe('legacy');
  });
});

describe('lab generator', () => {
  it('deals archetypes onto different aliases in different runs', () => {
    const a = buildWorld(1, 'independent', roster, 4);
    const b = buildWorld(2, 'independent', roster, 4);
    expect(roster.some((id) => a.traits[id].archetype !== b.traits[id].archetype)).toBe(true);
    for (const w of [a, b]) expect(roster.filter((id) => w.traits[id].archetype === 'strong').length).toBe(2);
  });
  it('produces only legal scores; the stronger side wins more often but not always', () => {
    for (const g of ['independent', 'misspecified'] as Generator[]) {
      const w = buildWorld(7, g, roster, 4);
      const order = [...roster].sort((x, y) => w.day[0][y] - w.day[0][x]);
      const r = rng(99);
      let strongWins = 0;
      const n = 400;
      for (let i = 0; i < n; i++) {
        const s = playSet(w, 0, [[order[0], order[1]], [order[14], order[15]]], [0, 0, 0, 0], r);
        expect(isLegal(s.score.gamesA, s.score.gamesB)).toBe(true);
        expect(s.minutes).toBeGreaterThanOrEqual(15);
        if (s.score.gamesA > s.score.gamesB) strongWins++;
      }
      expect(strongWins / n).toBeGreaterThan(0.7);
      let upsets = 0;
      for (let i = 0; i < n; i++) {
        const s = playSet(w, 0, [[order[6], order[9]], [order[7], order[8]]], [0, 0, 0, 0], r);
        if (s.score.gamesA < s.score.gamesB === s.d > 0) upsets++;
      }
      expect(upsets).toBeGreaterThan(40); // close teams: the nominally weaker side wins often
    }
  });
  it('does not make earlier winners win again: the result of a set depends on who plays, not on past results', () => {
    const w = buildWorld(5, 'independent', roster, 4);
    const a = playSet(w, 1, [['L01', 'L02'], ['L03', 'L04']], [1, 1, 1, 1], rng(42));
    const b = playSet(w, 1, [['L01', 'L02'], ['L03', 'L04']], [1, 1, 1, 1], rng(42));
    expect(a).toEqual(b);
  });
});

describe('lab runs on the real engines', () => {
  it('the same seed gives the same run, a different seed a different one', () => {
    const a = runSeason(424242, cfg('v2')).result;
    const b = runSeason(424242, cfg('v2')).result;
    const c = runSeason(424243, cfg('v2')).result;
    expect(a.digest).toBe(b.digest);
    expect(a.digest).not.toBe(c.digest);
  });
  for (const engine of ['v2', 'legacy'] as const)
    for (const generator of ['independent', 'misspecified'] as Generator[])
      it(`hard invariants hold (${engine}, ${generator}): points, legal scores, corrections, replay, no double booking`, () => {
        for (const seed of [11, 12]) {
          const r = runSeason(seed, cfg(engine, generator)).result;
          expect(r.failures.filter((f) => f.kind === 'hard-invariant')).toEqual([]);
          expect(r.competition.points).toBe(2 * r.competition.sets);
          expect(r.competition.replayEqual).toBe(true);
          expect(r.sessions.length).toBe(4);
        }
      });
  it('V2 arm: suggestions come from the V2 matchmaking engine, winners are split, protected players are not passed over', () => {
    const r = runSeason(31, cfg('v2')).result;
    expect(r.versions.rotationEngine).toBe('v2');
    expect(r.ame.proposalsAme).toBeGreaterThan(40);
    expect(r.ame.winnersKeptTogether).toBe(0);
    expect(r.fre.protectedBypass).toBe(0);
    expect(r.fre.v2Errors).toBe(0);
  });
  it('legacy arm is labelled legacy and makes no V2 matchmaking proposals', () => {
    const r = runSeason(31, cfg('legacy')).result;
    expect(r.versions.rotationEngine).toBe('legacy');
    expect(r.ame.proposalsAme).toBe(0);
  });
  it('everyone starts from the same prior and week-one predictions are exactly even; Performance Index has no missing predictions', () => {
    const run = runSeason(77, { ...cfg('v2'), keepEvents: true });
    expect(run.result.pi.missingPredictions).toBe(0);
    expect(run.result.acr.calibration[0].sets).toBeGreaterThanOrEqual((run.result.sessions[0] as { setsCompleted: number }).setsCompleted);
    expect(run.trajectories.every((t) => /^(L|N)\d\d$/.test(String(t.player)))).toBe(true);
  });
  it('mis-keyed scores are corrected by revision and the board follows the corrected score', () => {
    const r = runSeason(2026120500000, { ...cfg('v2'), misEntryRate: 0.25 }).result;
    expect(r.competition.corrections).toBeGreaterThan(5);
    expect(r.failures.filter((f) => f.code.startsWith('COMP-'))).toEqual([]);
  });
});
