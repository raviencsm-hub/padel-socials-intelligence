import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, sendCommand, type ApiError } from '../api';
import type { Forecast, LiveData } from '../types';
import { ActionBar, ErrorBox, Loading, SessionStatus, useAction, useApi } from '../ui';
import { fmtClock, fmtDate, zonedToInstant } from '../../shared/time';
import { POLICY_LABEL } from './Season';

type Win = { start: string; end: string; status: 'confirmed' | 'provisional'; purpose: 'league' | 'development' };
const STEPS = ['When', 'Courts', 'If time runs out', 'Who is coming', 'Coach', 'Go live'] as const;

/** Session setup as short steps: one decision per screen, one primary action at the bottom. */
export function SetupPage({ sessionId }: { sessionId: string }) {
  const { data, error, reload } = useApi<LiveData>(`/api/sessions/${sessionId}/live`);
  const [step, setStep] = useState(0);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    // Open on the first thing that still needs doing.
    if (!data || started) return;
    setStarted(true);
    const c = data.checklist;
    if (data.session.status === 'live') setStep(1);
    else if (c.every((x) => x.ok)) setStep(5);
    else if (!c[1]?.ok) setStep(data.session.scheduledStart ? 1 : 0);
    else if (!c[2]?.ok) setStep(2);
    else setStep(5);
  }, [data, started]);
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const tz = data.league.timezone;
  const s = data.session;
  const editable = data.role === 'organizer' && s.status !== 'closed';
  const go = (n: number) => {
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    window.scrollTo(0, 0);
  };
  const nav = { step, next: () => go(step + 1), back: step > 0 ? () => go(step - 1) : undefined };
  return (
    <div className="wrap">
      <div className="row between">
        <Link className="btn quiet" to={s.status === 'live' ? `/session/${s.id}/live` : `/s/${data.season.id}`}>
          {s.status === 'live' ? 'Back to the session' : 'Back to home'}
        </Link>
        <SessionStatus status={s.displayStatus} />
      </div>
      <div className="eyebrow" style={{ marginTop: 8 }}>
        {s.label} · {fmtDate(s.scheduledStart ?? data.now, tz)} · step {step + 1} of {STEPS.length}
      </div>
      <div className="steps" aria-hidden>
        {STEPS.map((x, i) => (
          <span key={x} className={i < step ? 'done' : i === step ? 'now' : ''} />
        ))}
      </div>
      {!editable && <div className="banner">This session is finished, so its setup can no longer be changed.</div>}
      {step === 0 && <TimesStep data={data} editable={editable} onDone={reload} nav={nav} />}
      {step === 1 && <CourtsStep data={data} editable={editable} onDone={reload} nav={nav} />}
      {step === 2 && <PolicyStep data={data} editable={editable} onDone={reload} nav={nav} />}
      {step === 3 && <RsvpStep data={data} editable={editable} onDone={reload} nav={nav} />}
      {step === 4 && <CoachStep data={data} editable={editable} onDone={reload} nav={nav} />}
      {step === 5 && <GoLiveStep data={data} onDone={reload} nav={nav} goTo={go} />}
    </div>
  );
}

type Nav = { step: number; next: () => void; back?: () => void };
type StepProps = { data: LiveData; editable: boolean; onDone: () => void; nav: Nav };

function StepBar({ nav, label, onPrimary, disabled, detail, children }: { nav: Nav; label: string; onPrimary: () => void; disabled?: boolean; detail?: ReactNode; children?: ReactNode }) {
  return (
    <ActionBar tabs={false} title={STEPS[nav.step]} detail={detail ?? (nav.step + 1 < STEPS.length ? `Next: ${STEPS[nav.step + 1]}` : undefined)}>
      {nav.back && (
        <button className="btn ghost" onClick={nav.back}>
          Back
        </button>
      )}
      {children ?? (
        <button className="btn primary" disabled={disabled} onClick={onPrimary}>
          {label}
        </button>
      )}
    </ActionBar>
  );
}

function TimesStep({ data, editable, onDone, nav }: StepProps) {
  const tz = data.league.timezone;
  const s = data.session;
  const [start, setStart] = useState(fmtClock(s.scheduledStart, tz));
  const [end, setEnd] = useState(fmtClock(s.scheduledEnd, tz));
  const { busy, run } = useAction();
  const changed = start !== fmtClock(s.scheduledStart, tz) || end !== fmtClock(s.scheduledEnd, tz);
  const bad = !(start && end && start < end);
  return (
    <>
      <h1>When do you play?</h1>
      <p className="muted">The start and end of the whole session, in {tz.replace('_', ' ')} time.</p>
      <div className="card">
        <div className="win-row">
          <label className="field">
            Start
            <input id="setup-start" type="time" value={start} disabled={!editable} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="field">
            End
            <input id="setup-end" type="time" value={end} disabled={!editable} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        {bad && <p>The end has to be after the start.</p>}
      </div>
      <StepBar
        nav={nav}
        label={changed && editable ? 'Save and continue' : 'Continue'}
        disabled={busy || bad}
        onPrimary={() => {
          if (!changed || !editable) return nav.next();
          void run(async () => {
            const date = s.localDate;
            const r = await sendCommand(s.id, { type: 'configure', scheduledStart: zonedToInstant(date, start, tz), scheduledEnd: zonedToInstant(date, end, tz), boundaryPolicy: s.boundaryPolicy, boundaryPolicyConfirmed: s.boundaryPolicyConfirmed, demoAssumptions: s.demoAssumptions });
            onDone();
            nav.next();
            return r;
          }, 'Times saved.');
        }}
      />
    </>
  );
}

function CourtsStep({ data, editable, onDone, nav }: StepProps) {
  const [dirty, setDirty] = useState<Record<number, boolean>>({});
  const unsaved = Object.entries(dirty).filter(([, v]) => v).map(([k]) => k);
  const confirmed = data.courts.filter((c) => c.windows.some((w) => w.status === 'confirmed')).length;
  return (
    <>
      <h1>Which courts do you have?</h1>
      <p className="muted">Enter only the times the venue has confirmed. Leave a court empty if you do not have it. Other bookings come first, so a court can have a gap in the middle.</p>
      {data.courts.map((c) => (
        <CourtRow key={`${c.no}-${c.revision}`} data={data} court={c.no} editable={editable} onDone={onDone} onDirty={(d) => setDirty((x) => ({ ...x, [c.no]: d }))} />
      ))}
      <StepBar
        nav={nav}
        label="Continue"
        disabled={unsaved.length > 0}
        detail={unsaved.length ? `Save Court ${unsaved.join(', ')} first` : confirmed ? `${confirmed} ${confirmed === 1 ? 'court' : 'courts'} confirmed` : 'No court confirmed yet'}
        onPrimary={nav.next}
      />
    </>
  );
}

function CourtRow({ data, court, editable, onDone, onDirty }: { data: LiveData; court: number; editable: boolean; onDone: () => void; onDirty: (d: boolean) => void }) {
  const tz = data.league.timezone;
  const c = data.courts.find((x) => x.no === court)!;
  const init = (): Win[] => c.windows.map((w) => ({ start: fmtClock(w.start, tz), end: fmtClock(w.end, tz), status: w.status, purpose: w.purpose }));
  const [wins, setWins] = useState<Win[]>(init);
  const [dirty, setDirtyState] = useState(false);
  const { busy, run } = useAction();
  const setDirty = (d: boolean) => {
    setDirtyState(d);
    onDirty(d);
  };
  const update = (i: number, patch: Partial<Win>) => {
    setWins((ws) => ws.map((w, j) => (j === i ? { ...w, ...patch } : w)));
    setDirty(true);
  };
  return (
    <div className="card">
      <div className="row between">
        <h3 style={{ margin: 0 }}>Court {court}</h3>
        <small>{wins.length === 0 ? 'Not booked' : wins.map((w) => `${w.start}–${w.end}`).join(', ')}</small>
      </div>
      {wins.map((w, i) => (
        <div key={i} style={{ marginTop: 8 }}>
          <div className="win-row">
            <label className="field">
              From
              <input type="time" value={w.start} disabled={!editable} onChange={(e) => update(i, { start: e.target.value })} />
            </label>
            <label className="field">
              To
              <input type="time" value={w.end} disabled={!editable} onChange={(e) => update(i, { end: e.target.value })} />
            </label>
          </div>
          <details>
            <summary>{w.status === 'confirmed' ? 'Confirmed by the venue' : 'Not confirmed yet'}{w.purpose === 'development' ? ' · coaching court' : ''}</summary>
            <label className="field">
              Is this time confirmed?
              <select value={w.status} disabled={!editable} onChange={(e) => update(i, { status: e.target.value as Win['status'] })}>
                <option value="confirmed">Yes, the venue confirmed it</option>
                <option value="provisional">Not yet (cannot be used until it is)</option>
              </select>
            </label>
            <label className="field">
              What is it for?
              <select value={w.purpose} disabled={!editable} onChange={(e) => update(i, { purpose: e.target.value as Win['purpose'] })}>
                <option value="league">League sets</option>
                <option value="development">Coaching only (no league sets)</option>
              </select>
            </label>
            {editable && (
              <button className="btn danger small" onClick={() => { setWins((ws) => ws.filter((_, j) => j !== i)); setDirty(true); }}>
                Remove this time
              </button>
            )}
          </details>
        </div>
      ))}
      {editable && (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn ghost small" onClick={() => { setWins((ws) => [...ws, { start: fmtClock(data.session.scheduledStart, tz), end: fmtClock(data.session.scheduledEnd, tz), status: 'confirmed', purpose: 'league' }]); setDirty(true); }}>
            {wins.length ? 'Add another time' : 'Add a time'}
          </button>
          {dirty && (
            <button
              className="btn small"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const date = data.session.localDate;
                  const windows = wins.map((w) => ({ start: zonedToInstant(date, w.start, tz), end: zonedToInstant(date, w.end, tz), status: w.status, purpose: w.purpose }));
                  const r = await sendCommand(data.session.id, { type: 'setWindows', court, windows, reason: 'Updated from venue confirmation' });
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

function PolicyStep({ data, editable, onDone, nav }: StepProps) {
  const tz = data.league.timezone;
  const s = data.session;
  const [policy, setPolicy] = useState(s.boundaryPolicy);
  const [confirmed, setConfirmed] = useState(s.boundaryPolicyConfirmed);
  const { busy, run } = useAction();
  const changed = policy !== s.boundaryPolicy || confirmed !== s.boundaryPolicyConfirmed;
  const help: Record<string, string> = {
    interrupt: 'The set ends there. The minutes played are kept, but nobody gets a win or a loss.',
    relocate: 'The same four players carry on, on another court you have. One match, one result.',
    grace: 'Only when the venue says yes for that court on the day. You record who agreed.',
  };
  return (
    <>
      <h1>If a set is still going when the court booking ends</h1>
      <p className="muted">Agree this with the venue. New sets only start with {data.rules.startBufferMinutes} minutes left on the court, which makes a cut-off unlikely but cannot rule it out.</p>
      <div role="radiogroup" aria-label="What happens when the booking ends">
        {(['interrupt', 'relocate', 'grace'] as const).map((p) => (
          <label className="choice" key={p}>
            <input type="radio" name="policy" disabled={!editable} checked={policy === p} onChange={() => setPolicy(p)} />
            <span>
              <strong>{POLICY_LABEL[p]}</strong>
              <br />
              <small>{help[p]}</small>
            </span>
          </label>
        ))}
      </div>
      <label className="check">
        <input id="policy-confirmed" type="checkbox" disabled={!editable} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I have agreed this with the venue for this session.</span>
      </label>
      {s.demoAssumptions && !confirmed && <div className="banner">Demo: “stop the set” is used as an example until you tick the box.</div>}
      <StepBar
        nav={nav}
        label={changed && editable ? 'Save and continue' : 'Continue'}
        disabled={busy}
        detail={confirmed ? 'Agreed with the venue' : s.demoAssumptions ? 'Demo example in use' : 'Not agreed yet: needed to go live'}
        onPrimary={() => {
          if (!changed || !editable) return nav.next();
          void run(async () => {
            const r = await sendCommand(s.id, { type: 'configure', scheduledStart: s.scheduledStart, scheduledEnd: s.scheduledEnd, boundaryPolicy: policy, boundaryPolicyConfirmed: confirmed, demoAssumptions: s.demoAssumptions });
            onDone();
            nav.next();
            return r;
          }, 'Saved.');
        }}
      />
      <span hidden>{tz}</span>
    </>
  );
}

function RsvpStep({ data, editable, onDone, nav }: StepProps) {
  const tz = data.league.timezone;
  const { run } = useAction();
  const yes = data.players.filter((p) => p.rsvp?.status === 'yes').length;
  const roster = data.players.filter((p) => !p.archived);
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
    <>
      <h1>Who is coming?</h1>
      <p className="muted">Optional. It makes the forecast better and lets you check everyone in with one tap. Nobody counts as present until you check them in on the day.</p>
      {roster.length === 0 ? (
        <div className="card">
          <p>
            There are no players yet. <Link to={`/s/${data.season.id}/players`}>Add your players</Link>, then come back.
          </p>
        </div>
      ) : (
        <ul className="list">
          {roster.map((p) => (
            <li key={p.id} className="card" style={{ margin: 0, padding: 12, flexWrap: 'wrap' }}>
              <span className="who">
                <strong>{p.name}</strong>
              </span>
              <span className="seg" role="group" aria-label={`Is ${p.name} coming?`}>
                {(['yes', 'maybe', 'no'] as const).map((st) => (
                  <button key={st} className={p.rsvp?.status === st ? 'on' : ''} aria-pressed={p.rsvp?.status === st} disabled={!editable} onClick={() => save(p, { status: st })}>
                    {st === 'yes' ? 'Yes' : st === 'maybe' ? 'Maybe' : 'No'}
                  </button>
                ))}
              </span>
              {p.rsvp?.status === 'yes' && (
                <details style={{ width: '100%' }}>
                  <summary>Arriving late or leaving early?</summary>
                  <div className="win-row">
                    <label className="field">
                      Arrives
                      <input type="time" defaultValue={p.rsvp.expectedArrival ? fmtClock(p.rsvp.expectedArrival, tz) : ''} disabled={!editable} onBlur={(e) => save(p, { arrival: e.target.value })} />
                    </label>
                    <label className="field">
                      Leaves
                      <input type="time" defaultValue={p.rsvp.expectedDeparture ? fmtClock(p.rsvp.expectedDeparture, tz) : ''} disabled={!editable} onBlur={(e) => save(p, { departure: e.target.value })} />
                    </label>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      <StepBar nav={nav} label="Continue" detail={`${yes} coming`} onPrimary={nav.next} />
    </>
  );
}

function CoachStep({ data, editable, onDone, nav }: StepProps) {
  const tz = data.league.timezone;
  const s = data.session;
  const { busy, run } = useAction();
  const cmd = (c: Record<string, unknown>, msg?: string) => run(async () => { const r = await sendCommand(s.id, c); onDone(); return r; }, msg);
  const candidates = data.players.filter((p) => p.rsvp?.status === 'yes' || p.present);
  return (
    <>
      <h1>Is the coach joining?</h1>
      <p className="muted">Optional. When exactly three players are waiting, the coach can make a fourth for a practice set. Practice sets never count in the standings, and league sets always come first.</p>
      <div className="card">
        <label className="check">
          <input id="coach-available" type="checkbox" checked={s.coach.available} disabled={!editable || busy} onChange={(e) => cmd({ type: 'setCoach', available: e.target.checked, from: s.scheduledStart, until: s.scheduledEnd })} />
          <span>The coach is here {fmtClock(s.scheduledStart, tz)}–{fmtClock(s.scheduledEnd, tz)}</span>
        </label>
        <label className="check">
          <input id="coaching-on" type="checkbox" checked={s.coachingEnabled} disabled={!editable || busy} onChange={(e) => cmd({ type: 'setCoaching', enabled: e.target.checked }, e.target.checked ? 'Practice sets with the coach are on for this session.' : 'Practice sets with the coach are off.')} />
          <span>Suggest practice sets with the coach</span>
        </label>
      </div>
      {s.coachingEnabled && (
        <>
          <h2>Who is happy to play with the coach?</h2>
          <p className="muted">Ask each player today. Saying no has no downside for them.</p>
          {candidates.length === 0 ? (
            <p className="muted">Players you marked as coming, or who are checked in, will be listed here.</p>
          ) : (
            <ul className="list">
              {candidates.map((p) => (
                <li key={p.id} className="card" style={{ margin: 0, padding: 12 }}>
                  <span className="who">
                    <strong>{p.name}</strong>
                    <small>{p.consent ? 'Said yes' : 'Not asked, or said no'}</small>
                  </span>
                  {editable && (
                    <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'setConsent', playerId: p.id, consent: !p.consent, source: 'Confirmed in person by organizer' })}>
                      {p.consent ? 'Change to no' : 'Said yes'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <StepBar nav={nav} label="Continue" detail={s.coachingEnabled ? 'Practice sets on' : 'Practice sets off'} onPrimary={nav.next} />
    </>
  );
}

function GoLiveStep({ data, onDone, nav, goTo }: { data: LiveData; onDone: () => void; nav: Nav; goTo: (n: number) => void }) {
  const { busy, run } = useAction();
  const s = data.session;
  const tz = data.league.timezone;
  const navTo = useNavigate();
  const missing = data.checklist.filter((c) => !c.ok);
  const stepFor = [0, 1, 2];
  const plain = ['Session times are set', 'At least one court is confirmed by the venue', 'You agreed what happens if time runs out', 'The standings rule is confirmed'];
  const canEdit = data.role === 'organizer';
  return (
    <>
      <h1>{s.status === 'live' ? 'This session is live' : missing.length ? 'Almost ready' : 'Ready to go live'}</h1>
      <p className="muted">{s.status === 'live' ? 'You can still change courts and who is coming.' : missing.length ? 'Finish these before you can go live.' : 'Go live when you are at the courts. Then check players in as they arrive.'}</p>
      <div className="card">
        <ul className="list">
          {data.checklist.map((c, i) => (
            <li key={c.label}>
              <span className="who">
                <strong style={{ whiteSpace: 'normal' }}>{plain[i] ?? c.label}</strong>
              </span>
              {c.ok ? (
                <span className="pill plain">Done</span>
              ) : i === 3 ? (
                <Link className="btn small" to={`/s/${data.season.id}/rules`}>
                  Confirm
                </Link>
              ) : (
                <button className="btn small" onClick={() => goTo(stepFor[i] ?? 0)}>
                  Finish this
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      <ForecastPanel sessionId={s.id} tz={tz} live={s.status === 'live'} />
      {s.status === 'live' ? (
        <StepBar nav={nav} label="Open session" onPrimary={() => navTo(`/session/${s.id}/live`)} detail="Session in progress" />
      ) : (
        <StepBar
          nav={nav}
          label="Go live"
          disabled={busy || missing.length > 0 || !canEdit || (s.status !== 'draft' && s.status !== 'ready')}
          detail={missing.length ? `${missing.length} thing${missing.length === 1 ? '' : 's'} left to finish` : 'Everything is set'}
          onPrimary={() =>
            void run(async () => {
              const r = await sendCommand(s.id, { type: 'activate' });
              onDone();
              navTo(`/session/${s.id}/live`);
              return r;
            }, 'You are live. Check players in as they arrive.')
          }
        />
      )}
    </>
  );
}

export function ForecastPanel({ sessionId, tz, live }: { sessionId: string; tz: string; live: boolean }) {
  const [scenario, setScenario] = useState<'confirmed' | 'with_provisional'>('confirmed');
  const [f, setF] = useState<Forecast | null>(null);
  const { busy, run } = useAction();
  const go = () =>
    run(async () => {
      try {
        setF(await api.post<Forecast>(`/api/sessions/${sessionId}/forecast`, { trajectories: 200, includeProvisional: scenario === 'with_provisional' }));
      } catch (e) {
        if ((e as ApiError).code !== 'superseded') throw e; // a newer request replaced this one
      }
    });
  useEffect(() => {
    void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario]);
  return (
    <div className="card">
      <h3>How much play to expect {live ? 'for the rest of today' : ''}</h3>
      {busy && !f && <Loading what="Working it out" />}
      {f && f.playerCount === 0 && <p className="muted">Mark who is coming and this will estimate how many sets fit in.</p>}
      {f && f.playerCount > 0 && (
        <>
          <p>
            <span className="big">
              {f.ranked.p05}–{f.ranked.p95}
            </span>{' '}
            {live ? 'more ' : ''}sets, most likely about {f.ranked.p50}
          </p>
          <p className="muted">
            An estimate for {f.playerCount} players from 200 simulated sessions. Set lengths are assumed, not measured here yet, so treat it as a rough guide and not a promise.
          </p>
          <details>
            <summary>Per player</summary>
            <p className="muted">Sets each player is likely to get today.</p>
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
            <summary>What this assumes</summary>
            <div className="seg" role="group" aria-label="Which courts to count" style={{ margin: '8px 0' }}>
              <button className={scenario === 'confirmed' ? 'on' : ''} aria-pressed={scenario === 'confirmed'} onClick={() => setScenario('confirmed')}>
                Confirmed courts only
              </button>
              <button className={scenario === 'with_provisional' ? 'on' : ''} aria-pressed={scenario === 'with_provisional'} onClick={() => setScenario('with_provisional')}>
                Include unconfirmed
              </button>
            </div>
            <p className="muted">Counting only court hours would suggest about {f.grossCourtOnly.mean?.toFixed(0)} sets. That ignores that four players are needed per court, so it overstates.</p>
            <ul>
              {f.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
            <p className="muted">Worked out at {fmtClock(f.generatedAt, tz)}.</p>
          </details>
        </>
      )}
    </div>
  );
}
