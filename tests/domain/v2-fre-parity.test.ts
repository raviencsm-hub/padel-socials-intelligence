// Parity of the TypeScript Fair Rotation Engine with the Python reference (reference-engine/v2/mmc_ref/fre.py).
// 40 random session scripts; after every step the priority order, fairness tiers, fair selection and startable
// courts must be identical, and the exact ledgers (fractions) must match wherever the fixture records them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hash53, Rng } from '../../src/domain/v2/det';
import { Frac } from '../../src/domain/v2/frac';
import { FairnessError, FreSession, conservativeDurationMin } from '../../src/domain/v2/fre';

const cases = JSON.parse(readFileSync('fixtures/fre_vectors.json', 'utf8')) as any[];

function apply(s: FreSession, op: string, a: any[]) {
  switch (op) {
    case 'check_in': return s.checkIn(a[0], a[1]);
    case 'rest': return s.rest(a[0], a[1]);
    case 'return_': return s.returnFromRest(a[0], a[1]);
    case 'depart': return s.depart(a[0], a[1]);
    case 'set_planned_departure': return s.setPlannedDeparture(a[0], a[1], a[2]);
    case 'decline': return s.decline(a[0], a[1]);
    case 'cancel': return s.cancel(a[0], a[1]);
    case 'expire_grace': return void s.expireGrace(a[0]);
    case 'block_court': return s.blockCourt(a[0], a[1], a[2]);
    case 'set_windows': return s.setWindows(a[0], a[1], a[2]);
    case 'pause': return s.pause(a[0], a[1]);
    case 'resume': return s.resume(a[0]);
    case 'advance': return s.advance(a[0]);
    case 'confirm': return s.confirm(a[0], a[1], a[2], a[3], a[4], a[5]);
    case 'start': return s.start(a[0], a[1]);
    case 'finish': return s.finish(a[0], a[1], a[2], a[3], a[4]);
    default: throw new Error(`unknown op ${op}`);
  }
}

describe('V2 Fair Rotation Engine: TypeScript equals the Python reference', () => {
  let steps = 0;
  let reports = 0;
  for (const [i, c] of cases.entries())
    it(`scenario ${i}: ${c.setup.players.length} players, ${c.setup.courts.length} courts, ${c.steps.length} steps`, () => {
      const s = new FreSession({ cutoffMin: c.setup.cutoff, openingHistory: c.setup.opening_history, seed: c.setup.seed });
      for (const [id, wins] of c.setup.courts) s.addCourt(id, wins);
      for (const id of c.setup.players) s.addPlayer(id);
      for (const [k, st] of c.steps.entries()) {
        let failed: string | null = null;
        try {
          apply(s, st.op, st.args);
        } catch (e) {
          if (!(e instanceof FairnessError)) throw e;
          failed = 'FairnessError';
        }
        const where = `step ${k} ${st.op}`;
        expect(!!failed, where).toBe(!!st.error); // the same requests are refused
        const t = st.after.t;
        const order = s.priorityOrder(t);
        expect(order, where).toEqual(st.after.order);
        expect(Object.fromEntries(order.map((q) => [q, s.fairnessTier(q, t)])), where).toEqual(st.after.tiers);
        expect(s.startableCourts(t), where).toEqual(st.after.startable);
        expect(s.selectFair(t), where).toEqual(st.after.select);
        if (st.after.report) {
          expect(s.report(t), where).toEqual(st.after.report);
          reports++;
        }
        steps++;
      }
    });
  it('covered a meaningful number of steps and exact ledger reports', () => {
    expect(steps).toBeGreaterThan(1500);
    expect(reports).toBeGreaterThan(300);
  });
});

describe('portable determinism and exact arithmetic', () => {
  it('hash and generator match the reference values', () => {
    // values produced by reference-engine/v2/mmc_ref/det.py
    expect(hash53('fx1|0|p03')).toBe(REF.h1);
    expect(hash53('Monday Morning Crew — ñ', 7)).toBe(REF.h2);
    const r = new Rng(12345);
    expect([r.nextU32(), r.nextU32(), r.below(10), r.below(1000)]).toEqual(REF.rng);
    const xs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    new Rng(99).shuffle(xs);
    expect(xs).toEqual(REF.shuffle);
    expect(new Rng(5).sample(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 3)).toEqual(REF.sample);
  });
  it('buckets floor exactly, including negatives (W6)', () => {
    const q = new Frac(1, 4);
    expect(new Frac(50, 100).bucket(q)).toBe(2);
    expect(new Frac(62, 100).bucket(q)).toBe(2);
    expect(new Frac(125, 100).bucket(q)).toBe(5);
    expect(new Frac(-1, 100).bucket(q)).toBe(-1);
    expect(new Frac(12).bucket(new Frac(5))).toBe(2);
  });
  it('conservative duration uses the quantile only with enough samples (W9)', () => {
    expect(conservativeDurationMin(Array(29).fill(40))).toBe(38);
    expect(conservativeDurationMin(Array.from({ length: 30 }, (_, i) => 30 + i))).toBeCloseTo(30 + 0.9 * 29, 9);
  });
});

const REF = JSON.parse(readFileSync('fixtures/det_vectors.json', 'utf8'));
