// Player level: a rating that moves with results and the strength of the opposition.
//
// This is NOT the season championship (that is total wins) and it never affects who plays next or how
// teams are split. It is a separate, descriptive measure, recomputed from the full validated match
// history every time, so a corrected or voided result changes it automatically.
//
// Method (team Elo on a 1.00 baseline):
//   team strength   = average of the two players' levels
//   expected result = 1 / (1 + 10^((opponents - team) / SCALE))
//   change          = K × (result − expected), result is 1 for a win and 0 for a loss
// Every player starts at 1.00. K is larger while a player is provisional so early results settle fast.
// The margin of the set (6–0 or 7–6) is not used: one set is one result.

export const LEVEL_RULES = {
  start: 1.0,
  /** A team 0.50 above its opponents is expected to win about 10 times in 11. */
  scale: 0.5,
  kProvisional: 0.08,
  kEstablished: 0.05,
  /** Counted sets before a level stops being provisional. */
  provisionalSets: 8,
} as const;

export interface RatedSet {
  sessionId: string;
  /** When the set ended; sets are applied in this order within a session. */
  at: number;
  teams: [string[], string[]];
  winner: 0 | 1;
}

export interface PlayerLevel {
  level: number;
  sets: number;
  status: 'unrated' | 'provisional' | 'established';
  /** Change during the most recent session this player has a counted set in. Null when unrated. */
  lastChange: number | null;
  /** Level at the end of each session the player has a counted set in, oldest first. */
  history: { sessionId: string; level: number; sets: number }[];
}

export const expectedScore = (team: number, opponents: number): number => 1 / (1 + 10 ** ((opponents - team) / LEVEL_RULES.scale));

export function computeLevels(playerIds: string[], sets: RatedSet[], sessionOrder: string[]): Record<string, PlayerLevel> {
  const R = LEVEL_RULES;
  const out: Record<string, PlayerLevel> = {};
  const get = (id: string) => (out[id] ??= { level: R.start, sets: 0, status: 'unrated', lastChange: null, history: [] });
  playerIds.forEach(get);
  const pos = new Map(sessionOrder.map((id, i) => [id, i]));
  const ordered = [...sets].sort((a, b) => (pos.get(a.sessionId) ?? 0) - (pos.get(b.sessionId) ?? 0) || a.at - b.at);
  for (const s of ordered) {
    const avg = (team: string[]) => team.reduce((sum, id) => sum + get(id).level, 0) / team.length;
    const strength = [avg(s.teams[0]), avg(s.teams[1])];
    // Compute every change from the levels before the set, then apply them together.
    const changes: [string, number][] = [];
    s.teams.forEach((team, ti) => {
      const e = expectedScore(strength[ti], strength[1 - ti]);
      for (const id of team) {
        const p = get(id);
        const k = p.sets < R.provisionalSets ? R.kProvisional : R.kEstablished;
        changes.push([id, k * ((ti === s.winner ? 1 : 0) - e)]);
      }
    });
    for (const [id, d] of changes) {
      const p = get(id);
      const before = p.history.at(-1);
      const sessionStart = before && before.sessionId === s.sessionId ? null : p.level;
      p.level += d;
      p.sets += 1;
      if (before && before.sessionId === s.sessionId) {
        before.level = p.level;
        before.sets = p.sets;
        p.lastChange = (p.lastChange ?? 0) + d;
      } else {
        p.history.push({ sessionId: s.sessionId, level: p.level, sets: p.sets });
        p.lastChange = p.level - (sessionStart ?? R.start);
      }
    }
  }
  for (const p of Object.values(out)) p.status = p.sets === 0 ? 'unrated' : p.sets < R.provisionalSets ? 'provisional' : 'established';
  return out;
}

/** Shared places on the level shown (two decimals): 1.42, 1.42, 1.31 are places 1, 1, 3. Unrated players have no place. */
export function levelRanks(levels: Record<string, PlayerLevel>): Record<string, number | null> {
  const shown = (p: PlayerLevel) => Math.round(p.level * 100);
  const rated = Object.entries(levels).filter(([, p]) => p.status !== 'unrated');
  const out: Record<string, number | null> = Object.fromEntries(Object.keys(levels).map((id) => [id, null]));
  for (const [id, p] of rated) out[id] = 1 + rated.filter(([, q]) => shown(q) > shown(p)).length;
  return out;
}
