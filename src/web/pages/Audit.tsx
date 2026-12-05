import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { api, sendCommand } from '../api';
import { SeasonNav } from '../main';
import type { AuditData, LiveData, SeasonData } from '../types';
import { ErrorBox, Loading, SessionStatus, fmtBalance, useAction, useApi } from '../ui';
import { fmtClock, fmtDate, zonedToInstant } from '../../shared/time';
import { LOCAL } from '../mode';
import { saveFile } from '../local/files';

function LocalExports({ seasonId }: { seasonId: string }) {
  const { busy, run } = useAction();
  const kinds: [string, string][] = [['events', 'Events CSV'], ['matches', 'Matches CSV'], ['players', 'Players CSV'], ['metrics', 'Pilot metrics JSON'], ['v2-shadow', 'V2 rating check JSON (no ratings)']];
  return (
    <div className="row">
      {kinds.map(([k, label]) => (
        <button
          key={k}
          className="btn small"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const { exportFile } = await import('../local/backend');
              const f = exportFile(seasonId, k);
              if ((await saveFile(f.filename, f.text, f.mime)) === 'declined') throw new Error('Download cancelled.');
            }, `${label} downloaded.`)
          }
        >
          {label}
        </button>
      ))}
    </div>
  );
}

interface Preview {
  warnings: string[];
  note: string;
  balances: { playerId: string; name: string; balanceBefore: number; balanceAfter: number; deliveredBefore: number; deliveredAfter: number; creditBefore: number; creditAfter: number }[];
  standings: { playerId: string; name: string; winsBefore: number; winsAfter: number; appsBefore: number; appsAfter: number; rankBefore: number | null; rankAfter: number | null }[];
}

export function AuditPage() {
  const { seasonId } = useParams();
  const audit = useApi<AuditData>(`/api/seasons/${seasonId}/audit`);
  const season = useApi<SeasonData>(`/api/seasons/${seasonId}`);
  const [filter, setFilter] = useState('');
  if (audit.error || season.error) return <div className="wrap"><ErrorBox error={audit.error ?? season.error} retry={audit.reload} /></div>;
  if (!audit.data || !season.data) return <div className="wrap"><Loading /></div>;
  const tz = audit.data.timezone;
  const org = season.data.role === 'organizer';
  const events = audit.data.events.filter((e) => !filter || e.text.toLowerCase().includes(filter.toLowerCase()) || e.session.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="wrap">
      <SeasonNav seasonId={seasonId!} />
      <h1>History and corrections</h1>
      {org && <Corrections season={season.data} onDone={() => { audit.reload(); season.reload(); }} />}
      {org && (
        <div className="card">
          <h3>Export</h3>
          {LOCAL ? (
            <LocalExports seasonId={seasonId!} />
          ) : (
            <div className="row">
              {(['events', 'matches', 'players'] as const).map((k) => (
                <a key={k} className="btn small" href={`/api/seasons/${seasonId}/export?kind=${k}&format=csv`}>
                  {k[0].toUpperCase() + k.slice(1)} CSV
                </a>
              ))}
              <a className="btn small" href={`/api/seasons/${seasonId}/export?kind=metrics`}>Pilot metrics JSON</a>
            </div>
          )}
        </div>
      )}
      {(audit.data.deletions?.length ?? 0) > 0 && (
        <>
          <h2>Deleted sessions</h2>
          <div className="card">
            <ul className="list">
              {audit.data.deletions!.map((d) => (
                <li key={d.id}>
                  <span className="who">
                    <strong style={{ whiteSpace: 'normal' }}>
                      {d.label} ({d.localDate}) deleted: {d.reason}
                    </strong>
                    <span className="muted" style={{ display: 'block' }}>
                      {fmtDate(d.at, tz)} {fmtClock(d.at, tz)} · {d.attendance} checked in, {d.setsFinished} {d.setsFinished === 1 ? 'set' : 'sets'} finished, {d.events} entries removed
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <h2>Timeline ({audit.data.events.length} entries)</h2>
      <input aria-label="Filter timeline" placeholder="Filter (player, court, session…)" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: '100%' }} />
      <div className="card">
        <ul className="list">
          {events.slice(0, 300).map((e) => (
            <li key={e.id}>
              <span className="who">
                <strong style={{ whiteSpace: 'normal' }}>{e.text}</strong>
                <small>
                  {e.session} · happened {fmtClock(e.occurredAt, tz)}
                  {e.backdated && ` · entered ${fmtDate(e.recordedAt, tz)} ${fmtClock(e.recordedAt, tz)} (late entry)`} · #{e.seq}
                </small>
              </span>
            </li>
          ))}
        </ul>
        {events.length > 300 && <p className="muted">Showing the latest 300. Use the CSV export for the full log.</p>}
      </div>
    </div>
  );
}

type Kind = 'correctResult' | 'voidResult' | 'correctAttendance' | 'backdateRest' | 'correctParticipation';

function Corrections({ season, onDone }: { season: SeasonData; onDone: () => void }) {
  const tz = season.league.timezone;
  const usable = season.sessions.filter((s) => s.status !== 'draft');
  const [sessionId, setSessionId] = useState(usable.at(-1)?.id ?? '');
  const live = useApi<LiveData>(sessionId ? `/api/sessions/${sessionId}/live` : null);
  const [kind, setKind] = useState<Kind>('correctResult');
  const [matchId, setMatchId] = useState('');
  const [a, setA] = useState(6);
  const [b, setB] = useState(3);
  const [playerId, setPlayerId] = useState('');
  const [inPlayer, setInPlayer] = useState('');
  const [t1, setT1] = useState('10:00');
  const [t2, setT2] = useState('10:30');
  const [reason, setReason] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  // One key per correction: retries of the same correction reuse it, the next correction (even of the same set) gets a new one.
  const [saved, setSaved] = useState(0);
  const key = useMemo(() => crypto.randomUUID(), [kind, matchId, playerId, sessionId, saved]);
  const { busy, run } = useAction();
  const s = season.sessions.find((x) => x.id === sessionId);
  const d = live.data;
  const matches = d ? d.finished.filter((m) => m.kind === 'ranked' && m.status === 'completed') : [];
  const checkIns = d ? d.players.filter((p) => p.checkInEventId) : [];
  const date = s?.localDate ?? '';
  const command = (): Record<string, unknown> | null => {
    if (!reason.trim()) return null;
    switch (kind) {
      case 'correctResult':
        return matchId ? { type: 'correctResult', matchId, score: { gamesA: a, gamesB: b }, reason } : null;
      case 'voidResult':
        return matchId ? { type: 'voidResult', matchId, reason } : null;
      case 'correctAttendance': {
        const p = checkIns.find((x) => x.id === playerId);
        return p?.checkInEventId ? { type: 'correctAttendance', targetEventId: p.checkInEventId, newOccurredAt: zonedToInstant(date, t1, tz), reason } : null;
      }
      case 'backdateRest':
        return playerId ? { type: 'backdateRest', playerId, start: zonedToInstant(date, t1, tz), end: zonedToInstant(date, t2, tz), reason } : null;
      case 'correctParticipation':
        return matchId && playerId && inPlayer ? { type: 'correctParticipation', matchId, outPlayer: playerId, inPlayer, reason } : null;
    }
  };
  const cmd = command();
  const closed = s?.status === 'closed';
  const selMatch = matches.find((m) => m.id === matchId);
  return (
    <div className="card">
      <h3>Make a correction</h3>
      <p className="muted">Originals are kept. Corrections change the accounting of what actually happened, never who actually played (except an explicit participation correction). Preview the impact before committing.</p>
      <label className="field">
        Session
        <select value={sessionId} onChange={(e) => { setSessionId(e.target.value); setPreview(null); }}>
          {usable.map((x) => (
            <option key={x.id} value={x.id}>{x.label} ({x.status})</option>
          ))}
        </select>
      </label>
      {s && (
        <p>
          <SessionStatus status={s.status} />
        </p>
      )}
      {closed ? (
        <div className="stack">
          <div className="banner info">Closed sessions are read-only. Reopen with a reason to correct them; the reopening is audited.</div>
          <input aria-label="Reopen reason" placeholder="Reason for reopening" value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} style={{ width: '100%' }} />
          <button className="btn" disabled={busy || !reopenReason.trim()} onClick={() => run(async () => { const r = await sendCommand(sessionId, { type: 'reopen', reason: reopenReason }); onDone(); live.reload(); return r; }, 'Reopened for corrections.')}>
            Reopen for corrections
          </button>
        </div>
      ) : (
        <>
          <label className="field">
            Correction
            <select value={kind} onChange={(e) => { setKind(e.target.value as Kind); setPreview(null); }}>
              <option value="correctResult">Correct a score / winner</option>
              <option value="voidResult">Void a result</option>
              <option value="correctAttendance">Correct a check-in time</option>
              <option value="backdateRest">Add a rest entered late</option>
              <option value="correctParticipation">Correct who played (participation)</option>
            </select>
          </label>
          {(kind === 'correctResult' || kind === 'voidResult' || kind === 'correctParticipation') && (
            <label className="field">
              Match
              <select value={matchId} onChange={(e) => setMatchId(e.target.value)}>
                <option value="">Choose…</option>
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    Court {m.court} {fmtClock(m.startedAt, tz)} · {m.teams?.[0].map((x) => x.name).join(' & ')} vs {m.teams?.[1].map((x) => x.name).join(' & ')} · {m.result ? `${m.result.gamesA}–${m.result.gamesB}` : m.resultStatus}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === 'correctResult' && (
            <div className="win-row">
              <label className="field">Games, first team<input type="number" min={0} max={7} value={a} onChange={(e) => setA(+e.target.value)} /></label>
              <label className="field">Games, second team<input type="number" min={0} max={7} value={b} onChange={(e) => setB(+e.target.value)} /></label>
            </div>
          )}
          {(kind === 'correctAttendance' || kind === 'backdateRest') && (
            <label className="field">
              Player
              <select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                <option value="">Choose…</option>
                {(kind === 'correctAttendance' ? checkIns : d?.players.filter((p) => p.status !== 'absent') ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          )}
          {kind === 'correctParticipation' && selMatch && (
            <div className="win-row">
              <label className="field">
                Recorded (wrong)
                <select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                  <option value="">Choose…</option>
                  {selMatch.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="field">
                Actually played
                <select value={inPlayer} onChange={(e) => setInPlayer(e.target.value)}>
                  <option value="">Choose…</option>
                  {d?.players.filter((p) => !selMatch.players.some((x) => x.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            </div>
          )}
          {kind === 'correctAttendance' && <label className="field">Actual check-in time<input type="time" value={t1} onChange={(e) => setT1(e.target.value)} /></label>}
          {kind === 'backdateRest' && (
            <div className="win-row">
              <label className="field">Rest from<input type="time" value={t1} onChange={(e) => setT1(e.target.value)} /></label>
              <label className="field">Rest until<input type="time" value={t2} onChange={(e) => setT2(e.target.value)} /></label>
            </div>
          )}
          <label className="field">Reason (required)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="row">
            <button className="btn" disabled={busy || !cmd} onClick={() => run(async () => setPreview(await api.post<Preview>(`/api/sessions/${sessionId}/preview`, cmd)))}>
              Preview impact
            </button>
            <button
              className="btn primary"
              disabled={busy || !cmd || !preview}
              onClick={() => run(async () => { const r = await sendCommand(sessionId, cmd!, key); setSaved((n) => n + 1); setPreview(null); setReason(''); onDone(); live.reload(); return r; }, 'Correction saved. Balances and standings were rebuilt by replay.')}
            >
              Commit correction
            </button>
            {s?.status === 'reopened' && (
              <button className="btn ghost" disabled={busy} onClick={() => run(async () => { const r = await sendCommand(sessionId, { type: 'close', reason: 'Corrections complete' }); onDone(); return r; }, 'Session closed again.')}>
                Close again
              </button>
            )}
          </div>
          {preview && <PreviewView p={preview} />}
        </>
      )}
    </div>
  );
}

function PreviewView({ p }: { p: Preview }) {
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <div className="banner info">{p.note}</div>
      {p.warnings.map((w) => <div key={w} className="banner warn">{w}</div>)}
      <h3>Opportunity balances that change ({p.balances.length})</h3>
      {p.balances.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Player</th><th className="num">Balance before</th><th className="num">After</th><th className="num">Delivered</th></tr></thead>
            <tbody>
              {p.balances.map((x) => (
                <tr key={x.playerId}><td>{x.name}</td><td className="num">{fmtBalance(x.balanceBefore)}</td><td className="num">{fmtBalance(x.balanceAfter)}</td><td className="num">{x.deliveredBefore} → {x.deliveredAfter}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Standings that change ({p.standings.length})</h3>
      {p.standings.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Player</th><th className="num">Wins</th><th className="num">Validated sets</th><th className="num">Rank</th></tr></thead>
            <tbody>
              {p.standings.map((x) => (
                <tr key={x.playerId}><td>{x.name}</td><td className="num">{x.winsBefore} → {x.winsAfter}</td><td className="num">{x.appsBefore} → {x.appsAfter}</td><td className="num">{x.rankBefore ?? '—'} → {x.rankAfter ?? '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
