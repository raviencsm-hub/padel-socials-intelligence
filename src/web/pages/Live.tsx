import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, sendCommand, ApiError } from '../api';
import type { LiveData, MatchData } from '../types';
import { ActionBar, ConfirmButton, ErrorBox, Loading, SessionStatus, Sheet, StatusPill, Teams, fmtBalance, useAction, useApi, useSettled } from '../ui';
import { fmtClock, zonedToInstant } from '../../shared/time';

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random()}`);
type Proposal = LiveData['recommendations']['proposals'][number];
type Player = LiveData['players'][number];

/** A reservation with a real time limit (not the 'held until started' kind). */
const timed = (expiresAt: number, now: number) => expiresAt - now < 24 * 60 * 60_000;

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

type Tab = 'now' | 'courts' | 'players' | 'more';
type PairChoice = { teams: string[][] | null; reason: string };
type SheetState = null | { kind: string; match?: MatchData; player?: Player; proposal?: Proposal; court?: number };

function Live({ data, reload, stale }: { data: LiveData; reload: () => void; stale: boolean }) {
  const tz = data.league.timezone;
  const s = data.session;
  const org = data.role === 'organizer' && s.status === 'live';
  const [tab, setTab] = useState<Tab>('now');
  const [sheet, setSheet] = useState<SheetState>(null);
  const { busy, run } = useAction();
  const close = () => setSheet(null);
  const done = () => {
    setSheet(null);
    reload();
  };
  const names = Object.fromEntries(data.players.map((x) => [x.id, x.name]));
  const urgent = data.exceptions.filter((e) => e.severity === 'urgent');
  const other = data.exceptions.filter((e) => e.severity !== 'urgent');
  const playing = data.active.filter((m) => m.status === 'in_progress').sort((x, y) => (x.startedAt ?? 0) - (y.startedAt ?? 0));
  const attention = playing.find((m) => m.boundary === 'attention');
  const reserved = data.active.filter((m) => m.status === 'reserved').sort((x, y) => x.expiresAt - y.expiresAt)[0];
  const proposals = data.recommendations.proposals;
  const lead = proposals.find((p) => p.kind === 'ranked' && !p.holdAdvice) ?? proposals[0];
  const others = proposals.filter((p) => p !== lead);
  const expected = data.players.filter((p) => p.status === 'absent' && !p.archived && p.rsvp?.status === 'yes' && (p.rsvp.expectedArrival ?? 0) <= data.now);
  const ready = data.players.filter((p) => p.status === 'ready').length;
  // One key per intended action, so a double tap or a retry can never do it twice.
  const reserveKey = useMemo(uuid, [lead?.court, lead?.players.join(), data.recommendations.basisVersion]);
  const startKey = useMemo(uuid, [reserved?.id]);
  const startSettled = useSettled(reserved?.id);
  const teamLine = (t: { name: string }[][] | null, ps: { name: string }[]) => (t ? `${t[0].map((x) => x.name).join(' & ')} vs ${t[1].map((x) => x.name).join(' & ')}` : ps.map((x) => x.name).join(', '));
  // Pairs the players chose for the lead suggestion; forgotten as soon as the suggestion changes.
  const leadKey = lead ? `${lead.court}-${lead.players.join()}-${data.recommendations.basisVersion}` : '';
  const [leadPairs, setLeadPairs] = useState<PairChoice & { key: string }>({ key: '', teams: null, reason: '' });
  const leadChoice: PairChoice = leadPairs.key === leadKey ? leadPairs : { teams: null, reason: '' };
  const leadChosen = leadChoice.teams ?? lead?.teams ?? null;
  const leadTeams = leadChosen ? leadChosen.map((t) => t.map((id) => ({ id, name: names[id] }))) : null;

  const nowTab = (
    <>
      {urgent.map((e, i) => (
        <div key={i} className="banner attn" role="alert">
          {e.text}
        </div>
      ))}
      {!org && s.status === 'live' && <div className="banner">You are viewing this session. Only the organizer can make changes.</div>}
      {org && reserved && (
        <div className="card lead">
          <div className="eyebrow">Ready to start · Court {reserved.court}</div>
          <Teams teams={reserved.teams} players={reserved.players} />
          <p className="muted">
            {reserved.kind === 'coach' ? 'Coach set, not ranked. ' : ''}{timed(reserved.expiresAt, data.now) ? `Held for these players until ${fmtClock(reserved.expiresAt, tz)}. ` : 'Held for these players. '}Start when they are on court.
          </p>
          <button className="btn quiet" disabled={busy} onClick={() => run(async () => { const r = await sendCommand(s.id, { type: 'cancel', matchId: reserved.id, reason: 'Cancelled by organizer before start' }); reload(); return r; }, 'Reservation cancelled. The players are back in the queue.')}>
            Cancel this reservation
          </button>
        </div>
      )}
      {org && !reserved && lead && <SuggestionCard key={`${lead.court}-${lead.players.join()}-${data.recommendations.basisVersion}`} p={lead} data={data} onDone={reload} onOverride={() => setSheet({ kind: 'override', proposal: lead, court: lead.court })} lead pairs={leadChoice} onPairs={(c) => setLeadPairs({ ...c, key: leadKey })} />}
      {org && !reserved && !lead && (
        <div className="card lead">
          <div className="eyebrow">Next up</div>
          <h2 style={{ marginTop: 4 }}>No match can start right now</h2>
          <ul>
            {data.recommendations.idle.map((x) => (
              <li key={x.court}>{x.reason}</li>
            ))}
            {data.recommendations.idle.length === 0 && <li>Every open court is in use.</li>}
          </ul>
          <p className="muted">The next suggestion appears here as soon as a court and four ready players are free.</p>
        </div>
      )}
      <h2>On court now</h2>
      {playing.length === 0 ? (
        <p className="muted">No sets are being played. Sets you start appear here with a button to record the result.</p>
      ) : (
        <ul className="list">
          {playing.map((m) => (
            <li key={m.id} className="card" style={{ margin: 0, padding: 14, flexWrap: 'wrap' }}>
              <span className="who">
                <strong style={{ whiteSpace: 'normal' }}>
                  Court {m.court} · <span className="mono">{Math.floor(m.elapsedMinutes ?? 0)} min</span>
                  {m.kind === 'coach' ? ' · coach set' : ''}
                </strong>
                <small style={{ display: 'block' }}>{teamLine(m.teams, m.players)}</small>
                {m.boundary === 'approaching' && <small style={{ display: 'block' }}>Booking ends {fmtClock(m.authorizedEnd, tz)}.</small>}
              </span>
              {m.boundary === 'attention' && <span className="pill bad">Needs you</span>}
              {org && (
                <button className="btn" onClick={() => setSheet({ kind: m.boundary === 'attention' ? 'resolve' : 'result', match: m })}>
                  {m.boundary === 'attention' ? 'Record what happened' : 'Set finished'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {org && (reserved ? proposals.length > 0 : others.length > 0) && (
        <details className="card">
          <summary>
            {(reserved ? proposals : others).length} more {(reserved ? proposals : others).length === 1 ? 'court' : 'courts'} can start
          </summary>
          {(reserved ? proposals : others).map((p) => (
            <SuggestionCard key={`${p.court}-${p.players.join()}-${data.recommendations.basisVersion}`} p={p} data={data} onDone={reload} onOverride={() => setSheet({ kind: 'override', proposal: p, court: p.court })} />
          ))}
        </details>
      )}
    </>
  );

  const courtsList = (
    <div className="grid">
      {data.courts.map((c) => {
        const m = data.active.find((x) => x.id === c.matchId);
        return <CourtCard key={c.no} c={c} m={m} data={data} org={org} onAction={(kind) => setSheet({ kind, match: m, court: c.no })} onDone={reload} />;
      })}
    </div>
  );

  const moreTab = (
    <>
      <h2 style={{ marginTop: 8 }}>Finished today</h2>
      {data.finished.length === 0 ? (
        <p className="muted">Completed sets will be listed here with their scores.</p>
      ) : (
        <div className="card">
          <ul className="list">
            {data.finished.map((m) => (
              <li key={m.id}>
                <span className="who">
                  <strong>
                    Court {m.court} · {m.kind === 'coach' ? 'Coach set' : m.status === 'interrupted' ? 'Stopped early' : m.completion === 'overrun' ? 'Ran past the booking' : m.result ? `${m.result.gamesA}–${m.result.gamesB}` : 'Score missing'}
                  </strong>
                  <small style={{ whiteSpace: 'normal' }}>
                    {teamLine(m.teams, m.players)} · {fmtClock(m.startedAt, tz)}–{fmtClock(m.endedAt, tz)}
                    {m.resultStatus === 'voided' ? ' · result removed' : m.resultStatus === 'corrected' ? ' · corrected' : ''}
                  </small>
                </span>
                {org && m.kind === 'ranked' && m.status === 'completed' && m.resultStatus === 'pending' && (
                  <button className="btn small" onClick={() => setSheet({ kind: 'record', match: m })}>
                    Enter score
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {other.length > 0 && (
        <>
          <h2>Good to know</h2>
          <div className="card">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {other.map((e, i) => (
                <li key={i}>{e.text}</li>
              ))}
            </ul>
          </div>
        </>
      )}
      <h2>This session</h2>
      <div className="menu">
        <Link to={`/session/${s.id}/setup`}>
          <strong>Courts, times and forecast</strong>
          <span>Change court times, who is expected, coaching</span>
        </Link>
        <Link to={`/s/${data.season.id}/standings`}>
          <strong>Standings</strong>
          <span>Leave this screen and see the table</span>
        </Link>
        <Link to={`/s/${data.season.id}`}>
          <strong>Back to home</strong>
          <span>The session keeps running</span>
        </Link>
      </div>
      <details className="card explain" style={{ marginTop: 12 }}>
        <summary>How playing time is being shared right now</summary>
        <p>
          {data.creditRate.eligible} players are available and {data.creditRate.cappedCourts} court{data.creditRate.cappedCourts === 1 ? '' : 's'} can be filled (four players each). Everyone available is earning {data.creditRate.perHour.toFixed(2)} turns per hour. Players who are resting, away or in a coach set earn none, and are never penalised for it.
        </p>
        <p className="muted">{data.rules.bufferMode === 'warn' ? `You are warned before starting a set with under ${data.rules.startBufferMinutes} minutes left on a court. It may not finish in time.` : `New sets need ${data.rules.startBufferMinutes} minutes before a court's booking ends. That lowers the risk of a cut-off; it cannot guarantee a set finishes.`}</p>
      </details>
      {org && <CloseSession data={data} onDone={reload} />}
    </>
  );

  return (
    <div className="wrap wide">
      <div className="row between">
        <div>
          <div className="eyebrow">
            {s.label} · <span className="mono">{fmtClock(s.scheduledStart, tz)}–{fmtClock(s.scheduledEnd, tz)}</span>
          </div>
          <h1>{tab === 'now' ? 'Next up' : tab === 'courts' ? 'Courts' : tab === 'players' ? 'Players' : 'More'}</h1>
        </div>
        <SessionStatus status={s.displayStatus} />
      </div>
      {stale && <div className="banner">No connection. This is the last saved state; it updates by itself when you are back online.</div>}
      {s.status !== 'live' && (
        <div className="banner">
          {s.status === 'draft' ? (
            <>This session has not started. <Link to={`/session/${s.id}/setup`}>Finish setting it up</Link> to go live.</>
          ) : (
            <>This session is finished. To fix a score or a time, go to <Link to={`/s/${data.season.id}/audit`}>History and corrections</Link>.</>
          )}
        </div>
      )}
      {tab === 'now' && (
        <div className="split">
          <div>{nowTab}</div>
          <aside className="wide-only">
            <h2 style={{ marginTop: 0 }}>Courts</h2>
            {courtsList}
          </aside>
        </div>
      )}
      {tab === 'courts' && courtsList}
      {tab === 'players' && <PlayersPanel data={data} org={org} onPlayer={(p) => setSheet({ kind: 'player', player: p })} onDone={reload} />}
      {tab === 'more' && moreTab}

      {/* The one primary action for this screen, within thumb reach. */}
      {org && tab === 'now' && attention && (
        <ActionBar title={`Court ${attention.court} needs you`} detail="Its booking time has passed">
          <button className="btn primary" onClick={() => setSheet({ kind: 'resolve', match: attention })}>
            Record what happened
          </button>
        </ActionBar>
      )}
      {org && tab === 'now' && !attention && reserved && (
        <ActionBar title={`Court ${reserved.court} is reserved`} detail={teamLine(reserved.teams, reserved.players)}>
          <button
            className="btn primary"
            disabled={busy || !startSettled}
            onClick={() =>
              run(async () => {
                try {
                  return await sendCommand(s.id, { type: 'start', matchId: reserved.id }, startKey);
                } finally {
                  reload();
                }
              }, `Court ${reserved.court} started. Record the score when the set ends.`)
            }
          >
            Start Court {reserved.court}
          </button>
        </ActionBar>
      )}
      {org && tab === 'now' && !attention && !reserved && lead && lead.kind === 'ranked' && !lead.holdAdvice && (
        <ActionBar title={`Next: Court ${lead.court}`} detail={teamLine(leadTeams, lead.players.map((id) => ({ name: names[id] })))}>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                try {
                  return await sendCommand(s.id, { type: 'reserve', kind: lead.kind, court: lead.court, players: lead.players, teams: leadChosen, basisVersion: data.recommendations.basisVersion, ...(leadChoice.reason.trim() ? { teamsReason: leadChoice.reason.trim() } : {}) }, reserveKey);
                } finally {
                  reload();
                }
              }, `Court ${lead.court} reserved. Start when players are on court.`)
            }
          >
            Reserve Court {lead.court}{lead.lateStart ? ' anyway' : ''}
          </button>
        </ActionBar>
      )}
      {org && tab === 'players' && expected.length > 1 && (
        <ActionBar title={`${expected.length} players are due`} detail="Check them in together">
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                let n = 0;
                for (const p of expected) {
                  try {
                    await sendCommand(s.id, { type: 'checkIn', playerId: p.id });
                    n++;
                  } catch (e) {
                    if (!(e instanceof ApiError)) throw e;
                  }
                }
                reload();
                return { warnings: [] as string[], n };
              }, (r) => `${r.n} players checked in.`)
            }
          >
            Check in all {expected.length}
          </button>
        </ActionBar>
      )}

      <nav className="tabbar" role="tablist" aria-label="Session">
        {(
          [
            ['now', 'Now', ''],
            ['courts', 'Courts', playing.length ? String(playing.length) : ''],
            ['players', 'Players', ready ? String(ready) : ''],
            ['more', 'More', ''],
          ] as [Tab, string, string][]
        ).map(([k, label, count]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); window.scrollTo(0, 0); }}>
            <span className="mark" />
            <span>
              {label}
              {count && <span className="count"> {count}</span>}
            </span>
          </button>
        ))}
      </nav>

      {sheet?.kind === 'resolve' && sheet.match && <ResolveSheet m={sheet.match} onClose={close} onPick={(kind) => setSheet({ kind, match: sheet.match })} />}
      {sheet?.kind === 'result' && sheet.match && <ResultSheet m={sheet.match} data={data} onClose={close} onDone={done} mode="complete" />}
      {sheet?.kind === 'record' && sheet.match && <ResultSheet m={sheet.match} data={data} onClose={close} onDone={done} mode="record" />}
      {sheet?.kind === 'interrupt' && sheet.match && <InterruptSheet m={sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'relocate' && sheet.match && <RelocateSheet m={sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'extend' && sheet.match && <ExtendSheet m={sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'withdraw' && sheet.court && <WithdrawSheet court={sheet.court} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'player' && sheet.player && <PlayerSheet p={data.players.find((x) => x.id === sheet.player!.id) ?? sheet.player} data={data} org={org} onClose={close} onDone={done} />}
      {sheet?.kind === 'swap' && sheet.match && <SwapSheet m={data.active.find((x) => x.id === sheet.match!.id) ?? sheet.match} data={data} onClose={close} onDone={done} />}
      {sheet?.kind === 'override' && sheet.court && <OverrideSheet court={sheet.court} proposal={sheet.proposal} data={data} onClose={close} onDone={done} />}
    </div>
  );
}

/** A booking boundary passed: one question, three answers. */
function ResolveSheet({ m, onClose, onPick }: { m: MatchData; onClose: () => void; onPick: (kind: string) => void }) {
  return (
    <Sheet title={`Court ${m.court}: what happened?`} onClose={onClose}>
      <p>The booking time for this court has passed. Nothing has been recorded yet, and these players stay on this match until you say what happened.</p>
      <div className="menu">
        <button onClick={() => onPick('result')}>
          <strong>The set finished</strong>
          <span>Enter the score and the time it ended</span>
        </button>
        <button onClick={() => onPick('interrupt')}>
          <strong>They stopped</strong>
          <span>No result counts; the minutes played are kept</span>
        </button>
        <button onClick={() => onPick('relocate')}>
          <strong>They moved to another court</strong>
          <span>Same match, same score, continues there</span>
        </button>
        <button onClick={() => onPick('extend')}>
          <strong>The venue allowed extra time</strong>
          <span>Record who approved it and until when</span>
        </button>
      </div>
    </Sheet>
  );
}

function SuggestionCard({ p, data, onDone, onOverride, lead = false, pairs, onPairs }: { p: Proposal; data: LiveData; onDone: () => void; onOverride: () => void; lead?: boolean; pairs?: PairChoice; onPairs?: (c: PairChoice) => void }) {
  const [own, setOwn] = useState<PairChoice>({ teams: null, reason: '' });
  const choice = pairs ?? own;
  const setChoice = onPairs ?? setOwn;
  const chosen = choice.teams ?? p.teams;
  const key = useMemo(uuid, []); // one key per suggestion shown: double taps/retries cannot double-reserve
  const { busy, run } = useAction();
  const [coachOk, setCoachOk] = useState(false);
  const [tradeoff, setTradeoff] = useState<null | { without: { mean: number | null }; with: { mean: number | null }; difference: number | null }>(null);
  const names = Object.fromEntries(data.players.map((x) => [x.id, x.name]));
  const teams = chosen ? chosen.map((t) => t.map((id) => ({ id, name: names[id] }))) : null;
  const court = data.courts.find((c) => c.no === p.court)!;
  const remaining = court.windowEnd ? Math.floor((court.windowEnd - data.now) / 60000) : null;
  // On the "Now" screen the ranked suggestion's Reserve button is the screen's primary action in the bottom bar.
  const inlineReserve = !lead || p.kind === 'coach' || !!p.holdAdvice;
  return (
    <div className={lead ? 'card lead' : 'card'} style={lead ? undefined : { background: 'var(--page)' }}>
      <div className="eyebrow">
        {lead ? 'Next up · ' : ''}Court {p.court}
        {p.kind === 'coach' ? ' · coach set, not ranked' : ''}
      </div>
      <Teams teams={teams} players={p.players.map((id) => ({ id, name: names[id] }))} />
      <p className="explain">{p.summary}</p>
      {p.kind === 'ranked' && p.teams && chosen && <PairsPicker p={p} names={names} teams={chosen} onTeams={(t) => setChoice({ ...choice, teams: t })} reason={choice.reason} onReason={(r) => setChoice({ ...choice, reason: r })} />}
      <details>
        <summary>Why these players</summary>
        <ul className="list">
          {p.snapshot.balances.map((b) => (
            <li key={b.playerId}>
              <span>{names[b.playerId]}</span>
              <span className="mono muted" style={{ textAlign: 'right' }}>
                {fmtBalance(b.balance)}
                {b.band ? (b.band > 0 ? ' · won last set' : ' · lost last set') : ''}
              </span>
            </li>
          ))}
        </ul>
        <p className="muted">“Behind” and “ahead” compare the sets a player has had with their fair share for the time they have been available.{remaining !== null ? ` This court is booked for ${remaining} more minutes.` : ''}</p>
        {p.snapshot.engine === 'v2-fre' && <p className="muted">Chosen by V2 fair rotation (preview): fairness only, no ratings.</p>}
        {p.snapshot.engine === 'v2-ame' && <p className="muted">Chosen by V2 fair rotation and matchmaking (preview): fairness first, then mixed partners and opponents. No ratings are used.</p>}
        {p.snapshot.fallback && <p className="banner">Few ready players had a similar amount of play, so the players furthest behind were picked in order.</p>}
      </details>
      {p.tradeoff && <div className="banner">{p.tradeoff}</div>}
      {p.kind === 'coach' && (
        <>
          <button className="btn small" disabled={busy} onClick={() => run(async () => setTradeoff(await api.post(`/api/sessions/${data.session.id}/coach-tradeoff`, { court: p.court, players: p.players })))}>
            Compare with and without this coach set
          </button>
          {tradeoff && (
            <p className="explain">
              Expected ranked sets for the rest of today: <strong>{tradeoff.without.mean?.toFixed(1)}</strong> without this coach set, <strong>{tradeoff.with.mean?.toFixed(1)}</strong> with it. This is an estimate, not a promise.
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={coachOk} onChange={(e) => setCoachOk(e.target.checked)} />
            <span>Use the coach and this court for a practice set that does not count.</span>
          </label>
        </>
      )}
      {p.lateStart && (
        <div className="banner attn">
          Court {p.court} closes at {fmtClock(p.lateStart.windowEnd, data.league.timezone)}, in {p.lateStart.minutesLeft} min. A set started now may not finish, and an unfinished set does not count.
        </div>
      )}
      {p.holdAdvice && <div className="banner">{p.holdAdvice.reason}</div>}
      <div className="row">
        {inlineReserve && (
          <button
            className={lead ? 'btn primary' : 'btn'}
            style={{ flex: 1 }}
            disabled={busy || (p.kind === 'coach' && !coachOk)}
            onClick={() =>
              run(async () => {
                try {
                  return await sendCommand(data.session.id, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: chosen, basisVersion: data.recommendations.basisVersion, ...(choice.reason.trim() ? { teamsReason: choice.reason.trim() } : {}) }, key);
                } finally {
                  onDone();
                }
              }, `Court ${p.court} reserved. Start when players are on court.`)
            }
          >
            Reserve Court {p.court}{p.lateStart ? ' anyway' : ''}
          </button>
        )}
        {p.holdAdvice && (
          <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'hold', court: p.court }); onDone(); return r; })}>
            Hold {p.holdAdvice.minutes} min
          </button>
        )}
        {p.kind === 'ranked' && (
          <button className="btn quiet" onClick={onOverride}>
            Choose other players
          </button>
        )}
      </div>
    </div>
  );
}

function CourtCard({ c, m, data, org, onAction, onDone }: { c: LiveData['courts'][number]; m?: MatchData; data: LiveData; org: boolean; onAction: (k: string) => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const startKey = useMemo(uuid, [m?.id]);
  const startSettled = useSettled(m?.id);
  const { busy, run } = useAction();
  const cls: Record<string, string> = { open: '', occupied: 'info', reserved: 'info', attention: 'bad', closed: 'neutral', provisional: 'warn', closing: 'neutral', withdrawn: 'neutral', held: 'neutral' };
  return (
    <div className={`card ${c.state === 'attention' ? 'urgent' : ''}`}>
      <div className="court-head">
        <span className="court-no">Court {c.no}</span>
        <span className={`pill ${cls[c.state] ?? 'neutral'}`}>{c.label}</span>
      </div>
      <p className="muted" style={{ fontSize: '0.9rem', margin: '4px 0' }}>
        {c.windows.length ? `Booked ${c.windows.map((w) => `${fmtClock(w.start, tz)}–${fmtClock(w.end, tz)}${w.status === 'provisional' ? ' (not confirmed)' : ''}${w.purpose === 'development' ? ' (coaching)' : ''}`).join(', ')}` : 'Not booked today'}
      </p>
      {m && (
        <>
          <Teams teams={m.teams} players={m.players} />
          {m.status === 'reserved' && (
            <>
              <p className="muted">
                {timed(m.expiresAt, data.now) ? <>Held until <strong>{fmtClock(m.expiresAt, tz)}</strong></> : 'Reserved, not started yet'}
                {m.snapshot.override && `. Players chosen by you: ${m.snapshot.override.reason}`}
              </p>
              {org && (
                <div className="row">
                  <button
                    className="btn"
                    style={{ flex: 1 }}
                    disabled={busy || !startSettled}
                    onClick={() =>
                      run(async () => {
                        try {
                          return await sendCommand(data.session.id, { type: 'start', matchId: m.id }, startKey);
                        } finally {
                          onDone();
                        }
                      }, `Court ${m.court} started. Record the score when the set ends.`)
                    }
                  >
                    Start
                  </button>
                  <button className="btn ghost" disabled={busy} onClick={() => run(async () => { const r = await sendCommand(data.session.id, { type: 'cancel', matchId: m.id, reason: 'Cancelled by organizer before start' }); onDone(); return r; }, 'Reservation cancelled. The players are back in the queue.')}>
                    Cancel
                  </button>
                  <button className="btn ghost" onClick={() => onAction('swap')}>Swap a player</button>
                </div>
              )}
            </>
          )}
          {m.status === 'in_progress' && (
            <>
              <p>
                <span className="mono">{Math.floor(m.elapsedMinutes ?? 0)} min</span> played · started {fmtClock(m.startedAt, tz)} · court booked until <strong>{fmtClock(m.authorizedEnd, tz)}</strong>
                {m.extension && ` (extra time approved by ${m.extension.venueConfirmation})`}
              </p>
              {m.boundary === 'approaching' && <div className="banner">The booking ends in {Math.ceil(((m.authorizedEnd ?? 0) - data.now) / 60000)} min.</div>}
              {m.boundary === 'attention' && <div className="banner attn">The booking time has passed. These players stay on this match until you record what happened.</div>}
              {m.segments.length > 1 && <p className="muted">Moved here from Court {m.segments[0].court}.</p>}
              {org && (
                <div className="row">
                  <button className="btn" style={{ flex: 1 }} onClick={() => onAction('result')}>
                    Set finished
                  </button>
                  <button className="btn danger" onClick={() => onAction('interrupt')}>Stop</button>
                  <button className="btn ghost" onClick={() => onAction('relocate')}>Move court</button>
                  <button className="btn ghost" onClick={() => onAction('swap')}>Swap a player</button>
                  <button className="btn ghost" onClick={() => onAction('extend')}>Extra time</button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {org && (c.state === 'open' || c.state === 'closing' || c.state === 'occupied' || c.state === 'attention' || c.state === 'reserved' || c.state === 'held') && !c.withdrawnAt && (
        <button className="btn quiet" onClick={() => onAction('withdraw')} style={{ marginTop: 6 }}>
          The venue took this court back
        </button>
      )}
    </div>
  );
}

/** Add a player who is not on the list and check them in. A name already in use asks first: names are not identities. */
function AddPlayerSheet({ data, onClose, onDone }: { data: LiveData; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [different, setDifferent] = useState(false);
  const { busy, run } = useAction();
  const clean = name.replace(/\s+/g, ' ').trim();
  const same = clean ? data.players.filter((p) => !p.archived && p.name.toLowerCase() === clean.toLowerCase()) : [];
  const where: Record<string, string> = { absent: 'not here yet', ready: 'waiting to play', reserved: 'about to play', playing: 'on court', resting: 'resting', left: 'left earlier' };
  const add = () =>
    run(async () => {
      try {
        const { id } = await api.post<{ id: string }>(`/api/seasons/${data.season.id}/players`, { displayName: clean });
        await sendCommand(data.session.id, { type: 'checkIn', playerId: id });
        onClose();
      } finally {
        onDone();
      }
    }, `${clean} added and checked in.`);
  return (
    <Sheet title="Add and check in a player" onClose={onClose}>
      <p className="muted">For someone who is not on your list yet. They join the league and are checked in now. Their turns count from this moment.</p>
      <label className="field">
        Name
        <input id="new-player-name" value={name} maxLength={60} autoComplete="off" autoFocus onChange={(e) => { setName(e.target.value); setDifferent(false); }} />
      </label>
      {same.length > 0 && (
        <div className="banner attn" role="status">
          You already have {same.length === 1 ? 'a player' : `${same.length} players`} called {same[0].name} ({same.map((p) => where[p.status] ?? p.status).join(', ')}). Is this the same person?
        </div>
      )}
      {same.length > 0 && !different ? (
        <div className="stack">
          {same.filter((p) => p.status === 'absent' || p.status === 'left').map((p) => (
            <button
              key={p.id}
              className="btn"
              disabled={busy}
              onClick={() => run(async () => { try { await sendCommand(data.session.id, { type: 'checkIn', playerId: p.id }); onClose(); } finally { onDone(); } }, `${p.name} checked in.`)}
            >
              Yes, check in {p.name}
            </button>
          ))}
          <button className="btn" onClick={() => setDifferent(true)}>
            No, this is a different person
          </button>
        </div>
      ) : (
        <>
          {same.length > 0 && <p className="muted">Two players will share this name. Adding an initial or nickname makes them easier to tell apart, but it is not required.</p>}
          <button className="btn primary block" disabled={busy || !clean} onClick={add}>
            {same.length > 0 ? `Add a second ${same[0].name} and check in` : 'Add and check in'}
          </button>
        </>
      )}
    </Sheet>
  );
}

const waitedLabel = (p: Player) => (p.startsToday === 0 && (p.waitMinutes ?? 0) < 1 ? 'Just arrived' : `${Math.floor(p.waitMinutes ?? 0)} min`);

/** Attendance control: who is on court, waiting, resting, not here or gone, with the action each one needs. */
function PlayersPanel({ data, org, onPlayer, onDone }: { data: LiveData; org: boolean; onPlayer: (p: Player) => void; onDone: () => void }) {
  const tz = data.league.timezone;
  const [tab, setTab] = useState<'ready' | 'busy' | 'resting' | 'absent' | 'left'>('ready');
  const [adding, setAdding] = useState(false);
  const { busy, run } = useAction();
  // Under V2 fair rotation the queue follows the V2 priority order, and protected players are labelled.
  const v2on = data.rules.rotationEngine === 'v2' && !!data.v2 && !data.v2.error;
  const order = v2on ? data.v2!.order : [];
  const rank = (id: string) => (order.indexOf(id) < 0 ? 1e9 : order.indexOf(id));
  const isProtected = (id: string) => v2on && !!data.v2!.players.find((x) => x.id === id)?.protected;
  const groups = {
    ready: data.players.filter((p) => p.status === 'ready').sort((a, b) => (v2on ? rank(a.id) - rank(b.id) : 0) || a.balance - b.balance || (a.readySince ?? 0) - (b.readySince ?? 0)),
    busy: data.players.filter((p) => p.status === 'reserved' || p.status === 'playing'),
    resting: data.players.filter((p) => p.status === 'resting'),
    absent: data.players.filter((p) => p.status === 'absent' && !p.archived).sort((a, b) => (a.rsvp?.status === 'yes' ? 0 : 1) - (b.rsvp?.status === 'yes' ? 0 : 1) || a.name.localeCompare(b.name)),
    left: data.players.filter((p) => p.status === 'left'),
  };
  const labels = { busy: 'On court', ready: 'Waiting', resting: 'Resting', absent: 'Not here', left: 'Left' };
  const headings = { busy: 'On court', ready: 'Waiting queue', resting: 'Resting', absent: 'Not here yet', left: 'Left today' };
  const empty = {
    ready: 'Nobody is waiting to play. Players appear here when they check in or finish a set.',
    busy: 'Nobody is on court.',
    resting: 'Nobody is taking a break.',
    absent: 'Everyone on the list has checked in.',
    left: 'Nobody has left yet.',
  };
  const cmd = (c: Record<string, unknown>, msg?: string) => run(async () => { try { return await sendCommand(data.session.id, c); } finally { onDone(); } }, msg);
  const expected = groups.absent.filter((p) => p.rsvp?.status === 'yes' && (p.rsvp.expectedArrival ?? 0) <= data.now);
  const live = data.session.status === 'live';
  const restMin = (p: Player) => (p.restingSince ? Math.max(0, Math.floor((data.now - p.restingSince) / 60000)) : 0);
  return (
    <>
      <div className="tiles" role="tablist" aria-label="Player groups">
        {(['busy', 'ready', 'resting', 'absent', 'left'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tile ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
            <span className="l">{labels[k]}</span> <span className="v">{groups[k].length}</span>
          </button>
        ))}
      </div>
      {org && live && (
        <button className={`btn block ${expected.length > 1 ? '' : 'primary'}`} style={{ margin: '12px 0' }} onClick={() => setAdding(true)}>
          Add and check in player
        </button>
      )}
      {adding && <AddPlayerSheet data={data} onClose={() => setAdding(false)} onDone={onDone} />}
      <h2 style={{ marginTop: 16 }}>{headings[tab]}</h2>
      <div className="card">
        {groups[tab].length === 0 && <p className="muted">{empty[tab]}</p>}
        <ul className="list queue">
          {groups[tab].map((p, i) => (
            <li key={p.id}>
              <span className="avatar" aria-hidden>
                {p.name.trim().charAt(0).toUpperCase()}
              </span>
              <span className="who">
                <strong>{p.name}</strong>
                <small className="muted">
                  {p.status === 'ready' && isProtected(p.id) && <b className="next">Priority · </b>}
                  {p.status === 'ready' && !isProtected(p.id) && i === 0 && groups.ready.length > 1 && <b className="next">Next in line · </b>}
                  {p.status === 'ready' && `${waitedLabel(p)} · ${p.setsToday} ${p.setsToday === 1 ? 'set' : 'sets'}`}
                  {(p.status === 'reserved' || p.status === 'playing') && `${p.status === 'playing' ? 'Playing' : 'About to play'} · ${p.setsToday} ${p.setsToday === 1 ? 'set' : 'sets'}`}
                  {p.status === 'resting' && `Resting · ${restMin(p)} min`}
                  {p.status === 'absent' && (p.rsvp?.status === 'yes' ? `Expected ${fmtClock(p.rsvp.expectedArrival, tz)}` : p.rsvp?.status === 'maybe' ? 'Might come' : 'Not expected')}
                  {p.status === 'left' && `${p.setsToday} ${p.setsToday === 1 ? 'set' : 'sets'} today`}
                  {p.plannedDeparture && p.status !== 'left' ? ` · leaves ${fmtClock(p.plannedDeparture, tz)}` : ''}
                </small>
              </span>
              {org && (
                <span className="actions">
                  {p.status === 'absent' && <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'checkIn', playerId: p.id }, `${p.name} checked in.`)}>Check in</button>}
                  {p.status === 'left' && <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'checkIn', playerId: p.id }, `${p.name} is back.`)}>Re-check in</button>}
                  {p.status === 'ready' && <button className="btn small" disabled={busy} onClick={() => cmd({ type: 'startRest', playerId: p.id }, `${p.name} is resting (no penalty).`)}>Rest</button>}
                  {p.status === 'resting' && <button className="btn small ok" disabled={busy} onClick={() => cmd({ type: 'endRest', playerId: p.id }, `${p.name} is ready.`)}>Return</button>}
                  <button className="btn small quiet more" aria-label={`More for ${p.name}`} onClick={() => onPlayer(p)}>
                    ⋮
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
      {tab === 'ready' && groups.ready.length > 1 && (
        <p className="muted">
          {v2on
            ? 'V2 fair rotation (preview). “Priority” means a player was available and passed over twice; they go first. After that the order follows sets owed, court time owed and waiting time, for today only.'
            : 'The queue is in the order the app will pick from: whoever has had the least play for their time here is first.'}
        </p>
      )}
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
          <p className="muted">Pick the final score. Only a finished set counts in the standings.</p>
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
      {m?.status === 'in_progress' && <div className="banner attn">A set is in progress. After this, record what physically happens: stop, relocate, or a venue-approved finish.</div>}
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
              <p className="muted">A player is not suggested for a new set in the last {data.rules.startBufferMinutes} minutes before a planned departure.</p>
            </div>
          )}
          {p.present && p.status !== 'playing' && (
            <div className="row">
              {p.status === 'resting' ? (
                <button className="btn primary" onClick={() => cmd({ type: 'endRest', playerId: p.id }, 'Back to ready.')}>Return from rest</button>
              ) : (
                <button className="btn" onClick={() => cmd({ type: 'startRest', playerId: p.id }, 'Resting — no championship penalty.')}>Start rest</button>
              )}
              <ConfirmButton label="Leaving" confirmLabel={`Tap to confirm ${p.name} left`} onConfirm={() => void cmd({ type: 'leave', playerId: p.id }, `${p.name} has left.`)} />
            </div>
          )}
          {p.status === 'ready' && p.startsToday === 0 && p.checkedInAt !== null && (
            <div className="stack" style={{ marginTop: 8 }}>
              <p className="muted">Checked in by mistake? This takes the check-in back, as if they had not arrived. Both entries stay in the history.</p>
              <ConfirmButton label="Checked in by mistake" confirmLabel={`Tap to undo ${p.name}'s check-in`} onConfirm={() => void cmd({ type: 'leave', playerId: p.id, occurredAt: p.checkedInAt }, `${p.name}'s check-in was undone.`)} />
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

/** Who is really on this court: one player out, another in. Works before and after the set has started. */
function SwapSheet({ m, data, onClose, onDone }: { m: MatchData; data: LiveData; onClose: () => void; onDone: () => void }) {
  const key = useMemo(uuid, []);
  const [out, setOut] = useState<string | null>(null);
  const [inn, setInn] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  const waiting = data.players.filter((p) => p.status === 'ready').sort((a, b) => a.name.localeCompare(b.name));
  const elsewhere = data.active.filter((x) => x.id !== m.id && x.kind === m.kind).flatMap((x) => x.players.map((p) => ({ ...p, court: x.court })));
  const name = (id: string | null) => [...m.players, ...waiting, ...elsewhere].find((p) => p.id === id)?.name ?? '';
  const other = elsewhere.find((p) => p.id === inn);
  return (
    <Sheet title={`Swap a player on Court ${m.court}`} onClose={onClose}>
      <p className="muted">Record who is really playing. Points, play time and fair turns follow the players you set here.</p>
      <fieldset className="courts-pick">
        <legend>Who is not on this court?</legend>
        <div className="seg">
          {m.players.map((p) => (
            <button key={p.id} type="button" aria-pressed={out === p.id} className={out === p.id ? 'on' : ''} onClick={() => setOut(p.id)}>
              {p.name}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="courts-pick">
        <legend>Who is playing instead?</legend>
        {waiting.length + elsewhere.length === 0 && <p className="muted">Nobody is waiting or on another court.</p>}
        <div className="seg">
          {waiting.map((p) => (
            <button key={p.id} type="button" aria-pressed={inn === p.id} className={inn === p.id ? 'on' : ''} onClick={() => setInn(p.id)}>
              {p.name}
            </button>
          ))}
          {elsewhere.map((p) => (
            <button key={p.id} type="button" aria-pressed={inn === p.id} className={inn === p.id ? 'on' : ''} onClick={() => setInn(p.id)}>
              {p.name} <small>· Court {p.court}</small>
            </button>
          ))}
        </div>
      </fieldset>
      {out && inn && (
        <p className="explain">
          {other ? `${name(out)} and ${name(inn)} trade places: ${name(inn)} plays on Court ${m.court}, ${name(out)} on Court ${other.court}.` : `${name(inn)} plays on Court ${m.court}. ${name(out)} goes back to the waiting list.`}
        </p>
      )}
      <label className="field">Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Went to the wrong court" /></label>
      <button
        className="btn primary block"
        disabled={busy || !out || !inn}
        onClick={() =>
          run(async () => {
            const r = await sendCommand(data.session.id, { type: 'swapPlayers', matchId: m.id, outPlayer: out, inPlayer: inn, ...(note.trim() ? { reason: note.trim() } : {}) }, key);
            onDone();
            return r;
          }, 'Players swapped.')
        }
      >
        Swap
      </button>
    </Sheet>
  );
}

/** The three ways four players can pair up. Players may choose; the suggestion is marked. */
function PairsPicker({ p, names, teams, onTeams, reason, onReason }: { p: Proposal; names: Record<string, string>; teams: string[][]; onTeams: (t: string[][]) => void; reason: string; onReason: (r: string) => void }) {
  const [a, b, c, d] = p.players;
  const options = [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
  const sig = (t: string[][]) => t.map((x) => [...x].sort().join('&')).sort().join('|');
  const changed = sig(teams) !== sig(p.teams!);
  return (
    <details>
      <summary>Change pairs</summary>
      <div className="seg" style={{ flexDirection: 'column', alignItems: 'stretch', marginTop: 8 }}>
        {options.map((t) => (
          <button key={sig(t)} type="button" aria-pressed={sig(t) === sig(teams)} className={sig(t) === sig(teams) ? 'on' : ''} style={{ textAlign: 'left' }} onClick={() => onTeams(t)}>
            {t[0].map((id) => names[id]).join(' & ')} vs {t[1].map((id) => names[id]).join(' & ')}
            {sig(t) === sig(p.teams!) ? ' · suggested' : ''}
          </button>
        ))}
      </div>
      {changed && (
        <label className="field">
          Reason (only needed if this keeps a pair together who just won together)
          <input value={reason} onChange={(e) => onReason(e.target.value)} placeholder="e.g. They asked for a rematch" />
        </label>
      )}
    </details>
  );
}

function CloseSession({ data, onDone }: { data: LiveData; onDone: () => void }) {
  const { busy, run } = useAction();
  return (
    <div className="card">
      <h3>End of session</h3>
      <p className="muted">Closing records final (terminal) waiting for everyone still checked in and makes the session read-only. Matches in progress must be resolved first.</p>
      <ConfirmButton disabled={busy} label="Close session" confirmLabel="Tap again to close the session" onConfirm={() => void run(async () => { const r = await sendCommand(data.session.id, { type: 'close' }); onDone(); return r; }, 'Session closed.')} />
    </div>
  );
}
