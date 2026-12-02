import { Link, useParams } from 'react-router';
import type { PublicView } from '../../server/publicView';
import { PublicBoard, TvScreen } from './Board';
import { ErrorBox, Loading, fmtPct, useApi } from '../ui';
import { fmtClock, fmtDate } from '../../shared/time';

interface PublicData {
  league: { name: string; timezone: string };
  season: { name: string; tiePolicy: string; adjustedK: number } | null;
  sessions?: { label: string; localDate: string; scheduledStart: number; scheduledEnd: number; status: string }[];
  view?: PublicView;
  standings?: { name: string; rank: number | null; wins: number; losses: number; appearances: number; rawRate: number | null; adjustedRate: number | null; attendance: number }[];
}

/** Read-only view: display names and results only. No contact details, no mutations. */
export function PublicPage({ tv = false }: { tv?: boolean }) {
  const { token } = useParams();
  const { data, error, reload } = useApi<PublicData>(`/api/public/${token}`, { poll: 30000 });
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  if (data.view) return tv ? <TvScreen v={data.view} exit={<Link className="btn small" to={`/public/${token}`}>Leave TV screen</Link>} /> : <PublicBoard v={data.view} tvLink={`/public/${token}/tv`} />;
  const tz = data.league.timezone;
  return (
    <div className="wrap">
      <header className="topbar" style={{ margin: '0 -16px' }}>
        <span style={{ fontWeight: 700 }}>{data.league.name}</span>
        <span className="pill neutral">Read-only</span>
      </header>
      {!data.season ? (
        <p>No season yet.</p>
      ) : (
        <>
          <h1>{data.season.name}</h1>
          <h2>Schedule</h2>
          <div className="card">
            <ul className="list">
              {data.sessions!.map((s) => (
                <li key={s.label}>
                  <span>{s.label} · {fmtDate(s.scheduledStart, tz)} {fmtClock(s.scheduledStart, tz)}–{fmtClock(s.scheduledEnd, tz)}</span>
                  <span className="pill neutral">{s.status}</span>
                </li>
              ))}
            </ul>
          </div>
          <h2>Standings</h2>
          <p className="muted">Total wins{data.season.tiePolicy === 'shared' ? '; equal wins share a rank (1, 1, 3)' : ', then raw win rate'}. Performance rates are shown separately and are not skill ratings.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Rank</th><th>Player</th><th className="num">W</th><th className="num">L</th><th className="num">Sets</th><th className="num">Raw</th><th className="num">Adj. (k={data.season.adjustedK})</th><th className="num">Mondays</th></tr></thead>
              <tbody>
                {data.standings!.map((r) => (
                  <tr key={r.name}>
                    <td>{r.rank ?? <span className="muted">No ranked results</span>}</td>
                    <td>{r.name}</td>
                    <td className="num">{r.wins}</td>
                    <td className="num">{r.losses}</td>
                    <td className="num">{r.appearances}</td>
                    <td className="num">{fmtPct(r.rawRate)}</td>
                    <td className="num">{r.adjustedRate === null ? 'No evidence' : fmtPct(r.adjustedRate)}</td>
                    <td className="num">{r.attendance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
