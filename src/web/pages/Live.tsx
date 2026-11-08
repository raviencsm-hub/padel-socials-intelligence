import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, sendCommand, ApiError } from '../api';
import type { LiveData, MatchData } from '../types';
import { ErrorBox, Loading, SessionStatus, Sheet, StatusPill, Teams, fmtBalance, useAction, useApi } from '../ui';
import { fmtClock, zonedToInstant } from '../../shared/time';

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random()}`);
type Proposal = LiveData['recommendations']['proposals'][number];
type Player = LiveData['players'][number];

export function LivePage({ sessionId }: { sessionId: string }) {
  const { data, error, reload } = useApi<LiveData>(`/api/sessions/${sessionId}/live`, { poll: 4000 });
  useEffect(() => {
    const h = () => void reload();
    window.addEventListener('mmc:clock', h);
    return () => window.removeEventListener('mmc:clock', h);
  }, [reload]);
  if (error && !data) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading what="Loading live session" /></div>;
  return <Live data={data} reload={reload} stale={!!error} />;
}

function Live({ data, reload, stale }: { data: LiveData; reload: () => void; stale: boolean }) {
  const tz = data.league.timezone;
  const s = data.session;
  const org = data.role === 'organizer' && s.status === 'live';
  const [sheet, setSheet] = useState<null | { kind: string; match?: MatchData; player?: Player; proposal?: Proposal; court?: number }>(null);
  const close = () => setSheet(null);
  const done = () => {
    setSheet(null);
    reload();
  };
  const urgent = data.exceptions.filter((e) => e.severity === 'urgent');
  const other = data.exceptions.filter((e) => e.severity !== 'urgent');
  return (
    <div className="wrap">
      <nav className="nav">
        <Link to={`/s/${data.season.id}`}>← Season</Link>
        <Link to={`/session/${s.id}/setup`}>Setup &amp; forecast</Link>
        <Link to={`/s/${data.season.id}/standings`}>Standings</Link>
      </nav>
      <div className="row between">
        <h1>
          {s.label} · <span className="mono">{fmtClock(data.now, tz)}</span>
        </h1>
        <SessionStatus status={s.displayStatus} />
      </div>
      <p className="muted" style={{ fontSize: '0.88rem' }}>
        Start buffer {data.rules.startBufferMinutes} min (pilot assumption) · boundary: {s.boundaryPolicy}
        {s.boundaryPolicyConfirmed ? '' : s.demoAssumptions ? ' (demo assumption)' : ' (unconfirmed)'} · coaching {s.coachingEnabled ? 'on' : 'off'}
      </p>
      {stale && <div className="banner warn">Connection problem — showing the last saved state. It refreshes automatically.</div>}
      {s.status !== 'live' && (
        <div className="banner info">
          This session is {s.status}. {s.status === 'draft' && <Link to={`/session/${s.id}/setup`}>Finish setup to go live.</Link>}
          {(s.status === 'closed' || s.status === 'reopened') && <Link to={`/s/${data.season.id}/audit`}> Corrections are on the Audit page.</Link>}
        </div>
      )}
      {urgent.map((e, i) => (
        <div key={i} className="banner bad" role="alert">
          <strong>⚠ Action needed:</strong> {e.text}
        </div>
      ))}

      {org && (
        <>
          <h2>Next up</h2>
          {data.recommendations.proposals.length === 0 && (
            <div className="card">
              <p>
                <strong>No match can start right now.</strong>
              </p>
              <ul>
                {data.recommendations.idle.map((x) => (
                  <li key={x.court}>{x.reason}</li>
                ))}
                {data.recommendations.idle.length === 0 && <li>No court is open and free.</li>}
              </ul>
            </div>
          )}
          {data.recommendations.proposals.map((p) => (
            <SuggestionCard key={`${p.court}-${p.players.join()}-${data.recommendations.basisVersion}`} p={p} data={data} onDone={reload} onOverride={() => setSheet({ kind: 'override', proposal: p, court: p.court })} />
          ))}
          {data.recommendations.proposals.length > 0 && data.recommendations.idle.length > 0 && (
            <details className="card">
              <summary>Other courts ({data.recommendations.idle.length})</summary>
              <ul>
                {data.recommendations.idle.map((x) => (
                  <li key={x.court}>{x.reason}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      <h2>Courts</h2>
      <div className="grid">
        {data.courts.map((c) => {
          const m = data.active.find((x) => x.id === c.matchId);
          return <CourtCard key={c.no} c={c} m={m} data={data} org={org} onAction={(kind) => setSheet({ kind, match: m, court: c.no })} onDone={reload} />;
        })}
      </div>

      {other.length > 0 && (
        <details className="card" open={other.some((e) => e.severity === 'warning')}>
          <summary>Notices ({other.length})</summary>
          <ul>
            {other.map((e, i) => (
              <li key={i}>
                {e.severity === 'warning' ? '⚠ ' : 'ℹ '}
                {e.text}
                {e.matchId && data.finished.some((f) => f.id === e.matchId && f.resultStatus === 'pending') && org && (
                  <button className="btn small" style={{ marginLeft: 6 }} onClick={() => setSheet({ kind: 'record', match: data.finished.find((f) => f.id === e.matchId) })}>
                    Enter result
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <PlayersPanel data={data} org={org} onPlayer={(p) => setSheet({ kind: 'player', player: p })} onDone={reload} />

      {data.finished.length > 0 && (
        <>
          <h2>Finished today</h2>
          <div className="card">
            <ul className="list">
              {data.finished.map((m) => (
                <li key={m.id}>
                  <span className="who">
                    <strong>
                      Court {m.court} · {m.kind === 'coach' ? 'Coach set' : m.status === 'interrupted' ? 'Interrupted' : m.completion === 'overrun' ? 'Overrun incident' : m.result ? `${m.result.gamesA}–${m.result.gamesB}` : 'Result pending'}
                    </strong>
                    <small>
                      {m.teams ? `${m.teams[0].map((x) => x.name).join(' & ')} vs ${m.teams[1].map((x) => x.name).join(' & ')}` : m.players.map((x) => x.name).join(', ')} · {fmtClock(m.startedAt, tz)}–{fmtClock(m.endedAt, tz)}
                      {m.resultStatus === 'voided' ? ' · voided' : m.resultStatus === 'corrected' ? ' · corrected' : ''}
                    </small>
                  </span>
                  {org && m.kind === 'ranked' && m.status === 'completed' && m.resultStatus === 'pending' && (
                    <button className="btn small primary" onClick={() => setSheet({ kind: 'record', match: m })}>
                      Enter result
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {org && <CloseSession data={data} onDone={reload} />}
      <details className="card explain">
        <summary>How opportunity credit is accruing right now</summary>
        <p>
          {data.creditRate.eligible} rank-eligible players, {data.creditRate.usableCourts} usable ranked court(s), capped at {data.creditRate.cappedCourts} by players (four per court). Each eligible player is earning{' '}
          {data.creditRate.perHour.toFixed(2)} opportunity credits per hour (mean set length {data.rules.meanSetMinutes} min). Resting, absent and coach-playing players earn none.
        </p>
      </details>

      {sheet?.kind === 'result' && sheet.match && <ResultSheet m={sheet.match} data={data} onClose={close} onDone={done} mode="complete" />}
      {sheet?.kind === 'record' && sheet.match && <ResultSheet m={sheet.match} data={data} onClose={close} onDone={done} mode="record" />}
      {sheet?.kind === 'interrupt' && sheet.match && <InterruptSheet m={sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'relocate' && sheet.match && <RelocateSheet m={sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'extend' && sheet.match && <ExtendSheet m={sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'withdraw' && sheet.court && <WithdrawSheet court={sheet.court} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'player' && sheet.player && <PlayerSheet p={data.players.find((x) => x.id === sheet.player!.id) ?? sheet.player} data={data} org={org} onClose={close} onDone={done} />}
      {sheet?.kind === 'override' && sheet.court && <OverrideSheet court={sheet.court} proposal={sheet.proposal} data={data} onClose={close} onDone={done} />}
    </div>
  );
}

function SuggestionCard({ p, data, onDone, onOverride }: { p: Proposal; data: LiveData; onDone: () => void; onOverride: () => void }) {
  const key = useMemo(uuid, []); // one key per suggestion shown: double taps/retries cannot double-reserve
  const { busy, run } = useAction();
  const [coachOk, setCoachOk] = useState(false);
  const [tradeoff, setTradeoff] = useState<null | { without: { mean: number | null }; with: { mean: number | null }; difference: number | null }>(null);
  const names = Object.fromEntries(data.players.map((x) => [x.id, x.name]));
  const teams = p.teams ? p.teams.map((t) => t.map((id) => ({ id, name: names[id] }))) : null;
  const court = data.courts.find((c) => c.no === p.court)!;
  const remaining = court.windowEnd ? Math.floor((court.windowEnd - data.now) / 60000) : null;
  return (
    <div className="card" style={{ borderLeft: `6px solid ${p.kind === 'coach' ? 'var(--warn)' : 'var(--brand)'}` }}>
      <div className="row between">
        <h3 style={{ margin: 0 }}>
          Court {p.court} · {p.kind === 'coach' ? 'Coach set (unranked)' : 'Ranked set'}
        </h3>
        {remaining !== null && <span className="pill neutral">{remaining} min to boundary</span>}
      </div>
      <Teams teams={teams} players={p.players.map((id) => ({ id, name: names[id] }))} />
      <p className="explain">{p.summary}</p>
      <details>
        <summary>Why these players</summary>
        <ul className="list">
          {p.snapshot.balances.map((b) => (
            <li key={b.playerId}>
              <span>{names[b.playerId]}</span>
              <span className="mono muted">
                {fmtBalance(b.balance)} · {b.assigned} assigned / {b.credit.toFixed(2)} credit{b.band ? (b.band > 0 ? ' · won last' : ' · lost last') : ''}
              </span>
            </li>
          ))}
        </ul>
        {p.snapshot.fallback && <p className="banner warn">Strict fallback: the tolerance pool was too small, so the next most-owed players were used.</p>}
      </details>
      {p.tradeoff && <div className="banner warn">{p.tradeoff}</div>}
      {p.kind === 'coach' && (
        <>
          <button
            className="btn small"
            disabled={busy}
            onClick={() => run(async () => setTradeoff(await api.post(`/api/sessions/${data.session.id}/coach-tradeoff`, { court: p.court, players: p.players })))}
          >
            Compare projected ranked output
          </button>
          {tradeoff && (
            <p className="explain">
              Projected further ranked sets today: <strong>{tradeoff.without.mean?.toFixed(1)}</strong> without this coach set vs <strong>{tradeoff.with.mean?.toFixed(1)}</strong> with it ({tradeoff.difference !== null ? (tradeoff.difference >= 0 ? '+' : '') + tradeoff.difference.toFixed(1) : '—'}). Same simulated scenarios; not a guarantee.
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={coachOk} onChange={(e) => setCoachOk(e.target.checked)} />
            <span>I choose to use the coach and this court for unranked development play.</span>
          </label>
        </>
      )}
      {p.holdAdvice && <div className="banner info">{p.holdAdvice.reason}</div>}
      <div className="row">
        <button
          className="btn primary"
          style={{ flex: 1 }}
          disabled={busy || (p.kind === 'coach' && !coachOk)}
          onClick={() =>
            run(async () => {
              const r = await sendCommand(data.session.id, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: data.recommendations.basisVersion }, key);
              onDone();
              return r;
            }, `Court ${p.court} reserved. Start when players are on court.`).catch(() => {}).finally(onDone)
          }
        >
          Reserve Court {p.court}
        </button>
        {p.holdAdvice && (
          <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'hold', court: p.court }); onDone(); return r; })}>
            Hold {p.holdAdvice.minutes} min
          </button>
        )}
        {p.kind === 'ranked' && (
          <button className="btn ghost" onClick={onOverride}>
            Choose manually
          </button>
        )}
      </div>
    </div>
  );
}

function CourtCard({ c, m, data, org, onAction, onDone }: { c: LiveData['courts'][number]; m?: MatchData; data: LiveData; org: boolean; onAction: (k: string) => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const startKey = useMemo(uuid, [m?.id]);
  const { busy, run } = useAction();
  const stateIcon: Record<string, string> = { open: '○', occupied: '▶', reserved: '◆', attention: '⚠', closed: '✕', provisional: '?', closing: '◔', withdrawn: '⊘', held: '❚❚' };
  const cls: Record<string, string> = { open: 'ok', occupied: 'info', reserved: 'info', attention: 'bad', closed: 'neutral', provisional: 'warn', closing: 'warn', withdrawn: 'bad', held: 'warn' };
  return (
    <div className={`card ${c.state === 'attention' ? 'urgent' : ''}`}>
      <div className="court-head">
        <span className="court-no">Court {c.no}</span>
        <span className={`pill ${cls[c.state] ?? 'neutral'}`}>
          <span aria-hidden>{stateIcon[c.state]}</span> {c.label}
        </span>
      </div>
      <p className="muted" style={{ fontSize: '0.88rem', margin: '4px 0' }}>
        {c.windows.length ? c.windows.map((w) => `${fmtClock(w.start, tz)}–${fmtClock(w.end, tz)}${w.status === 'provisional' ? ' (provisional)' : ''}${w.purpose === 'development' ? ' (dev)' : ''}`).join(', ') : 'No windows today'}
        {c.windowEnd && ` · boundary ${fmtClock(c.windowEnd, tz)}`}
      </p>
      {m && (
        <>
          <Teams teams={m.teams} players={m.players} />
          {m.status === 'reserved' && (
            <>
              <p className="muted">
                Reserved {fmtClock(m.reservedAt, tz)} · expires <strong>{fmtClock(m.expiresAt, tz)}</strong>
                {m.snapshot.override && ` · override: ${m.snapshot.override.reason}`}
              </p>
              {org && (
                <div className="row">
                  <button
                    className="btn primary"
                    style={{ flex: 1 }}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        try {
                          return await sendCommand(data.session.id, { type: 'start', matchId: m.id }, startKey);
                        } finally {
                          onDone();
                        }
                      }, 'Started. Results count only when the full set is completed and entered.')
                    }
                  >
                    ▶ Start
                  </button>
                  <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'cancel', matchId: m.id, reason: 'Cancelled by organizer before start' }); onDone(); return r; }, 'Reservation cancelled.')}>
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}
          {m.status === 'in_progress' && (
            <>
              <p>
                <span className="mono">{Math.floor(m.elapsedMinutes ?? 0)} min</span> elapsed · started {fmtClock(m.startedAt, tz)} · authorized until <strong>{fmtClock(m.authorizedEnd, tz)}</strong>
                {m.extension && ` (extension: ${m.extension.venueConfirmation})`}
              </p>
              {m.boundary === 'approaching' && <div className="banner warn">Boundary in {Math.ceil(((m.authorizedEnd ?? 0) - data.now) / 60000)} min.</div>}
              {m.boundary === 'attention' && <div className="banner bad">Boundary attention: confirm physical state. Players stay locked until you record what happened.</div>}
              {m.segments.length > 1 && <p className="muted">Relocated from Court {m.segments[0].court}.</p>}
              {org && (
                <div className="row">
                  <button className="btn primary" style={{ flex: 1 }} onClick={() => onAction('result')}>
                    Set finished
                  </button>
                  <button className="btn" onClick={() => onAction('interrupt')}>Stop</button>
                  <button className="btn" onClick={() => onAction('relocate')}>Relocate</button>
                  <button className="btn ghost" onClick={() => onAction('extend')}>Extension</button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {org && (c.state === 'open' || c.state === 'closing' || c.state === 'occupied' || c.state === 'attention' || c.state === 'reserved' || c.state === 'held') && !c.withdrawnAt && (
        <button className="btn small ghost" onClick={() => onAction('withdraw')} style={{ marginTop: 6 }}>
          Court withdrawn by venue…
        </button>
      )}
    </div>
  );
}

function PlayersPanel({ data, org, onPlayer, onDone }: { data: LiveData; org: boolean; onPlayer: (p: Player) => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const [tab, setTab] = useState<'ready' | 'busy' | 'resting' | 'absent' | 'left'>('ready');
  const { busy, run } = useAction();
  const groups = {
    ready: data.players.filter((p) => p.status === 'ready').sort((a, b) => a.balance - b.balance || (a.readySince ?? 0) - (b.readySince ?? 0)),
    busy: data.players.filter((p) => p.status === 'reserved' || p.status === 'playing'),
    resting: data.players.filter((p) => p.status === 'resting'),
    absent: data.players.filter((p) => p.status === 'absent' && !p.archived).sort((a, b) => (a.rsvp?.status === 'yes' ? 0 : 1) - (b.rsvp?.status === 'yes' ? 0 : 1) || a.name.localeCompare(b.name)),
    left: data.players.filter((p) => p.status === 'left'),
  };
  const labels = { ready: 'Ready', busy: 'On court', resting: 'Resting', absent: 'Not here', left: 'Left' };
  const cmd = (c: Record<string, unknown>, msg?: string) => run(async () => { try { return await sendCommand(data.session.id, c); } finally { onDone(); } }, msg);
  const expected = groups.absent.filter((p) => p.rsvp?.status === 'yes' && (p.rsvp.expectedArrival ?? 0) <= data.now);
  return (
    <>
      <h2>Players</h2>
      <div className="seg" role="tablist" aria-label="Player groups" style={{ marginBottom: 8 }}>
        {(Object.keys(groups) as (keyof typeof groups)[]).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {labels[k]} {groups[k].length}
          </button>
        ))}
      </div>
      {tab === 'absent' && org && expected.length > 1 && (
        <button
          className="btn block"
          disabled={busy}
          onClick={() =>
            run(async () => {
              let n = 0;
              for (const p of expected) {
                try {
                  await sendCommand(data.session.id, { type: 'checkIn', playerId: p.id });
                  n++;
                } catch (e) {
                  if (!(e instanceof ApiError)) throw e;
                }
              }
              onDone();
              return { warnings: [] as string[], n };
            }, (r) => `${r.n} players checked in.`)
          }
        >
          Check in all {expected.length} expected by now
        </button>
      )}
      <div className="card">
        {groups[tab].length === 0 && <p className="muted">Nobody here.</p>}
        <ul className="list">
          {groups[tab].map((p) => (
            <li key={p.id}>
              <button className="who btn ghost" style={{ justifyContent: 'flex-start', textAlign: 'left', padding: 4, minHeight: 44, border: 0 }} onClick={() => onPlayer(p)}>
                <span style={{ minWidth: 0 }}>
                  <strong>{p.name}</strong>
                  <small className="muted">
                    {p.status === 'ready' && `waiting ${Math.floor(p.waitMinutes ?? 0)} min · ${fmtBalance(p.balance)} · ${p.setsToday} today`}
                    {(p.status === 'reserved' || p.status === 'playing') && `${p.status} · ${p.setsToday} today`}
                    {p.status === 'resting' && `resting since ${fmtClock(p.restingSince, tz)} · no penalty`}
                    {p.status === 'absent' && (p.rsvp?.status === 'yes' ? `expected ${fmtClock(p.rsvp.expectedArrival, tz)}` : p.rsvp?.status === 'maybe' ? 'maybe' : 'no RSVP')}
                    {p.status === 'left' && `${p.setsToday} sets today`}
                    {p.plannedDeparture && p.status !== 'left' ? ` · leaves ${fmtClock(p.plannedDeparture, tz)}` : ''}
                  </small>
                </span>
              </button>
              <span className="hide-narrow"><StatusPill status={p.status} /></span>
              {org && (
                <span className="actions">
                  {p.status === 'absent' && <button className="btn small primary" disabled={busy} onClick={() => cmd({ type: 'checkIn', playerId: p.id }, `${p.name} checked in.`)}>Check in</button>}
                  {p.status === 'left' && <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'checkIn', playerId: p.id }, `${p.name} is back.`)}>Re-check in</button>}
                  {p.status === 'ready' && <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'startRest', playerId: p.id }, `${p.name} is resting (no penalty).`)}>Rest</button>}
                  {p.status === 'resting' && <button className="btn small primary" disabled={busy} onClick={() => cmd({ type: 'endRest', playerId: p.id }, `${p.name} is ready.`)}>Return</button>}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function ResultSheet({ m, data, onClose, onDone, mode }: { m: MatchData; data: LiveData; onClose: () => void; onDone: () => void; mode: 'complete' | 'record' }) {
  const tz = data.league.timezone;
  const key = useMemo(uuid, []);
  const [score, setScore] = useState<{ gamesA: number; gamesB: number } | null>(null);
  const [late, setLate] = useState(false);
  const [time, setTime] = useState(fmtClock(data.now, tz));
  const { busy, run } = useAction();
  const opts: [number, number][] = [[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 5], [7, 6]];
  const tA = m.teams?.[0].map((x) => x.name).join(' & ');
  const tB = m.teams?.[1].map((x) => x.name).join(' & ');
  // Minute-precision inputs are clamped into [start, now] so a typed time never precedes the actual start.
  const at = late ? Math.min(data.now, Math.max(zonedToInstant(data.session.localDate, time, tz), m.startedAt ?? 0)) : undefined;
  const after = at !== undefined ? at > (m.authorizedEnd ?? Infinity) : data.now > (m.authorizedEnd ?? Infinity);
  const submit = (withScore: boolean) =>
    run(async () => {
      const r =
        mode === 'complete'
          ? await sendCommand(data.session.id, { type: 'complete', matchId: m.id, score: withScore ? score : null, ...(at !== undefined ? { occurredAt: at } : {}) }, key)
          : await sendCommand(data.session.id, { type: 'recordResult', matchId: m.id, score }, key);
      onDone();
      return r;
    }, mode === 'complete' ? 'Set recorded.' : 'Result recorded.');
  return (
    <Sheet title={m.kind === 'coach' ? `Court ${m.court}: coach set finished` : `Court ${m.court}: full set result`} onClose={onClose}>
      {m.kind === 'coach' ? (
        <>
          <p>Coach sets are unranked; no score is needed.</p>
          <button className="btn primary block" disabled={busy} onClick={() => submit(false)}>Coach set finished</button>
        </>
      ) : (
        <>
          <p className="muted">Only a completed full set creates a ranked result. Pick the final score.</p>
          <h3>{tA} won</h3>
          <div className="score-grid">
            {opts.map(([a, b]) => (
              <button key={`a${a}${b}`} className={`btn ${score?.gamesA === a && score?.gamesB === b ? 'sel' : ''}`} onClick={() => setScore({ gamesA: a, gamesB: b })}>
                {a}–{b}
              </button>
            ))}
          </div>
          <h3 style={{ marginTop: 12 }}>{tB} won</h3>
          <div className="score-grid">
            {opts.map(([a, b]) => (
              <button key={`b${a}${b}`} className={`btn ${score?.gamesA === b && score?.gamesB === a ? 'sel' : ''}`} onClick={() => setScore({ gamesA: b, gamesB: a })}>
                {a}–{b}
              </button>
            ))}
          </div>
          {score && (
            <div className="banner ok" style={{ marginTop: 10 }}>
              <strong>{score.gamesA > score.gamesB ? tA : tB}</strong> win {Math.max(score.gamesA, score.gamesB)}–{Math.min(score.gamesA, score.gamesB)}
            </div>
          )}
        </>
      )}
      {mode === 'complete' && (
        <>
          <label className="check">
            <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} />
            <span>The set finished earlier than now (late entry)</span>
          </label>
          {late && (
            <label className="field">
              Actual finish time
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          )}
          {after && m.kind === 'ranked' && (
            <div className="banner warn">
              This finish is after the booking authorization ({fmtClock(m.authorizedEnd, tz)}). It will be recorded truthfully as an overrun incident with no ranked result. Finishing exactly at the boundary still counts.
            </div>
          )}
        </>
      )}
      {m.kind === 'ranked' && (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn primary" style={{ flex: 1 }} disabled={busy || !score} onClick={() => submit(true)}>
            Confirm result
          </button>
          {mode === 'complete' && (
            <button className="btn" disabled={busy} onClick={() => submit(false)}>
              Finished, score later
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}

function InterruptSheet({ m, data, onClose, onDone }: { m: MatchData; data: LiveData; onClose: () => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const key = useMemo(uuid, []);
  const [reason, setReason] = useState(m.boundary === 'attention' ? 'Stopped at the booking boundary' : '');
  const [late, setLate] = useState(m.boundary === 'attention');
  const [time, setTime] = useState(fmtClock(m.boundary === 'attention' ? m.authorizedEnd : data.now, tz));
  const { busy, run } = useAction();
  return (
    <Sheet title={`Stop the set on Court ${m.court}`} onClose={onClose}>
      <p>An interrupted set keeps its played minutes but creates no ranked result. Players return to the ready queue (mark rests separately if needed).</p>
      <label className="field">
        Reason
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Private booking arrived, injury, rain" />
      </label>
      <label className="check">
        <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} />
        <span>It physically stopped earlier than now</span>
      </label>
      {late && (
        <label className="field">
          Actual stop time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      )}
      <button
        className="btn danger block"
        disabled={busy || !reason.trim()}
        onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'interrupt', matchId: m.id, reason, ...(late ? { occurredAt: Math.min(data.now, Math.max(zonedToInstant(data.session.localDate, time, tz), m.startedAt ?? 0)) } : {}) }, key); onDone(); return r; }, 'Recorded as interrupted (no ranked result).')}
      >
        Record interruption
      </button>
    </Sheet>
  );
}

function RelocateSheet({ m, data, onClose, onDone }: { m: MatchData; data: LiveData; onClose: () => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const key = useMemo(uuid, []);
  const { busy, run } = useAction();
  const options = data.courts.filter((c) => c.no !== m.court && !c.matchId && (c.state === 'open' || c.state === 'closing') && c.purpose === (m.kind === 'ranked' ? 'league' : c.purpose));
  return (
    <Sheet title={`Relocate Court ${m.court}`} onClose={onClose}>
      <p>The same match continues on another confirmed, free court: same teams, same score, one result.</p>
      {options.length === 0 && <div className="banner warn">No confirmed court is free right now.</div>}
      {options.map((c) => (
        <button key={c.no} className="btn block" style={{ margin: '6px 0' }} disabled={busy} onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'relocate', matchId: m.id, toCourt: c.no, reason: `Moved from Court ${m.court}` }, key); onDone(); return r; }, `Moved to Court ${c.no}.`)}>
          Court {c.no} — confirmed until {fmtClock(c.windowEnd, tz)}
        </button>
      ))}
    </Sheet>
  );
}

function ExtendSheet({ m, data, onClose, onDone }: { m: MatchData; data: LiveData; onClose: () => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const key = useMemo(uuid, []);
  const [until, setUntil] = useState(fmtClock((m.authorizedEnd ?? data.now) + 15 * 60000, tz));
  const [who, setWho] = useState('');
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  return (
    <Sheet title={`Venue-approved extension, Court ${m.court}`} onClose={onClose}>
      <div className="banner warn">Only record this if ProSmash has actually approved extra time for this court. The app never assumes grace time exists.</div>
      <label className="field">Approved until<input type="time" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
      <label className="field">Approved by (venue staff)<input value={who} onChange={(e) => setWho(e.target.value)} placeholder="e.g. Front desk — Maria" /></label>
      <label className="field">Reason<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <button
        className="btn primary block"
        disabled={busy || !who.trim() || !reason.trim()}
        onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'extend', matchId: m.id, until: zonedToInstant(data.session.localDate, until, tz), reason, venueConfirmation: who }, key); onDone(); return r; }, 'Extension recorded.')}
      >
        Record extension
      </button>
    </Sheet>
  );
}

function WithdrawSheet({ court, data, onClose, onDone }: { court: number; data: LiveData; onClose: () => void; onDone: () => void }) {
  const key = useMemo(uuid, []);
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  const m = data.active.find((x) => x.court === court);
  return (
    <Sheet title={`Court ${court} withdrawn`} onClose={onClose}>
      <p>No new matches will start on Court {court}. Pending reservations there are cancelled.</p>
      {m?.status === 'in_progress' && <div className="banner bad">A set is in progress. After this, record what physically happens: stop, relocate, or a venue-approved finish.</div>}
      <label className="field">Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Private booking moved earlier" /></label>
      <button className="btn danger block" disabled={busy || !reason.trim()} onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'withdrawCourt', court, reason }, key); onDone(); return r; }, `Court ${court} withdrawn.`)}>
        Withdraw Court {court}
      </button>
    </Sheet>
  );
}

function PlayerSheet({ p, data, org, onClose, onDone }: { p: Player; data: LiveData; org: boolean; onClose: () => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const [dep, setDep] = useState(p.plannedDeparture ? fmtClock(p.plannedDeparture, tz) : '');
  const [arrived, setArrived] = useState(fmtClock(data.now, tz));
  const [refuse, setRefuse] = useState('');
  const { busy, run } = useAction();
  const cmd = (c: Record<string, unknown>, msg?: string) => run(async () => { const r = await sendCommand(data.session.id, c); onDone(); return r; }, msg);
  return (
    <Sheet title={p.name} onClose={onClose}>
      <p>
        <StatusPill status={p.status} /> {fmtBalance(p.balance)} ({p.assigned} assigned vs {p.credit.toFixed(2)} credit) · {p.setsToday} completed today{p.band ? (p.band > 0 ? ' · won last set' : ' · lost last set') : ''}
      </p>
      <Link to={`/s/${data.season.id}/players/${p.id}`}>Full history →</Link>
      {org && (
        <div className="stack" style={{ marginTop: 10 }}>
          {p.status === 'absent' && (
            <div className="card">
              <h3>Check in</h3>
              <label className="field">Arrived at<input type="time" value={arrived} onChange={(e) => setArrived(e.target.value)} /></label>
              <label className="field">Plans to leave (optional)<input type="time" value={dep} onChange={(e) => setDep(e.target.value)} /></label>
              <button
                className="btn primary block"
                disabled={busy}
                onClick={() => {
                  const at = zonedToInstant(data.session.localDate, arrived, tz);
                  void cmd({ type: 'checkIn', playerId: p.id, plannedDeparture: dep ? zonedToInstant(data.session.localDate, dep, tz) : null, ...(at < data.now - 60000 ? { occurredAt: at } : {}) }, `${p.name} checked in.`);
                }}
              >
                Check in
              </button>
            </div>
          )}
          {p.present && (
            <div className="card">
              <h3>Planned departure</h3>
              <div className="row">
                <input type="time" aria-label="Planned departure" value={dep} onChange={(e) => setDep(e.target.value)} />
                <button className="btn" disabled={busy} onClick={() => cmd({ type: 'setDeparture', playerId: p.id, plannedDeparture: dep ? zonedToInstant(data.session.localDate, dep, tz) : null }, 'Departure saved.')}>
                  Save
                </button>
              </div>
              <p className="muted">New sets need {data.rules.startBufferMinutes} min before a planned departure.</p>
            </div>
          )}
          {p.present && p.status !== 'playing' && (
            <div className="row">
              {p.status === 'resting' ? (
                <button className="btn primary" onClick={() => cmd({ type: 'endRest', playerId: p.id }, 'Back to ready.')}>Return from rest</button>
              ) : (
                <button className="btn" onClick={() => cmd({ type: 'startRest', playerId: p.id }, 'Resting — no championship penalty.')}>Start rest</button>
              )}
              <button className="btn danger" onClick={() => window.confirm(`${p.name} is leaving now?`) && cmd({ type: 'leave', playerId: p.id }, `${p.name} has left.`)}>
                Leaving
              </button>
            </div>
          )}
          {p.status === 'playing' && <div className="banner info">Playing now. To let them leave, finish or stop the set first.</div>}
          {p.present && (
            <details className="card">
              <summary>Declined a ranked set</summary>
              <p className="muted">Logged separately. It never creates negative points. If they are unavailable for a while, mark a rest.</p>
              <input value={refuse} onChange={(e) => setRefuse(e.target.value)} placeholder="Reason" style={{ width: '100%' }} />
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn small" disabled={!refuse.trim()} onClick={() => cmd({ type: 'refuse', playerId: p.id, reason: refuse, rest: false }, 'Refusal logged.')}>Log only</button>
                <button className="btn small" disabled={!refuse.trim()} onClick={() => cmd({ type: 'refuse', playerId: p.id, reason: refuse, rest: true }, 'Refusal logged; resting.')}>Log and rest</button>
              </div>
            </details>
          )}
          {data.session.coachingEnabled && (
            <div className="card">
              <h3>Coach play consent (this session)</h3>
              <p>{p.consent ? 'Consented.' : 'No consent recorded.'} Declining is not a ranked refusal.</p>
              <button className="btn" onClick={() => cmd({ type: 'setConsent', playerId: p.id, consent: !p.consent, source: 'Confirmed in person by organizer' })}>
                {p.consent ? 'Withdraw consent' : 'Record consent (asked in person)'}
              </button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

function OverrideSheet({ court, proposal, data, onClose, onDone }: { court: number; proposal?: Proposal; data: LiveData; onClose: () => void; onDone: () => void }) {
  const key = useMemo(uuid, []);
  const [sel, setSel] = useState<string[]>(proposal?.players ?? []);
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  const ready = data.players.filter((p) => p.status === 'ready').sort((a, b) => a.balance - b.balance);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < 4 ? [...s, id] : s));
  return (
    <Sheet title={`Choose players for Court ${court}`} onClose={onClose}>
      <p className="muted">Overrides need a reason and the fairness effect is shown and logged. Only ready players can be chosen; change a player’s real state first if needed.</p>
      <ul className="list">
        {ready.map((p) => (
          <li key={p.id}>
            <label className="check" style={{ margin: 0, flex: 1 }}>
              <input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />
              <span>
                {p.name} <small className="muted">· {fmtBalance(p.balance)} · waiting {Math.floor(p.waitMinutes ?? 0)} min</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <label className="field">Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Players asked to play together after an injury break" /></label>
      <button
        className="btn primary block"
        disabled={busy || sel.length !== 4 || !reason.trim()}
        onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'reserve', kind: 'ranked', court, players: sel, basisVersion: data.recommendations.basisVersion, override: { reason } }, key); onDone(); return r; }, 'Reserved with override.')}
      >
        Reserve with override ({sel.length}/4)
      </button>
    </Sheet>
  );
}

function CloseSession({ data, onDone }: { data: LiveData; onDone: () => void }) {
  const { busy, run } = useAction();
  return (
    <div className="card">
      <h3>End of session</h3>
      <p className="muted">Closing records final (terminal) waiting for everyone still checked in and makes the session read-only. Matches in progress must be resolved first.</p>
      <button className="btn danger" disabled={busy} onClick={() => window.confirm('Close this session now?') && run(async () => { const r = await sendCommand(data.session.id, { type: 'close' }); onDone(); return r; }, 'Session closed.')}>
        Close session
      </button>
    </div>
  );
}
