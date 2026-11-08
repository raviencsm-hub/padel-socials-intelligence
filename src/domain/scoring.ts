import type { PlayerId, ScoringRules, SetFormat, SetScore } from './types';

/** Validate a completed full set under the frozen set format. */
export function validateSetScore(score: SetScore, format: SetFormat): { ok: true; winner: 0 | 1 } | { ok: false; message: string } {
  const { gamesA: a, gamesB: b } = score;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return { ok: false, message: 'Games must be whole numbers.' };
  if (format !== 'six_game_tiebreak') return { ok: false, message: `Unknown set format ${format}` };
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  const valid = (hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6));
  if (!valid)
    return {
      ok: false,
      message: `${a}–${b} is not a completed set. Valid: 6–0 to 6–4, 7–5 or 7–6 (tiebreak at 6–6).`,
    };
  return { ok: true, winner: a > b ? 0 : 1 };
}

export interface StandingInput {
  playerId: PlayerId;
  name: string;
  wins: number;
  appearances: number;
}

export interface StandingRow extends StandingInput {
  losses: number;
  rank: number | null; // null => "No ranked results"
  rawRate: number | null;
  adjustedRate: number | null; // null => "No evidence"
}

export function rawRate(w: number, m: number): number | null {
  return m > 0 ? w / m : null;
}

export function adjustedRate(w: number, m: number, k: number): number | null {
  return m > 0 ? (w + 0.5 * k) / (m + k) : null;
}

/**
 * Championship ranking. Default: total wins, shared competition ranks (1,1,3).
 * Optional (explicitly chosen): wins then raw-rate tiebreak.
 * Rows are display-sorted by name then id within ties; that ordering is not a tiebreak.
 */
export function computeStandings(inputs: StandingInput[], rules: ScoringRules): StandingRow[] {
  const rows: StandingRow[] = inputs.map((p) => ({
    ...p,
    losses: p.appearances - p.wins,
    rank: null,
    rawRate: rawRate(p.wins, p.appearances),
    adjustedRate: adjustedRate(p.wins, p.appearances, rules.adjustedK),
  }));
  const ranked = rows.filter((r) => r.appearances >= rules.minRankedResultsForNumericRank);
  const unranked = rows.filter((r) => r.appearances < rules.minRankedResultsForNumericRank);
  const key = (r: StandingRow): number[] =>
    rules.tiePolicy === 'shared' ? [r.wins] : [r.wins, r.rawRate ?? 0];
  const cmpKey = (a: StandingRow, b: StandingRow) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const byName = (a: StandingRow, b: StandingRow) =>
    a.name.localeCompare(b.name) || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0);
  ranked.sort((a, b) => cmpKey(a, b) || byName(a, b));
  for (let i = 0; i < ranked.length; i++) {
    ranked[i].rank = i > 0 && cmpKey(ranked[i - 1], ranked[i]) === 0 ? ranked[i - 1].rank : i + 1;
  }
  unranked.sort(byName);
  return [...ranked, ...unranked];
}
