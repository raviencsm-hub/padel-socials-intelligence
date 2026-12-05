// Hidden synthetic players and results for the simulation lab.
//
// Nothing here reads the app's ratings, standings or scheduler output: abilities are drawn from the run's
// seed, and archetypes are dealt onto roster aliases afresh in every run, so no hypothetical talent is tied
// to a real person. Results are sampled game by game from the hidden abilities; nobody is made to win.

import { mix, normal, rng, type Rng } from '../src/domain/rng';
import { setWinProbability } from '../src/domain/v2/likelihood';
import type { SetScore } from '../src/domain/types';

export const LAB_MODEL_VERSION = 'lab-generator-1.0';
export type Archetype = 'strong' | 'improving' | 'inconsistent' | 'developing' | 'steady' | 'newcomer_strong' | 'newcomer_developing';
/** 'ideal' is a diagnostic: no form of the day, no drift, no trend, so the rating model's assumptions hold exactly. */
export type Generator = 'independent' | 'misspecified' | 'ideal';

export interface Traits {
  archetype: Archetype;
  /** Hidden skill at week 0 on the latent scale (team difference d = sum A - sum B; game odds = exp(d)). */
  base: number;
  /** Change per week. */
  trend: number;
  /** Standard deviation of the form of the day. */
  dayVol: number;
  /** Skill lost per set after the third set of the day (misspecified generator only). */
  fatigue: number;
  /** Multiplier on set length. */
  pace: number;
  attend: number;
  /** First week (0-based) the player exists for the league. */
  entryWeek: number;
}

export interface LabWorld {
  seed: number;
  generator: Generator;
  ids: string[];
  traits: Record<string, Traits>;
  /** skill[week][player]: hidden skill that week, before the form of the day. */
  skill: Record<string, number>[];
  /** day[week][player]: skill on the day (skill plus form). */
  day: Record<string, number>[];
  chemistry: (a: string, b: string) => number;
}

const SLOTS: Archetype[] = ['strong', 'strong', 'improving', 'improving', 'inconsistent', 'inconsistent', 'inconsistent', 'developing', 'developing', 'developing'];

function draw(a: Archetype, r: Rng): Omit<Traits, 'entryWeek'> {
  const common = { fatigue: 0.03 + 0.05 * r(), pace: 0.85 + 0.35 * r(), attend: 0.7 + 0.27 * r() };
  switch (a) {
    case 'strong':
      return { archetype: a, base: 0.55 + 0.15 * r(), trend: 0, dayVol: 0.08, ...common };
    case 'improving':
      return { archetype: a, base: -0.3 + 0.15 * r(), trend: 0.1, dayVol: 0.08, ...common };
    case 'inconsistent':
      return { archetype: a, base: 0.2 * normal(r), trend: 0, dayVol: 0.4, ...common };
    case 'developing':
      return { archetype: a, base: -0.6 + 0.2 * r(), trend: 0.01, dayVol: 0.1, ...common };
    case 'newcomer_strong':
      return { archetype: a, base: 0.55 + 0.15 * r(), trend: 0, dayVol: 0.08, ...common, attend: 0.95 };
    case 'newcomer_developing':
      return { archetype: a, base: -0.5 + 0.2 * r(), trend: 0.03, dayVol: 0.1, ...common, attend: 0.9 };
    default:
      return { archetype: 'steady', base: 0.2 * normal(r), trend: 0, dayVol: 0.08, ...common };
  }
}

/** `roster`: aliases of existing players. Two synthetic entrants are added (weeks 2 and 3). */
export function buildWorld(seed: number, generator: Generator, roster: string[], weeks: number): LabWorld {
  const r = rng(mix(seed, 'world'));
  const slots: Archetype[] = roster.map((_, i) => SLOTS[i] ?? 'steady');
  // Deal archetypes onto aliases afresh for this run.
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const traits: Record<string, Traits> = {};
  roster.forEach((id, i) => (traits[id] = { ...draw(slots[i], r), entryWeek: 0 }));
  traits.N01 = { ...draw('newcomer_developing', r), entryWeek: Math.min(1, weeks - 1) };
  traits.N02 = { ...draw('newcomer_strong', r), entryWeek: Math.min(2, weeks - 1) };
  const ids = [...roster, 'N01', 'N02'];
  const skill: Record<string, number>[] = [];
  const day: Record<string, number>[] = [];
  const cur: Record<string, number> = Object.fromEntries(ids.map((id) => [id, traits[id].base]));
  for (let w = 0; w < weeks; w++) {
    const rw = rng(mix(seed, 'week', w));
    const ideal = generator === 'ideal';
    if (w > 0 && !ideal) for (const id of ids) cur[id] += traits[id].trend + 0.03 * normal(rw);
    skill.push({ ...cur });
    day.push(Object.fromEntries(ids.map((id) => [id, cur[id] + (ideal ? 0 : traits[id].dayVol * normal(rw))])));
  }
  const chem = new Map<string, number>();
  const chemistry = (a: string, b: string) => {
    if (generator !== 'misspecified') return 0;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (!chem.has(k)) chem.set(k, 0.25 * normal(rng(mix(seed, 'chem', k))));
    return chem.get(k)!;
  };
  return { seed, generator, ids, traits, skill, day, chemistry };
}

const sig = (z: number) => 1 / (1 + Math.exp(-z));
export const SIGMA_MATCH: Record<Generator, number> = { independent: 0.25, misspecified: 0.45, ideal: 0.25 };

export interface PlannedSet {
  score: SetScore;
  minutes: number;
  /** Hidden team difference before the shock of the match. */
  d: number;
  /** Probability that team A wins the set under the independent-games reading of d (an oracle, for evaluation only). */
  pTrue: number;
}

/**
 * One set, game by game. `setsToday` is how many sets each of the four has already played today.
 * Independent: every game is won by A with probability sigmoid(d + u), u a shock for the whole set.
 * Misspecified: adds pair chemistry, fatigue after the third set, a heavier shock and momentum between games
 * (the side that won the last game is more likely to win the next), none of which the rating model assumes.
 */
export function playSet(w: LabWorld, week: number, teams: [string[], string[]], setsToday: number[], r: Rng): PlannedSet {
  const mis = w.generator === 'misspecified';
  const all = [...teams[0], ...teams[1]];
  const eff = (id: string, i: number) => w.day[week][id] - (mis ? w.traits[id].fatigue * Math.max(0, setsToday[i] - 2) : 0);
  let d = eff(all[0], 0) + eff(all[1], 1) - eff(all[2], 2) - eff(all[3], 3);
  d += w.chemistry(teams[0][0], teams[0][1]) - w.chemistry(teams[1][0], teams[1][1]);
  const u = SIGMA_MATCH[w.generator] * normal(r);
  let a = 0;
  let b = 0;
  let last = 0;
  for (;;) {
    const p = sig(d + u + (mis ? 0.25 * last : 0));
    const aWins = r() < p;
    if (a === 6 && b === 6) {
      if (aWins) a++;
      else b++;
      break;
    }
    if (aWins) a++;
    else b++;
    last = aWins ? 1 : -1;
    if ((a >= 6 || b >= 6) && Math.abs(a - b) >= 2) break;
    if (a === 7 || b === 7) break;
  }
  // Length grows with the number of games and with the players' pace. Assumption, not measured club data:
  // about 42 minutes for a typical 9 to 10 game set, matching the median in the app's duration model.
  const pace = all.reduce((s, id) => s + w.traits[id].pace, 0) / 4;
  const minutes = Math.min(80, Math.max(15, (6 + 3.8 * (a + b) * pace) * Math.exp(0.15 * normal(r))));
  return { score: { gamesA: a, gamesB: b }, minutes, d, pTrue: setWinProbability(d, 0, SIGMA_MATCH[w.generator]) };
}

/** A different legal score, as if the scorekeeper mis-keyed it (winner may flip). */
export function misEntered(s: SetScore, r: Rng): SetScore {
  const legal: [number, number][] = [[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 5], [7, 6]];
  const all = [...legal, ...legal.map(([x, y]) => [y, x] as [number, number])].filter(([x, y]) => x !== s.gamesA || y !== s.gamesB);
  const [x, y] = all[Math.floor(r() * all.length)];
  return { gamesA: x, gamesB: y };
}
