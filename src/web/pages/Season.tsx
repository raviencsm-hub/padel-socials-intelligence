import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api';
import { SeasonNav, useLeague } from '../main';
import { LOCAL } from '../mode';
import type { SeasonData } from '../types';
import { ErrorBox, Loading, SessionStatus, useAction, useApi, fmtPct } from '../ui';
import { fmtClock, fmtDate, nextMondays } from '../../shared/time';

export const POLICY_LABEL: Record<string, string> = {
  interrupt: 'Interrupt at the boundary — no ranked result',
  relocate: 'Relocate and continue when a valid court is free',
  grace: 'Finish under an explicitly confirmed grace window',
};

export function SeasonPage() {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<SeasonData>(`/api/seasons/${seasonId}`, { poll: 20000 });
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const tz = data.league.timezone;
  const s = data.season;
  const top = data.standings.rows.slice(0, 5);
  const live = data.sessions.find((x) => x.status === 'live');
  return (
    <div className="wrap">
      <SeasonNav seasonId={s.id} />
      <h1>{s.name}</h1>
      {s.demoAssumptions && (
        <div className="banner warn">
          <strong>Demo assumptions:</strong> the boundary policy (interrupt, no ranked result) and shared ties are labeled pilot defaults, not rules approved by ProSmash.
        </div>
      )}
      {live && (
        <Link to={`/session/${live.id}/live`} className="btn primary block" style={{ textDecoration: 'none', margin: '8px 0' }}>
          ▶ Open live dashboard — {live.label}
        </Link>
      )}
      <h2>Mondays</h2>
      <div className="grid">
        {data.sessions.map((x) => (
          <div className="card" key={x.id}>
            <div className="row between">
              <h3>{x.label}</h3>
              <SessionStatus status={x.displayStatus} />
            </div>
            <p className="muted">
              {fmtDate(x.scheduledStart, tz)} · {fmtClock(x.scheduledStart, tz)}–{fmtClock(x.scheduledEnd, tz)}
            </p>
            <p>
              {x.status === 'draft' ? `${x.rsvpYes} RSVP yes` : `${x.attendance} attended · ${x.rankedCompleted} completed ranked sets`}
            </p>
            <p className="muted" style={{ fontSize: '0.85rem' }}>
              Boundary: {POLICY_LABEL[x.boundaryPolicy]} {x.boundaryPolicyConfirmed ? '(confirmed)' : x.demoAssumptions ? '(demo assumption)' : '(not confirmed)'}
            </p>
            <div className="row">
              {(x.status === 'live' || x.status === 'closed' || x.status === 'reopened') && (
                <Link className="btn small primary" to={`/session/${x.id}/live`}>
                  {x.status === 'live' ? 'Live dashboard' : 'Session view'}
                </Link>
              )}
              {data.role === 'organizer' && x.status !== 'closed' && (
                <Link className="btn small" to={`/session/${x.id}/setup`}>
                  Setup &amp; forecast
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
      {data.role === 'organizer' && <NewSession seasonId={s.id} tz={tz} onDone={reload} />}
      {data.role === 'organizer' && !LOCAL && <PublicLink />}
      <h2>Standings leaders</h2>
      <div className="card">
        {top.length === 0 || top.every((r) => r.rank === null) ? (
          <p className="muted">No ranked results yet.</p>
        ) : (
          <ul className="list">
            {top.map((r) => (
              <li key={r.playerId}>
                <span className="who">
                  <strong>
                    {r.rank ?? '—'}. {r.name}
                  </strong>
                  <small>
                    {r.wins} wins · {r.appearances} sets · raw {fmtPct(r.rawRate)}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link to={`/s/${s.id}/standings`}>Full standings →</Link>
      </div>
      <h2>Frozen rules</h2>
      <div className="card explain">
        <p>
          <strong>Championship:</strong> total validated ranked wins.{' '}
          {s.scoring.tiePolicy === 'shared' ? 'Equal wins share a rank (1, 1, 3).' : 'Equal wins are ordered by raw win rate (an extra loss can lower a tied rank).'}
        </p>
        <p>
          <strong>Performance (separate):</strong> raw win rate and adjusted rate (wins + {s.scoring.adjustedK / 2}) / (sets + {s.scoring.adjustedK}). No attendance points, no minimum-match qualification.
        </p>
        <p>
          <strong>Results:</strong> only completed, validated full sets (6–0…6–4, 7–5, 7–6) count. Interrupted, cancelled and coach sets never create ranked results.
        </p>
        <p className="muted">
          {s.scoringFrozenAt ? `Frozen since ${fmtDate(s.scoringFrozenAt, tz)} (first ranked start).` : s.scoringConfirmedAt ? 'Confirmed; freezes when the first ranked set starts.' : 'Not yet confirmed — required before live play.'}{' '}
          <Link to={`/s/${s.id}/rules`}>Rules page →</Link>
        </p>
      </div>
    </div>
  );
}

function NewSession({ seasonId, tz, onDone }: { seasonId: string; tz: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => nextMondays(Date.now(), 1, tz)[0]);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('14:00');
  const [label, setLabel] = useState('Monday');
  const { busy, run } = useAction();
  if (!open)
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        + Add a Monday
      </button>
    );
  return (
    <div className="card">
      <h3>Add a session</h3>
      <label className="field">
        Label
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="field">
        Date ({tz})
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className="win-row">
        <label className="field">
          Start
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="field">
          End
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <div className="row">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api.post(`/api/seasons/${seasonId}/sessions`, { label, localDate: date, startTime: start, endTime: end });
              setOpen(false);
              onDone();
            }, 'Session added as a draft.')
          }
        >
          Save draft
        </button>
        <button className="btn ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function PublicLink() {
  const { info, reload } = useLeague();
  const { busy, run } = useAction();
  const token = info.league.publicToken;
  const url = token ? `${window.location.origin}/public/${token}` : null;
  return (
    <div className="card">
      <h3>Public standings link</h3>
      <p className="muted">Read-only: schedule and standings with display names only. It can never change anything. Revoke it at any time.</p>
      {url ? (
        <>
          <p style={{ overflowWrap: 'anywhere' }}>
            <a href={url}>{url}</a>
          </p>
          <div className="row">
            <button className="btn small" onClick={() => run(async () => navigator.clipboard.writeText(url), 'Link copied.')}>Copy</button>
            <button className="btn small" disabled={busy} onClick={() => run(async () => { await api.post(`/api/leagues/${info.league.id}/public-link`, {}); reload(); }, 'New link created; the old one no longer works.')}>New link</button>
            <button className="btn small danger" disabled={busy} onClick={() => run(async () => { await api.post(`/api/leagues/${info.league.id}/public-link`, { enabled: false }); reload(); }, 'Public link turned off.')}>Turn off</button>
          </div>
        </>
      ) : (
        <button className="btn" disabled={busy} onClick={() => run(async () => { await api.post(`/api/leagues/${info.league.id}/public-link`, {}); reload(); }, 'Public link created.')}>Create public link</button>
      )}
    </div>
  );
}
