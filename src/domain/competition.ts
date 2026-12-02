// Competition and ranking engine, V2 (docs/05 COMP-002, docs/11 section 11.9, docs/12 section 12.3).
// TypeScript port of reference-engine/v2/mmc_ref/competition.py; parity is tested against
// fixtures/competition_vectors.json. Pure functions: no storage, no UI, no ratings computed here.
//
// One point per player on the winning team of each finalized valid ranked set. Nothing else earns points.
//   Points board:       wins, exact win rate, exact average game differential, opposition strength, shared place.
//   Performance board:  win rate first, for players with enough sets across enough sessions.
// Opposition strength is the mean frozen pre-match official latent skill of a player's opponents; if any
// player in a tied group lacks it, that tie-break is skipped for the whole group.

export interface CompMatch {
  id: string;
  sessionId: string;
  /** Session competition date, local, YYYY-MM-DD (not the upload or correction date). */
  date: string;
  teams: [string[], string[]];
  gamesA: number;
  gamesB: number;
  /** Frozen pre-match official latent skill per player, when an official rating was published. */
  preSkill?: Record<string, number> | null;
}

export type Period = { kind: 'all' } | { kind: 'session' | 'day' | 'week' | 'month'; key: string } | { kind: 'season'; start: string; end: string };

/** [numerator, denominator] in lowest terms, denominator positive. */
export type Frac = [number, number];

export interface BoardRow {
  player: string;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  points: number;
  gamesFor: number;
  gamesAgainst: number;
  sessions: number;
  winRate: Frac;
  avgDifferential: Frac;
  opposition: number | null;
  tieBreakSkipped: boolean;
}

const OPPOSITION_TOLERANCE = 1e-9;

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
const frac = (n: number, d: number): Frac => {
  const g = gcd(n, d) || 1;
  return [n / g, d / g];
};
/** Exact comparison of two fractions with positive denominators. */
const cmpFrac = (x: Frac, y: Frac): number => Math.sign(x[0] * y[1] - y[0] * x[1]);

/** Monday that starts the week containing the date. */
export function weekKey(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - sinceMonday);
  return d.toISOString().slice(0, 10);
}
export const monthKey = (date: string): string => date.slice(0, 7);

export function inPeriod(m: CompMatch, p: Period): boolean {
  switch (p.kind) {
    case 'all':
      return true;
    case 'session':
      return m.sessionId === p.key;
    case 'day':
      return m.date === p.key;
    case 'week':
      return weekKey(m.date) === p.key;
    case 'month':
      return monthKey(m.date) === p.key;
    case 'season':
      return p.start <= m.date && m.date < p.end;
  }
}

interface Tally {
  player: string;
  played: number;
  wins: number;
  gf: number;
  ga: number;
  sessions: Set<string>;
  opp: number[];
  oppMissing: boolean;
}

function tally(matches: CompMatch[], players: string[]): Map<string, Tally> {
  const t = new Map<string, Tally>();
  const get = (p: string) => {
    let r = t.get(p);
    if (!r) t.set(p, (r = { player: p, played: 0, wins: 0, gf: 0, ga: 0, sessions: new Set(), opp: [], oppMissing: false }));
    return r;
  };
  players.forEach(get);
  const seen = new Set<string>();
  for (const m of [...matches].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (seen.has(m.id)) throw new Error(`duplicate match ${m.id}`);
    seen.add(m.id);
    const sides: [string[], string[], number, number][] = [
      [m.teams[0], m.teams[1], m.gamesA, m.gamesB],
      [m.teams[1], m.teams[0], m.gamesB, m.gamesA],
    ];
    for (const [team, other, gf, ga] of sides)
      for (const p of team) {
        const r = get(p);
        r.played += 1;
        if (gf > ga) r.wins += 1;
        r.gf += gf;
        r.ga += ga;
        r.sessions.add(m.sessionId);
        const pre = m.preSkill;
        if (!pre || other.some((o) => !(o in pre))) r.oppMissing = true;
        else r.opp.push((pre[other[0]] + pre[other[1]]) / 2);
      }
  }
  return t;
}

type Working = Tally & { rate: Frac; diff: Frac; opposition: number | null; useOpp: boolean; skipped: boolean };

function rank(rows: Working[], useWins: boolean): BoardRow[] {
  const cmpKey = (a: Working, b: Working): number => (useWins && a.wins !== b.wins ? Math.sign(a.wins - b.wins) : 0) || cmpFrac(a.rate, b.rate) || cmpFrac(a.diff, b.diff);
  // Groups tied on every exact key: the opposition tie-break applies only when all of them have a value.
  const groups: Working[][] = [];
  for (const r of rows) {
    const g = groups.find((x) => cmpKey(x[0], r) === 0);
    if (g) g.push(r);
    else groups.push([r]);
  }
  for (const g of groups) {
    const use = g.length > 1 && g.every((x) => x.opposition !== null);
    for (const x of g) {
      x.useOpp = use;
      x.skipped = g.length > 1 && !use;
    }
  }
  const better = (a: Working, b: Working): boolean => {
    const k = cmpKey(a, b);
    if (k !== 0) return k > 0;
    return a.useOpp && b.useOpp && a.opposition! > b.opposition! + OPPOSITION_TOLERANCE;
  };
  return rows
    .map((x) => ({
      player: x.player,
      rank: 1 + rows.filter((y) => better(y, x)).length,
      played: x.played,
      wins: x.wins,
      losses: x.played - x.wins,
      points: x.wins,
      gamesFor: x.gf,
      gamesAgainst: x.ga,
      sessions: x.sessions.size,
      winRate: x.rate,
      avgDifferential: x.diff,
      opposition: x.opposition,
      tieBreakSkipped: x.skipped,
    }))
    .sort((a, b) => a.rank - b.rank || (a.player < b.player ? -1 : a.player > b.player ? 1 : 0));
}

const working = (t: Map<string, Tally>): Working[] =>
  [...t.values()]
    .filter((r) => r.played > 0)
    .map((r) => ({ ...r, rate: frac(r.wins, r.played), diff: frac(r.gf - r.ga, r.played), opposition: r.oppMissing || !r.opp.length ? null : r.opp.reduce((s, v) => s + v, 0) / r.opp.length, useOpp: false, skipped: false }));

/** Official competition board: most victories. Players with no valid set are returned separately, without a place. */
export function pointsBoard(matches: CompMatch[], players: string[] = []): { rows: BoardRow[]; unranked: string[] } {
  const t = tally(matches, players);
  return { rows: rank(working(t), true), unranked: [...t.values()].filter((r) => r.played === 0).map((r) => r.player).sort() };
}

/** Efficiency board, labelled separately from the champion. An empty result means "no qualified champion". */
export function performanceBoard(matches: CompMatch[], minSets = 12, minSessions = 3): BoardRow[] {
  return rank(working(tally(matches, [])).filter((r) => r.played >= minSets && r.sessions.size >= minSessions), false);
}

export const champions = (rows: BoardRow[]): string[] => rows.filter((r) => r.rank === 1).map((r) => r.player);
