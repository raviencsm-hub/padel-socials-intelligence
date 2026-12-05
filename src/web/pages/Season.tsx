import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api';
import { useLeague } from '../main';
import { LOCAL } from '../mode';
import type { SeasonData } from '../types';
import { ActionBar, CourtPicker, ErrorBox, Loading, SessionStatus, useAction, useApi } from '../ui';
import { fmtClock, fmtDate, nextMondays } from '../../shared/time';

export const POLICY_LABEL: Record<string, string> = {
  interrupt: 'Stop the set. It does not count',
  relocate: 'Move to a free court and carry on',
  grace: 'Finish, if the venue allows extra time',
};

export function SeasonPage() {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<SeasonData>(`/api/seasons/${seasonId}`, { poll: 20000 });
  const [adding, setAdding] = useState(false);
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const tz = data.league.timezone;
  const s = data.season;
  const org = data.role === 'organizer';
  const ranked = data.standings.rows.filter((r) => r.rank !== null);
  const top = ranked.slice(0, 3);
  // Lead with the session that needs attention: live now, else the next one not finished.
  const live = data.sessions.find((x) => x.status === 'live');
  const upcoming = data.sessions.find((x) => x.status === 'draft' || x.status === 'ready');
  const lead = live ?? upcoming;
  const past = data.sessions.filter((x) => x !== lead);
  const noPlayers = data.roster.filter((p) => p.enrolled).length === 0;
  const when = (x: SeasonData['sessions'][number]) => `${fmtDate(x.scheduledStart, tz)} · ${fmtClock(x.scheduledStart, tz)}–${fmtClock(x.scheduledEnd, tz)}`;
  return (
    <div className="wrap">
      <div className="eyebrow">{s.name}</div>
      <h1>{live ? 'Playing now' : upcoming ? 'Next session' : 'Season'}</h1>
      {s.demoAssumptions && <div className="banner">This is the demo season. Its court rules are examples, not agreed with the venue.</div>}
      {!s.demoAssumptions && s.phase === 'pilot' && <div className="banner">Pilot season. Everything is recorded, but these results are kept apart from the official competition and from any future ratings.</div>}

      <div className="kpis" aria-label="Totals from your recorded results">
        <div className="kpi"><div className="v">{data.sessions.length}</div><div className="l">{data.sessions.length === 1 ? 'Session' : 'Sessions'}</div></div>
        <div className="kpi"><div className="v">{data.standings.reconciliation.validatedResults}</div><div className="l">Sets counted</div></div>
        <div className="kpi"><div className="v">{data.standings.reconciliation.totalWins}</div><div className="l">Victories</div></div>
      </div>

      {lead ? (
        <div className="card lead">
          <div className="row between">
            <h2 style={{ margin: 0 }}>{lead.label}</h2>
            <SessionStatus status={lead.displayStatus} />
          </div>
          <p>{when(lead)}</p>
          <p className="muted">
            {lead.status === 'live'
              ? `${lead.attendance} checked in · ${lead.rankedCompleted} ${lead.rankedCompleted === 1 ? 'set' : 'sets'} finished`
              : lead.displayStatus === 'ready'
                ? `${lead.rsvpYes} expected. Everything is set: go live when you are at the courts.`
                : 'Not set up yet. Add the court times the venue confirmed before you can go live.'}
          </p>
        </div>
      ) : (
        <div className="card lead">
          <h2 style={{ margin: 0 }}>No active session</h2>
          <p className="muted">{org ? 'Create a session to start. It will appear here, ready to set up.' : 'The organizer has not added the next date yet.'}</p>
        </div>
      )}
      {org && noPlayers && (
        <div className="banner">
          No players yet. <Link to={`/s/${s.id}/players`}>Add your players</Link> first; you can paste a whole list.
        </div>
      )}

      <h2>Leaders</h2>
      {top.length === 0 ? (
        <p className="muted">Nobody has a result yet. The top three appear here after the first finished set.</p>
      ) : (
        <div className="card">
          <ul className="list">
            {top.map((r) => (
              <li key={r.playerId}>
                <span className="big" style={{ minWidth: 40 }}>{r.rank}</span>
                <span className="who">
                  <strong>{r.name}</strong>
                  <small>
                    {r.wins} {r.wins === 1 ? 'win' : 'wins'} from {r.appearances} {r.appearances === 1 ? 'set' : 'sets'}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          <Link className="btn ghost block" to={`/s/${s.id}/standings`}>
            See full standings
          </Link>
        </div>
      )}

      {past.length > 0 && (
        <>
          <h2>All sessions</h2>
          <div className="menu">
            {past.map((x) => (
              <Link key={x.id} to={x.status === 'draft' || x.status === 'ready' ? `/session/${x.id}/setup` : `/session/${x.id}/live`}>
                <strong>{x.label}</strong>
                <span>
                  {fmtDate(x.scheduledStart, tz)} · {x.status === 'closed' || x.status === 'reopened' ? `${x.attendance} played, ${x.rankedCompleted} sets` : x.displayStatus === 'ready' ? 'ready to go live' : 'not set up yet'}
                </span>
              </Link>
            ))}
          </div>
        </>
      )}

      {org && (
        <>
          <h2>Plan ahead</h2>
          {adding ? <NewSession seasonId={s.id} tz={tz} onDone={() => { setAdding(false); reload(); }} onCancel={() => setAdding(false)} /> : <button className="btn ghost" onClick={() => setAdding(true)}>Add a session date</button>}
          {!LOCAL && <PublicLink />}
          {LOCAL && data.sessions.length > 0 && <DeleteSession sessions={data.sessions} tz={tz} onDone={reload} />}
        </>
      )}

      {lead && lead.status === 'live' && (
        <ActionBar title={lead.label} detail="Session in progress">
          <Link className="btn primary" to={`/session/${lead.id}/live`}>
            Open session
          </Link>
        </ActionBar>
      )}
      {lead && lead.status !== 'live' && org && (
        <ActionBar title={lead.label} detail={lead.displayStatus === 'ready' ? 'Ready when you are' : 'Needs court times'}>
          <Link className="btn primary" to={`/session/${lead.id}/setup`}>
            {lead.displayStatus === 'ready' ? 'Review and go live' : 'Set up session'}
          </Link>
        </ActionBar>
      )}
    </div>
  );
}

/** Remove a session that should never have counted (a trial run, a wrong date). The deletion stays listed in History. */
function DeleteSession({ sessions, tz, onDone }: { sessions: SeasonData['sessions']; tz: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState('');
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const { busy, run } = useAction();
  const pick = sessions.find((x) => x.id === id);
  const played = !!pick && (pick.rankedCompleted > 0 || pick.status === 'closed' || pick.status === 'reopened' || pick.status === 'live');
  const close = () => { setOpen(false); setId(''); setReason(''); setSure(false); };
  if (!open) return <button className="btn ghost" onClick={() => setOpen(true)}>Delete a session</button>;
  return (
    <div className="card">
      <h3>Delete a session</h3>
      <p className="muted">For a trial run or a wrong date. Everything recorded in that session is removed and its points leave the standings. To fix one wrong score, use a correction in History instead.</p>
      <label className="field">
        Session
        <select id="delete-session" value={id} onChange={(e) => { setId(e.target.value); setSure(false); }}>
          <option value="">Choose…</option>
          {sessions.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label} · {fmtDate(x.scheduledStart, tz)} · {x.attendance} checked in, {x.rankedCompleted} sets
            </option>
          ))}
        </select>
      </label>
      {pick && (
        <label className="field">
          Why is it being deleted?{played ? '' : ' (optional)'}
          <input id="delete-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Trial run, not a real session" />
        </label>
      )}
      <div className="row">
        <button
          className={sure ? 'btn danger' : 'btn'}
          disabled={busy || !pick || (played && reason.trim().length < 3)}
          onClick={() => {
            if (!sure) return setSure(true);
            void run(async () => {
              await api.post(`/api/sessions/${id}/delete`, { reason });
              close();
              onDone();
            }, 'Session deleted. It is listed in History.');
          }}
        >
          {sure ? `Yes, delete ${pick?.label ?? ''} for good` : 'Delete session'}
        </button>
        <button className="btn ghost" disabled={busy} onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

function NewSession({ seasonId, tz, onDone, onCancel }: { seasonId: string; tz: string; onDone: () => void; onCancel: () => void }) {
  const [date, setDate] = useState(() => nextMondays(Date.now(), 1, tz)[0]);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('14:00');
  const [label, setLabel] = useState('Monday');
  const [courts, setCourts] = useState<number[]>([1, 2, 3]);
  const { busy, run } = useAction();
  return (
    <div className="card">
      <h3>Add a session date</h3>
      <label className="field">
        Name
        <input id="session-label" value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="field">
        Date
        <input id="session-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className="win-row">
        <label className="field">
          Start
          <input id="session-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="field">
          End
          <input id="session-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <CourtPicker id="session-court" value={courts} onChange={setCourts} />
      <p className="muted">Times are in {tz.replace('_', ' ')} time. Tick only the courts you really have; each is open for the whole session.</p>
      <div className="row">
        <button
          className="btn primary"
          disabled={busy || !label.trim() || courts.length === 0}
          onClick={() =>
            run(async () => {
              await api.post(`/api/seasons/${seasonId}/sessions`, { label, localDate: date, startTime: start, endTime: end, courts });
              onDone();
            }, `${label} added.`)
          }
        >
          Add session
        </button>
        <button className="btn ghost" onClick={onCancel}>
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
