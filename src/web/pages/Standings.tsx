import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { StandingsData } from '../types';
import { ErrorBox, Loading, fmtPct, useApi } from '../ui';

export const fmtLevel = (v: number) => v.toFixed(2);
export const fmtLevelChange = (d: number | null) => (d === null ? '' : Math.abs(d) < 0.005 ? 'no change' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}`);

type Row = StandingsData['rows'][number];

/** The full table, for people who want every column. It scrolls inside its own box. */
export function StandingsTable({ rows, seasonId, k }: { rows: Row[]; seasonId?: string; tiePolicy?: string; k: number }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Rank</th>
            <th>Player</th>
            <th className="num">Wins</th>
            <th className="num">Losses</th>
            <th className="num">Sets</th>
            <th className="num">Win rate</th>
            <th className="num">Adjusted rate</th>
            <th className="num">Sessions</th>
            <th className="num">Sets played</th>
            <th className="num">Minutes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.playerId}>
              <td>{r.rank ?? '–'}</td>
              <td>{seasonId ? <Link to={`/s/${seasonId}/players/${r.playerId}`}>{r.name}</Link> : r.name}</td>
              <td className="num">{r.wins}</td>
              <td className="num">{r.losses}</td>
              <td className="num">{r.appearances}</td>
              <td className="num">{r.rawRate === null ? '–' : fmtPct(r.rawRate)}</td>
              <td className="num">{r.adjustedRate === null ? '–' : fmtPct(r.adjustedRate)}</td>
              <td className="num">{r.attendance}</td>
              <td className="num">{'delivered' in r ? (r as { delivered: number }).delivered : '–'}</td>
              <td className="num">{'rankedMinutes' in r ? Math.round((r as { rankedMinutes: number }).rankedMinutes) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted" style={{ padding: '0 12px 12px', fontSize: '0.85rem' }}>
        Adjusted rate = (wins + {k / 2}) ÷ (sets + {k}). It steadies the win rate for players with few sets.
      </p>
    </div>
  );
}

export function StandingsPage() {
  const { seasonId } = useParams();
  const [view, setView] = useState<'wins' | 'level'>('wins');
  const { data, error, reload } = useApi<StandingsData>(`/api/seasons/${seasonId}/standings`, { poll: 20000 });
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const ranked = data.rows.filter((r) => r.rank !== null);
  const waiting = data.rows.filter((r) => r.rank === null);
  const shared = data.scoring.tiePolicy === 'shared';
  const levelled = data.rows.filter((r) => r.levelRank !== null).sort((a, b) => a.levelRank! - b.levelRank! || b.level - a.level || a.name.localeCompare(b.name));
  return (
    <div className="wrap">
      <h1>Standings</h1>
      <div className="seg" role="tablist" aria-label="Ranking" style={{ margin: '8px 0 12px' }}>
        <button role="tab" aria-selected={view === 'wins'} onClick={() => setView('wins')}>
          Victories
        </button>
        <button role="tab" aria-selected={view === 'level'} onClick={() => setView('level')}>
          Level
        </button>
      </div>
      {view === 'level' ? (
        <LevelList rows={levelled} unrated={data.rows.filter((r) => r.levelRank === null)} seasonId={seasonId!} rules={data.levelRules} />
      ) : (
        <>
      <p className="muted">Most victories leads. One victory for every set you win. {shared ? 'Players with the same number share a place.' : 'Players with the same number are ordered by win rate.'}</p>

      {ranked.length === 0 ? (
        <div className="card lead">
          <h2 style={{ margin: 0 }}>No results yet</h2>
          <p className="muted">The table fills in after the first set is finished and its score is entered.</p>
        </div>
      ) : (
        <ol className="list" style={{ marginTop: 12 }}>
          {ranked.map((r) => (
            <li key={r.playerId} className="card" style={{ margin: 0, padding: '12px 16px' }}>
              <span className="big" style={{ minWidth: 44 }} aria-label={`Place ${r.rank}`}>
                {r.rank}
              </span>
              <span className="who">
                <strong>
                  <Link to={`/s/${seasonId}/players/${r.playerId}`}>{r.name}</Link>
                </strong>
                <small>
                  {r.appearances} {r.appearances === 1 ? 'set' : 'sets'} · {fmtPct(r.rawRate)} won
                </small>
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className="big" style={{ fontSize: '1.5rem' }}>{r.wins}</span>
                <small style={{ display: 'block' }}>{r.wins === 1 ? 'victory' : 'victories'}</small>
              </span>
            </li>
          ))}
        </ol>
      )}

      {waiting.length > 0 && ranked.length > 0 && (
        <p className="muted" style={{ marginTop: 12 }}>
          Not on the table yet (no finished set): {waiting.map((r) => r.name).join(', ')}.
        </p>
      )}

      <details className="card" style={{ marginTop: 16 }}>
        <summary>Full table</summary>
        <StandingsTable rows={data.rows} seasonId={seasonId} k={data.scoring.adjustedK} />
      </details>
      <details className="card explain">
        <summary>How the standings work</summary>
        <p>
          You get one win for every set your team wins. Losing never takes a win away.{' '}
          {shared ? 'If two players have the same wins they share the place, for example 7, 7 and 5 wins are places 1, 1 and 3.' : 'If two players have the same wins, the one with the higher win rate is placed first, so an extra loss can move you down among players level with you.'}
        </p>
        <p>Only full sets that were finished and had their score entered count. Sets that were stopped early, practice sets with the coach and cancelled matches do not.</p>
        <p>Win rate and adjusted rate are shown for interest. They do not decide places. Level is a separate measure; see the Level tab.</p>
        <p className="muted">
          Check: {data.reconciliation.totalWins} wins from {data.reconciliation.validatedResults} counted sets, two winners per set{data.reconciliation.ok ? '.' : ' (these numbers do not add up; please tell the organizer).'}
          {data.reconciliation.deliveredSets > data.reconciliation.validatedResults ? ` ${data.reconciliation.deliveredSets - data.reconciliation.validatedResults} played set(s) have no counted result.` : ''}
        </p>
      </details>
        </>
      )}
    </div>
  );
}

function LevelList({ rows, unrated, seasonId, rules }: { rows: Row[]; unrated: Row[]; seasonId: string; rules: StandingsData['levelRules'] }) {
  return (
    <>
      <p className="muted">Everyone starts at {fmtLevel(rules.start)}. Your level goes up when you win and down when you lose, by more when the result is a surprise.</p>
      {rows.length === 0 ? (
        <div className="card lead">
          <h2 style={{ margin: 0 }}>Everyone is at {fmtLevel(rules.start)}</h2>
          <p className="muted">Levels start to move after the first set is finished and its score is entered.</p>
        </div>
      ) : (
        <ol className="list" style={{ marginTop: 12 }}>
          {rows.map((r) => (
            <li key={r.playerId} className="card" style={{ margin: 0, padding: '12px 16px' }}>
              <span className="big" style={{ minWidth: 44 }} aria-label={`Place ${r.levelRank}`}>
                {r.levelRank}
              </span>
              <span className="who">
                <strong>
                  <Link to={`/s/${seasonId}/players/${r.playerId}`}>{r.name}</Link>
                </strong>
                <small>
                  {r.levelStatus === 'provisional' ? 'Provisional · ' : ''}
                  {r.appearances} {r.appearances === 1 ? 'set' : 'sets'}
                  {r.levelChange !== null ? ` · ${fmtLevelChange(r.levelChange)} last session` : ''}
                </small>
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className="big" style={{ fontSize: '1.5rem' }}>{fmtLevel(r.level)}</span>
                <small style={{ display: 'block' }}>level</small>
              </span>
            </li>
          ))}
        </ol>
      )}
      {unrated.length > 0 && rows.length > 0 && (
        <p className="muted" style={{ marginTop: 12 }}>
          Still at {fmtLevel(rules.start)} (no finished set yet): {unrated.map((r) => r.name).join(', ')}.
        </p>
      )}
      <details className="card explain" style={{ marginTop: 16 }}>
        <summary>How levels work</summary>
        <p>Level is separate from the standings. The season is won on victories; level shows how strongly you have been playing, taking your partners and opponents into account.</p>
        <p>Before each set the app compares the two teams, using the average level of each pair. If the teams are level, the winners each gain {(rules.kProvisional / 2).toFixed(2)} and the losers each drop {(rules.kProvisional / 2).toFixed(2)}. Beat a stronger pair and you gain more; lose to a weaker pair and you drop more.</p>
        <p>
          A level is marked provisional for a player's first {rules.provisionalSets} sets, while it settles. After that it moves in smaller steps. {fmtLevel(rules.start)} is the starting point for everyone, not a beginner label.
        </p>
        <p>Only finished sets with a recorded score count. The score line (6–0 or 7–6) makes no difference: a set is a win or a loss. If a result is corrected, levels are worked out again from the full history.</p>
        <p className="muted">Level never decides who plays next or how teams are split.</p>
      </details>
    </>
  );
}
