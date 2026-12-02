import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { StandingsData } from '../types';
import { ErrorBox, Loading, fmtPct, useApi } from '../ui';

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

type Board = StandingsData['competition']['season'];
const frac = (f: [number, number]) => (f[1] === 0 ? '–' : `${((100 * f[0]) / f[1]).toFixed(1)}%`);
const diff = (f: [number, number]) => {
  const v = f[0] / f[1];
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
};

function BoardList({ board, seasonId, unit }: { board: Pick<Board, 'rows'>; seasonId: string; unit: 'victories' | 'rate' }) {
  return (
    <ol className="list" style={{ marginTop: 12 }}>
      {board.rows.map((r) => (
        <li key={r.player} className="card" style={{ margin: 0, padding: '12px 16px' }}>
          <span className="big" style={{ minWidth: 44 }} aria-label={`Place ${r.rank}`}>
            {r.rank}
          </span>
          <span className="who">
            <strong>
              <Link to={`/s/${seasonId}/players/${r.player}`}>{r.name}</Link>
            </strong>
            <small>
              {r.played} {r.played === 1 ? 'set' : 'sets'} · {unit === 'rate' ? `${r.wins} ${r.wins === 1 ? 'victory' : 'victories'}` : `${frac(r.winRate)} won`} · {diff(r.avgDifferential)} games a set
            </small>
          </span>
          <span style={{ textAlign: 'right' }}>
            <span className="big" style={{ fontSize: '1.5rem' }}>{unit === 'rate' ? frac(r.winRate) : r.points}</span>
            <small style={{ display: 'block' }}>{unit === 'rate' ? 'win rate' : r.points === 1 ? 'victory' : 'victories'}</small>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function StandingsPage() {
  const { seasonId } = useParams();
  const [view, setView] = useState<'session' | 'season' | 'month' | 'rate'>('session');
  const [pick, setPick] = useState<string | null>(null);
  const { data, error, reload } = useApi<StandingsData>(`/api/seasons/${seasonId}/standings`, { poll: 20000 });
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const c = data.competition;
  const played = c.sessions.filter((x) => x.sets > 0 || x.status === 'live');
  const session = played.find((x) => x.sessionId === pick) ?? played.find((x) => x.status === 'live') ?? played.at(-1) ?? null;
  const pubs = (data.publications ?? []).filter((p) => p.sessionId === session?.sessionId);
  const waiting = data.rows.filter((r) => r.rank === null);
  const tabs: [typeof view, string][] = [
    ['session', 'Session'],
    ['season', 'Season'],
    ['month', 'This month'],
    ['rate', 'Win rate'],
  ];
  return (
    <div className="wrap">
      <h1>Standings</h1>
      <div className="seg" role="tablist" aria-label="Period" style={{ margin: '8px 0 12px' }}>
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}>
            {label}
          </button>
        ))}
      </div>

      {view === 'session' &&
        (session ? (
          <>
            {played.length > 1 && (
              <label className="field">
                Session
                <select id="standings-session" value={session.sessionId} onChange={(e) => setPick(e.target.value)}>
                  {played.map((x) => (
                    <option key={x.sessionId} value={x.sessionId}>
                      {x.label} · {x.date}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="card lead">
              <div className="eyebrow">{session.final ? 'Session champion' : 'Leading so far'}</div>
              <h2 style={{ margin: 0 }}>{session.champions.length ? session.champions.join(' and ') : 'No finished set yet'}</h2>
              <p className="muted">
                {session.label} · {session.date} · {session.sets} {session.sets === 1 ? 'set' : 'sets'} counted. {session.final ? (pubs.length ? `Published${pubs.length > 1 ? `, revised ${pubs.length - 1} ${pubs.length === 2 ? 'time' : 'times'} after corrections` : ''}.` : 'Final.') : 'Not final until the session is closed.'}
              </p>
            </div>
            <BoardList board={session} seasonId={seasonId!} unit="victories" />
          </>
        ) : (
          <div className="card lead">
            <h2 style={{ margin: 0 }}>No results yet</h2>
            <p className="muted">The table fills in after the first set is finished and its score is entered.</p>
          </div>
        ))}

      {view === 'season' && (
        <>
          <p className="muted">Every session of the season added together.</p>
          {c.season.rows.length ? <BoardList board={c.season} seasonId={seasonId!} unit="victories" /> : <p>No results yet.</p>}
        </>
      )}

      {view === 'month' && (
        <>
          <p className="muted">Sessions in {c.month.key}.</p>
          {c.month.rows.length ? <BoardList board={c.month} seasonId={seasonId!} unit="victories" /> : <p>No sets counted this month yet.</p>}
        </>
      )}

      {view === 'rate' && (
        <>
          <p className="muted">
            Best win rate, for players with at least {c.performance.minSets} sets over at least {c.performance.minSessions} sessions. This is a separate board; it does not decide the champion.
          </p>
          {c.performance.rows.length ? (
            <BoardList board={c.performance} seasonId={seasonId!} unit="rate" />
          ) : (
            <div className="card">
              <strong>No qualified player yet</strong>
              <p className="muted">Nobody has played {c.performance.minSets} sets over {c.performance.minSessions} sessions so far. The requirement is not lowered to fill the board.</p>
            </div>
          )}
        </>
      )}

      {waiting.length > 0 && data.rows.some((r) => r.rank !== null) && view === 'season' && (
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
        <p>You get one victory for every set your team wins. Losing never takes a victory away, and the score line adds nothing extra.</p>
        <p>Every session starts from zero and has its own champion: the player with the most victories that day. The season and month boards add sessions together.</p>
        <p>Players level on victories are ordered by win rate, then by average game difference per set. If they are still level they share the place, for example 1, 2, 2, 4.</p>
        <p>Only full sets that were finished and had their score entered count. Sets that were stopped early, practice sets with the coach and cancelled matches do not.</p>
        <p>If a score is corrected after a session is closed, that session's standings are published again as a revision. The earlier version is kept.</p>
        <p className="muted">
          Check: {data.reconciliation.totalWins} wins from {data.reconciliation.validatedResults} counted sets, two winners per set{data.reconciliation.ok ? '.' : ' (these numbers do not add up; please tell the organizer).'}
          {data.reconciliation.deliveredSets > data.reconciliation.validatedResults ? ` ${data.reconciliation.deliveredSets - data.reconciliation.validatedResults} played set(s) have no counted result.` : ''}
        </p>
      </details>
    </div>
  );
}
