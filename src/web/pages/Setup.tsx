import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, sendCommand, type ApiError } from '../api';
import type { Forecast, LiveData } from '../types';
import { ErrorBox, Loading, SessionStatus, useAction, useApi } from '../ui';
import { fmtClock, fmtDate, zonedToInstant } from '../../shared/time';
import { POLICY_LABEL } from './Season';

type Win = { start: string; end: string; status: 'confirmed' | 'provisional'; purpose: 'league' | 'development' };

export function SetupPage({ sessionId }: { sessionId: string }) {
  const { data, error, reload } = useApi<LiveData>(`/api/sessions/${sessionId}/live`);
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const tz = data.league.timezone;
  const s = data.session;
  const editable = data.role === 'organizer' && s.status !== 'closed';
  return (
    <div className="wrap">
      <nav className="nav">
        <Link to={`/s/${data.season.id}`}>← {data.season.name}</Link>
        {s.status === 'live' && <Link to={`/session/${s.id}/live`}>Live dashboard</Link>}
      </nav>
      <div className="row between">
        <h1>
          {s.label} setup · {fmtDate(s.scheduledStart ?? data.now, tz)}
        </h1>
        <SessionStatus status={s.displayStatus} />
      </div>
      <p className="muted">You can save a draft with incomplete information. The checklist shows what live ranked play needs.</p>
      <Checklist data={data} onDone={reload} />
      <SessionTimes data={data} editable={editable} onDone={reload} />
      <CourtEditor data={data} editable={editable} onDone={reload} />
      <Rsvps data={data} editable={editable} onDone={reload} />
      <CoachSettings data={data} editable={editable} onDone={reload} />
      <ForecastPanel sessionId={sessionId} tz={tz} live={s.status === 'live'} />
    </div>
  );
}

function Checklist({ data, onDone }: { data: LiveData; onDone: () => void }) {
  const { busy, run } = useAction();
  const s = data.session;
  const ok = data.checklist.every((c) => c.ok);
  return (
    <div className={`card ${ok ? '' : 'warning'}`}>
      <h3>Before live ranked play</h3>
      <ul className="list">
        {data.checklist.map((c) => (
          <li key={c.label}>
            <span>
              <span aria-hidden>{c.ok ? '✅' : '⬜'}</span> {c.label}
            </span>
            <span className={`pill ${c.ok ? 'ok' : 'warn'}`}>{c.ok ? 'Done' : 'Needed'}</span>
          </li>
        ))}
      </ul>
      {!data.season.scoringConfirmed && (
        <p>
          Confirm standings rules on the <Link to={`/s/${data.season.id}/rules`}>Rules page</Link>.
        </p>
      )}
      {(s.status === 'draft' || s.status === 'ready') && data.role === 'organizer' && (
        <button
          className="btn primary block"
          disabled={busy || !ok}
          onClick={() => run(async () => { const r = await sendCommand(s.id, { type: 'activate' }); onDone(); return r; }, 'Session is live.')}
        >
          Activate live session
        </button>
      )}
      {s.status === 'live' && <Link className="btn primary block" to={`/session/${s.id}/live`}>Go to live dashboard</Link>}
    </div>
  );
}

function SessionTimes({ data, editable, onDone }: { data: LiveData; editable: boolean; onDone: () => void }) {
  const tz = data.league.timezone;
  const s = data.session;
  const [start, setStart] = useState(fmtClock(s.scheduledStart, tz));
  const [end, setEnd] = useState(fmtClock(s.scheduledEnd, tz));
  const [policy, setPolicy] = useState(s.boundaryPolicy);
  const [confirmed, setConfirmed] = useState(s.boundaryPolicyConfirmed);
  const { busy, run } = useAction();
  return (
    <div className="card">
      <h3>Times and booking-boundary policy (launch decision B)</h3>
      <div className="win-row">
        <label className="field">Start<input type="time" value={start} disabled={!editable} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="field">End<input type="time" value={end} disabled={!editable} onChange={(e) => setEnd(e.target.value)} /></label>
      </div>
      <p className="explain">When a full set is still running at a court’s hard booking end, what has the venue agreed?</p>
      {(['interrupt', 'relocate', 'grace'] as const).map((p) => (
        <label className="check" key={p}>
          <input type="radio" name="policy" disabled={!editable} checked={policy === p} onChange={() => setPolicy(p)} />
          <span>
            <strong>{POLICY_LABEL[p]}</strong>
            <br />
            <small>
              {p === 'interrupt' && 'The set stops; minutes are kept but no ranked result is created.'}
              {p === 'relocate' && 'Move the same match to a free, confirmed court. Same teams and score; no second result.'}
              {p === 'grace' && 'Only with an explicit extension approved by ProSmash and recorded per match. Do not assume grace time exists.'}
            </small>
          </span>
        </label>
      ))}
      <label className="check">
        <input type="checkbox" disabled={!editable} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I have confirmed this policy with ProSmash for this session.</span>
      </label>
      {s.demoAssumptions && !confirmed && <div className="banner warn">Demo mode: “interrupt, no ranked result” is used as a labeled demo assumption until you confirm a venue-agreed policy.</div>}
      <p className="muted">The {data.rules.startBufferMinutes}-minute start buffer is a visible pilot assumption. It lowers overrun risk but cannot guarantee completion.</p>
      {editable && (
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const date = data.session.localDate;
              const r = await sendCommand(s.id, { type: 'configure', scheduledStart: zonedToInstant(date, start, tz), scheduledEnd: zonedToInstant(date, end, tz), boundaryPolicy: policy, boundaryPolicyConfirmed: confirmed, demoAssumptions: s.demoAssumptions });
              onDone();
              return r;
            }, 'Saved.')
          }
        >
          Save times and policy
        </button>
      )}
    </div>
  );
}

function CourtEditor({ data, editable, onDone }: { data: LiveData; editable: boolean; onDone: () => void }) {
  return (
    <div className="card">
      <h3>Court windows</h3>
      <p className="muted">
        Enter only what ProSmash has confirmed. Private bookings take priority. Three courts at 12+ attendees is a planning expectation, not a confirmation. Provisional time is shown in forecasts as a separate scenario and never authorizes play.
      </p>
      {data.courts.map((c) => (
        <CourtRow key={`${c.no}-${c.revision}`} data={data} court={c.no} editable={editable} onDone={onDone} />
      ))}
    </div>
  );
}

function CourtRow({ data, court, editable, onDone }: { data: LiveData; court: number; editable: boolean; onDone: () => void }) {
  const tz = data.league.timezone;
  const c = data.courts.find((x) => x.no === court)!;
  const init = (): Win[] => c.windows.map((w) => ({ start: fmtClock(w.start, tz), end: fmtClock(w.end, tz), status: w.status, purpose: w.purpose }));
  const [wins, setWins] = useState<Win[]>(init);
  const [dirty, setDirty] = useState(false);
  const { busy, run } = useAction();
  const update = (i: number, patch: Partial<Win>) => {
    setWins((ws) => ws.map((w, j) => (j === i ? { ...w, ...patch } : w)));
    setDirty(true);
  };
  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
      <div className="row between">
        <strong>Court {court}</strong>
        <small className="muted">{wins.length === 0 ? 'Not available' : `${wins.length} window${wins.length > 1 ? 's' : ''}`}</small>
      </div>
      {wins.map((w, i) => (
        <div className="win-row-3" key={i}>
          <label className="field">From<input type="time" value={w.start} disabled={!editable} onChange={(e) => update(i, { start: e.target.value })} /></label>
          <label className="field">To<input type="time" value={w.end} disabled={!editable} onChange={(e) => update(i, { end: e.target.value })} /></label>
          <label className="field">
            Status
            <select value={w.status} disabled={!editable} onChange={(e) => update(i, { status: e.target.value as Win['status'] })}>
              <option value="confirmed">Confirmed</option>
              <option value="provisional">Provisional</option>
            </select>
          </label>
          <label className="field">
            Use
            <select value={w.purpose} disabled={!editable} onChange={(e) => update(i, { purpose: e.target.value as Win['purpose'] })}>
              <option value="league">League</option>
              <option value="development">Coach development</option>
            </select>
          </label>
          {editable && (
            <button className="btn small danger" onClick={() => { setWins((ws) => ws.filter((_, j) => j !== i)); setDirty(true); }} aria-label={`Remove window ${i + 1} on court ${court}`}>
              Remove
            </button>
          )}
        </div>
      ))}
      {editable && (
        <div className="row">
          <button className="btn small" onClick={() => { setWins((ws) => [...ws, { start: fmtClock(data.session.scheduledStart, tz), end: fmtClock(data.session.scheduledEnd, tz), status: 'confirmed', purpose: 'league' }]); setDirty(true); }}>
            + Add window
          </button>
          {dirty && (
            <button
              className="btn small primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const date = data.session.localDate;
                  const windows = wins.map((w) => ({ start: zonedToInstant(date, w.start, tz), end: zonedToInstant(date, w.end, tz), status: w.status, purpose: w.purpose }));
                  const r = await sendCommand(data.session.id, { type: 'setWindows', court, windows, reason: 'Updated from ProSmash confirmation' });
                  setDirty(false);
                  onDone();
                  return r;
                }, `Court ${court} saved.`)
              }
            >
              Save Court {court}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Rsvps({ data, editable, onDone }: { data: LiveData; editable: boolean; onDone: () => void }) {
  const tz = data.league.timezone;
  const { run } = useAction();
  const yes = data.players.filter((p) => p.rsvp?.status === 'yes').length;
  const save = (p: LiveData['players'][number], patch: { status?: 'yes' | 'maybe' | 'no'; arrival?: string; departure?: string }) => {
    const date = data.session.localDate;
    const status = patch.status ?? p.rsvp?.status ?? 'yes';
    const arr = patch.arrival !== undefined ? patch.arrival : p.rsvp?.expectedArrival ? fmtClock(p.rsvp.expectedArrival, tz) : '';
    const dep = patch.departure !== undefined ? patch.departure : p.rsvp?.expectedDeparture ? fmtClock(p.rsvp.expectedDeparture, tz) : '';
    return run(async () => {
      const r = await sendCommand(data.session.id, { type: 'setRsvp', playerId: p.id, status, expectedArrival: arr ? zonedToInstant(date, arr, tz) : null, expectedDeparture: dep ? zonedToInstant(date, dep, tz) : null });
      onDone();
      return r;
    });
  };
  return (
    <details className="card">
      <summary>
        Expected attendance (RSVP plans) — {yes} yes
      </summary>
      <p className="muted">Plans inform forecasts only. An expected arrival never makes a player eligible before they check in.</p>
      <ul className="list">
        {data.players.filter((p) => !p.archived).map((p) => (
          <li key={p.id} style={{ flexWrap: 'wrap' }}>
            <span className="who">
              <strong>{p.name}</strong>
            </span>
            <span className="seg" role="group" aria-label={`RSVP for ${p.name}`}>
              {(['yes', 'maybe', 'no'] as const).map((st) => (
                <button key={st} className={p.rsvp?.status === st ? 'on' : ''} disabled={!editable} onClick={() => save(p, { status: st })}>
                  {st[0].toUpperCase() + st.slice(1)}
                </button>
              ))}
            </span>
            {p.rsvp?.status === 'yes' && (
              <span className="row" style={{ width: '100%' }}>
                <label className="field" style={{ flex: 1 }}>
                  Arrives
                  <input type="time" defaultValue={p.rsvp.expectedArrival ? fmtClock(p.rsvp.expectedArrival, tz) : ''} disabled={!editable} onBlur={(e) => save(p, { arrival: e.target.value })} />
                </label>
                <label className="field" style={{ flex: 1 }}>
                  Leaves
                  <input type="time" defaultValue={p.rsvp.expectedDeparture ? fmtClock(p.rsvp.expectedDeparture, tz) : ''} disabled={!editable} onBlur={(e) => save(p, { departure: e.target.value })} />
                </label>
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function CoachSettings({ data, editable, onDone }: { data: LiveData; editable: boolean; onDone: () => void }) {
  const tz = data.league.timezone;
  const s = data.session;
  const { busy, run } = useAction();
  const cmd = (c: Record<string, unknown>, msg?: string) => run(async () => { const r = await sendCommand(s.id, c); onDone(); return r; }, msg);
  return (
    <details className="card">
      <summary>
        Coach — {s.coachingEnabled ? 'coaching enabled' : 'coaching off'} · {s.coach.available ? 'available' : 'not available'}
      </summary>
      <p className="explain">
        One shared coach. Coach sets are unranked: no wins, losses or result bands, and coach time earns no ranked opportunity credit. Coaching is off until you enable it, each player must consent this session, and ranked play always takes priority.
      </p>
      <label className="check">
        <input type="checkbox" checked={s.coach.available} disabled={!editable || busy} onChange={(e) => cmd({ type: 'setCoach', available: e.target.checked, from: s.scheduledStart, until: s.scheduledEnd })} />
        <span>Coach is expected {fmtClock(s.scheduledStart, tz)}–{fmtClock(s.scheduledEnd, tz)}</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={s.coachingEnabled} disabled={!editable || busy} onChange={(e) => cmd({ type: 'setCoaching', enabled: e.target.checked }, e.target.checked ? 'Coaching enabled for this session.' : 'Coaching disabled.')} />
        <span>Enable standby coaching for this session</span>
      </label>
      <h3>Per-session consent</h3>
      <p className="muted">Record consent only after confirming it with the player today. It is never assumed from RSVP or past sessions.</p>
      <ul className="list">
        {data.players.filter((p) => p.rsvp?.status === 'yes' || p.present).map((p) => (
          <li key={p.id}>
            <span className="who">
              <strong>{p.name}</strong>
              <small>{p.consent ? 'Consented' : 'No consent recorded'}</small>
            </span>
            {editable && (
              <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'setConsent', playerId: p.id, consent: !p.consent, source: 'Confirmed in person by organizer' })}>
                {p.consent ? 'Withdraw' : 'Record consent'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ForecastPanel({ sessionId, tz, live }: { sessionId: string; tz: string; live: boolean }) {
  const [scenario, setScenario] = useState<'confirmed' | 'with_provisional'>('confirmed');
  const [coach, setCoach] = useState<'as_configured' | 'off'>('as_configured');
  const [rest, setRest] = useState(0.15);
  const [f, setF] = useState<Forecast | null>(null);
  const { busy, run } = useAction();
  const go = () =>
    run(async () => {
      try {
        setF(await api.post<Forecast>(`/api/sessions/${sessionId}/forecast`, { trajectories: 200, includeProvisional: scenario === 'with_provisional', coachPolicy: coach, restProbability: rest }));
      } catch (e) {
        if ((e as ApiError).code !== 'superseded') throw e; // a newer request replaced this one
      }
    });
  useEffect(() => {
    void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario, coach]);
  return (
    <div className="card">
      <h3>Capacity forecast {live ? '(rest of session)' : ''}</h3>
      <div className="row">
        <span className="seg" role="group" aria-label="Court scenario">
          <button className={scenario === 'confirmed' ? 'on' : ''} onClick={() => setScenario('confirmed')}>Confirmed courts</button>
          <button className={scenario === 'with_provisional' ? 'on' : ''} onClick={() => setScenario('with_provisional')}>+ Provisional</button>
        </span>
        <span className="seg" role="group" aria-label="Coach policy">
          <button className={coach === 'as_configured' ? 'on' : ''} onClick={() => setCoach('as_configured')}>Coach as set</button>
          <button className={coach === 'off' ? 'on' : ''} onClick={() => setCoach('off')}>Coach off</button>
        </span>
      </div>
      <label className="field">
        Rest chance after a set: {(rest * 100).toFixed(0)}%
        <input type="range" min={0} max={0.6} step={0.05} value={rest} onChange={(e) => setRest(+e.target.value)} onMouseUp={go} onTouchEnd={go} />
      </label>
      {busy && !f && <Loading what="Running 200 trajectories" />}
      {f && (
        <>
          {scenario === 'with_provisional' && <div className="banner warn">Planning scenario: provisional time is treated as confirmed here only.</div>}
          <div className="kpis">
            <div className="kpi">
              <div className="v">{f.ranked.p05}–{f.ranked.p95}</div>
              <div className="l">{live ? 'More' : ''} completed ranked sets (90% of simulated outcomes), median {f.ranked.p50}</div>
            </div>
            <div className="kpi">
              <div className="v">{f.grossCourtOnly.mean?.toFixed(1)}</div>
              <div className="l">Naive court-only count (ignores players — for comparison, overstates)</div>
            </div>
            <div className="kpi">
              <div className="v">{f.interrupted.p50}</div>
              <div className="l">Median interrupted sets</div>
            </div>
            <div className="kpi">
              <div className="v">{f.playerCount}</div>
              <div className="l">Players in the plan</div>
            </div>
            {(f.coach.mean ?? 0) > 0 && (
              <div className="kpi">
                <div className="v">{f.coach.p05}–{f.coach.p95}</div>
                <div className="l">Coach sets</div>
              </div>
            )}
          </div>
          {live && <p className="muted">Already completed today: {f.completedSoFar}.</p>}
          <details>
            <summary>Per-player ranges ({f.perPlayer.length})</summary>
            <p className="muted">Total completed ranked sets today, 10th–90th percentile of simulated outcomes. Not a promise.</p>
            <ul className="list">
              {f.perPlayer.map((p) => (
                <li key={p.playerId}>
                  <span>{p.name}</span>
                  <span className="mono">{p.p10 === p.p90 ? p.p50 : `${p.p10}–${p.p90}`}</span>
                </li>
              ))}
            </ul>
          </details>
          <details>
            <summary>Model assumptions</summary>
            <ul>
              {f.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
            <p className="muted">
              Generated {fmtClock(f.generatedAt, tz)} · {f.trajectories} trajectories in {Math.round(f.computeMs)} ms.
            </p>
          </details>
          <button className="btn small" onClick={go} disabled={busy}>
            {busy ? 'Running…' : 'Re-run forecast'}
          </button>
        </>
      )}
    </div>
  );
}
