import { Link, useParams } from 'react-router';
import { SeasonNav } from '../main';
import type { StandingsData } from '../types';
import { ErrorBox, Loading, fmtPct, useApi } from '../ui';

export function StandingsTable({ rows, seasonId, tiePolicy, k }: { rows: StandingsData['rows']; seasonId?: string; tiePolicy: string; k: number }) {
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th className="num">Wins</th>
              <th className="num">Losses</th>
              <th className="num">Validated sets</th>
              <th className="num">Raw rate</th>
              <th className="num">Adjusted (k={k})</th>
              <th className="num">Mondays</th>
              <th className="num">Delivered opps.</th>
              <th className="num">Ranked min</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.playerId}>
                <td>{r.rank ?? <span className="muted">No ranked results</span>}</td>
                <td>{seasonId ? <Link to={`/s/${seasonId}/players/${r.playerId}`}>{r.name}</Link> : r.name}</td>
                <td className="num">{r.wins}</td>
                <td className="num">{r.losses}</td>
                <td className="num">{r.appearances}</td>
                <td className="num">{r.rawRate === null ? '—' : fmtPct(r.rawRate)}</td>
                <td className="num">{r.adjustedRate === null ? <span className="muted">No evidence</span> : fmtPct(r.adjustedRate)}</td>
                <td className="num">{r.attendance}</td>
                <td className="num">{'delivered' in r ? (r as { delivered: number }).delivered : '—'}</td>
                <td className="num">{'rankedMinutes' in r ? Math.round((r as { rankedMinutes: number }).rankedMinutes) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="card explain">
        <summary>How to read this table</summary>
        <p>
          <strong>Rank</strong> is by total validated ranked wins.{' '}
          {tiePolicy === 'shared'
            ? 'Players with equal wins share the same rank (for example 7, 7, 5 wins → ranks 1, 1, 3). Rows within a tie are listed alphabetically; that order is not a tiebreak.'
            : 'Equal wins are ordered by raw win rate, as chosen before ranked play. An extra loss can lower a tied player’s rank even though their wins are unchanged.'}{' '}
          Losses never subtract wins.
        </p>
        <p>
          <strong>Raw rate</strong> = wins ÷ validated sets. <strong>Adjusted rate</strong> = (wins + {k / 2}) ÷ (validated sets + {k}), a common fixed k for every player. These describe winning efficiency, are shown separately, and do not break championship ties. They are not skill ratings.
        </p>
        <p>
          <strong>Delivered opportunities</strong> count full ranked sets physically played. They can exceed validated sets when a result was voided or a set overran a booking boundary.
        </p>
      </details>
    </>
  );
}

export function StandingsPage() {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<StandingsData>(`/api/seasons/${seasonId}/standings`, { poll: 20000 });
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  return (
    <div className="wrap">
      <SeasonNav seasonId={seasonId!} />
      <h1>Standings</h1>
      <p className="muted">
        Achievement championship: total wins{data.scoring.tiePolicy === 'shared' ? ', shared ranks' : ', raw-rate tiebreak'}. Reconciliation: {data.reconciliation.totalWins} wins = 2 × {data.reconciliation.validatedResults} validated sets{' '}
        {data.reconciliation.ok ? '✓' : '✗ mismatch'}.
      </p>
      <StandingsTable rows={data.rows} seasonId={seasonId} tiePolicy={data.scoring.tiePolicy} k={data.scoring.adjustedK} />
    </div>
  );
}
