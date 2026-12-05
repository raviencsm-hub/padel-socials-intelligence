// Performance Index (PI): an EXPERIMENTAL candidate, not a locked rule (strategic roadmap section 04).
//
//   PI_i = (1/n) * sum over the player's completed sets of (y - q)
//
// y is 1 if the player's team won the set and 0 if it lost; q is that team's predicted set-win probability,
// frozen before the set was played. PI is a team-result residual attributed to each player on the team: it
// says a player's teams won more or less often than predicted, not that the player's own technique was
// better or worse. It never feeds the rating, competition points or playing entitlement.
//
// A set without a frozen prediction is left out and counted as `missing`; no probability is ever invented.
// With no eligible set the index is unavailable (null), not zero.

export const PI_VERSION = 'pi-candidate-0.1';

export interface PiMatch {
  id: string;
  teams: [string[], string[]];
  gamesA: number;
  gamesB: number;
  /** Frozen pre-match probability that team A (teams[0]) wins the set; null or undefined when none was frozen. */
  qA?: number | null;
}

export interface PiRow {
  player: string;
  available: boolean;
  /** Completed sets with a frozen prediction. */
  n: number;
  /** Completed sets left out because no prediction was frozen. */
  missing: number;
  wins: number;
  expectedWins: number;
  actualMinusExpected: number;
  /** Mean of (y - q); null when n is 0. */
  pi: number | null;
  /** Standard error of PI if the predictions were exactly right: sqrt(sum q(1-q)) / n. Null when n is 0. */
  se: number | null;
  perMatch: { id: string; y: 0 | 1; q: number; residual: number }[];
}

export class PiInputError extends Error {}

/** Rows for every player who appears in `matches` or in `players`, sorted by player id. */
export function performanceIndex(matches: PiMatch[], players: string[] = []): PiRow[] {
  const rows = new Map<string, PiRow>();
  const row = (p: string) => {
    let r = rows.get(p);
    if (!r) rows.set(p, (r = { player: p, available: false, n: 0, missing: 0, wins: 0, expectedWins: 0, actualMinusExpected: 0, pi: null, se: null, perMatch: [] }));
    return r;
  };
  for (const p of players) row(p);
  const seen = new Set<string>();
  const variance = new Map<string, number>();
  for (const m of matches) {
    if (seen.has(m.id)) throw new PiInputError(`duplicate match id ${m.id}`);
    seen.add(m.id);
    if (m.gamesA === m.gamesB) throw new PiInputError(`match ${m.id} has no winner`);
    const q = m.qA;
    if (q !== null && q !== undefined && !(Number.isFinite(q) && q >= 0 && q <= 1)) throw new PiInputError(`match ${m.id} has an invalid prediction ${q}`);
    const aWon = m.gamesA > m.gamesB;
    m.teams.forEach((team, side) =>
      team.forEach((p) => {
        const r = row(p);
        if (q === null || q === undefined) {
          r.missing++;
          return;
        }
        const qTeam = side === 0 ? q : 1 - q;
        const y: 0 | 1 = (side === 0) === aWon ? 1 : 0;
        r.n++;
        r.wins += y;
        r.expectedWins += qTeam;
        r.perMatch.push({ id: m.id, y, q: qTeam, residual: y - qTeam });
        variance.set(p, (variance.get(p) ?? 0) + qTeam * (1 - qTeam));
      }),
    );
  }
  for (const r of rows.values()) {
    r.actualMinusExpected = r.wins - r.expectedWins;
    if (r.n > 0) {
      r.available = true;
      r.pi = r.actualMinusExpected / r.n;
      r.se = Math.sqrt(variance.get(r.player) ?? 0) / r.n;
    }
  }
  return [...rows.values()].sort((a, b) => (a.player < b.player ? -1 : a.player > b.player ? 1 : 0));
}
