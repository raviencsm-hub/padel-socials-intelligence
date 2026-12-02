import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api';
import { SeasonNav } from '../main';
import type { HistoryData, SeasonData } from '../types';
import { ErrorBox, Loading, fmtBalance, fmtMin, useAction, useApi } from '../ui';
import { fmtClock, fmtDate } from '../../shared/time';

export function PlayersPage() {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<SeasonData>(`/api/seasons/${seasonId}`);
  const [name, setName] = useState('');
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [bulk, setBulk] = useState('');
  const { busy, run } = useAction();
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const org = data.role === 'organizer';
  // Parse the pasted list: split on new lines or commas, trim, drop blanks and names already present.
  const existing = new Set(data.roster.map((p) => p.name.trim().toLowerCase()));
  const seen = new Set<string>();
  const typed = bulk.split(/[\n,]+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const bulkNames = typed.filter((n) => {
    const k = n.toLowerCase();
    if (existing.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((n) => n.slice(0, 60));
  const bulkSkipped = typed.length - bulkNames.length;
  const rows = data.roster.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="wrap">
      <SeasonNav seasonId={seasonId!} />
      <h1>Players</h1>
      {org && (
        <div className="card">
          <h3>Add a player</h3>
          <p className="muted">Display name only. Adding players never rewrites past results.</p>
          <div className="row">
            <input aria-label="Display name" placeholder="Display name" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button
              className="btn primary"
              disabled={busy || !name.trim()}
              onClick={() => run(async () => { await api.post(`/api/seasons/${seasonId}/players`, { displayName: name }); setName(''); reload(); }, 'Player added and enrolled.')}
            >
              Add
            </button>
          </div>
          <details style={{ marginTop: 10 }}>
            <summary>Add several at once</summary>
            <p className="muted">One name per line (or separated by commas). Names already on the list are skipped.</p>
            <textarea id="bulk-names" aria-label="Names, one per line" rows={6} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Ana Reyes\nBen Cruz\nCarla Santos'} style={{ width: '100%' }} />
            <button
              className="btn primary block"
              style={{ marginTop: 6 }}
              disabled={busy || bulkNames.length === 0}
              onClick={() =>
                run(async () => {
                  for (const n of bulkNames) await api.post(`/api/seasons/${seasonId}/players`, { displayName: n });
                  setBulk('');
                  reload();
                  return { n: bulkNames.length };
                }, (r) => `${r.n} player${r.n === 1 ? '' : 's'} added.`)
              }
            >
              {bulkNames.length ? `Add ${bulkNames.length} player${bulkNames.length === 1 ? '' : 's'}` : 'Add players'}
            </button>
            {bulkSkipped > 0 && <p className="muted">{bulkSkipped} duplicate{bulkSkipped === 1 ? '' : 's'} will be skipped.</p>}
          </details>
        </div>
      )}
      <input aria-label="Filter players" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: '100%' }} />
      <div className="card">
        <ul className="list">
          {rows.map((p) => (
            <li key={p.id}>
              {editing === p.id ? (
                <form
                  className="row"
                  style={{ flex: 1 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newName.trim()) void run(async () => { await api.patch(`/api/seasons/${seasonId}/players/${p.id}`, { displayName: newName }); setEditing(null); reload(); }, 'Renamed.');
                  }}
                >
                  <input id={`rename-${p.id}`} aria-label={`New name for ${p.name}`} value={newName} onChange={(e) => setNewName(e.target.value)} style={{ flex: 1, minWidth: 0 }} autoFocus />
                  <button className="btn small primary" type="submit">Save</button>
                  <button className="btn small ghost" type="button" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
              <span className="who">
                <strong>{p.enrolled ? <Link to={`/s/${seasonId}/players/${p.id}`}>{p.name}</Link> : p.name}</strong>
                <small>{p.status === 'archived' ? 'Archived' : p.enrolled ? 'Enrolled this season' : 'Not enrolled'}</small>
              </span>
              )}
              {org && editing !== p.id && (
                <span className="actions">
                  {!p.enrolled && (
                    <button className="btn small" onClick={() => run(async () => { await api.post(`/api/seasons/${seasonId}/enroll/${p.id}`); reload(); })}>
                      Enroll
                    </button>
                  )}
                  <button className="btn small" onClick={() => { setEditing(p.id); setNewName(p.name); }}>
                    Rename
                  </button>
                  <button className="btn small" onClick={() => run(async () => { await api.patch(`/api/seasons/${seasonId}/players/${p.id}`, { status: p.status === 'archived' ? 'active' : 'archived' }); reload(); })}>
                    {p.status === 'archived' ? 'Restore' : 'Archive'}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function PlayerHistoryPage() {
  const { seasonId, playerId } = useParams();
  const { data, error, reload } = useApi<HistoryData>(`/api/seasons/${seasonId}/players/${playerId}`);
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const tz = data.timezone;
  const l = data.ledger;
  return (
    <div className="wrap">
      <SeasonNav seasonId={seasonId!} />
      <h1>{data.player.name}</h1>
      {data.level && (
        <div className="card">
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <div>
              <div className="eyebrow">Level</div>
              <div className="big">{data.level.value.toFixed(2)}</div>
              <small>
                {data.level.status === 'unrated'
                  ? 'Starting level. It moves after the first finished set.'
                  : `${data.level.change === null || Math.abs(data.level.change) < 0.005 ? 'No change' : `${data.level.change > 0 ? '+' : '−'}${Math.abs(data.level.change).toFixed(2)}`} in the last session played`}
              </small>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span className={`pill ${data.level.status === 'established' ? 'ok' : 'neutral'}`}>{data.level.status === 'established' ? 'Established' : data.level.status === 'provisional' ? 'Provisional' : 'Not started'}</span>
              {data.level.rank !== null && (
                <small style={{ display: 'block', marginTop: 6 }}>
                  Place {data.level.rank} of {data.level.rated}
                </small>
              )}
            </div>
          </div>
          {data.level.history.length > 0 && <LevelTrend history={data.level.history} />}
          {data.level.status === 'provisional' && (
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              Provisional: {data.level.setsToEstablished} more {data.level.setsToEstablished === 1 ? 'set' : 'sets'} until this level is established.
            </p>
          )}
        </div>
      )}
      {l && (
        <div className="kpis">
          <div className="kpi"><div className="v">{l.sessionsAttended}</div><div className="l">Mondays attended</div></div>
          <div className="kpi"><div className="v">{l.delivered}</div><div className="l">Ranked sets delivered</div></div>
          <div className="kpi"><div className="v">{l.credit.toFixed(2)}</div><div className="l">Opportunity credit earned</div></div>
          <div className="kpi"><div className="v">{fmtBalance(l.balance)}</div><div className="l">Opportunity balance</div></div>
          <div className="kpi"><div className="v">{Math.round(l.eligibleMinutes)}</div><div className="l">Rank-eligible minutes</div></div>
          <div className="kpi"><div className="v">{l.coachSets}</div><div className="l">Coach sets (unranked)</div></div>
        </div>
      )}
      {Object.keys(data.partners).length > 0 && (
        <details className="card">
          <summary>Partners this season ({Object.keys(data.partners).length})</summary>
          <p>{Object.entries(data.partners).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}${c > 1 ? ` ×${c}` : ''}`).join(', ')}</p>
        </details>
      )}
      {data.sessions.map((s) => (
        <div className="card" key={s.sessionId}>
          <div className="row between">
            <h3>{s.label} · {s.localDate}</h3>
            {s.attended ? <span className="pill ok">Attended</span> : <span className="pill neutral">Absent</span>}
          </div>
          {s.minutes && (
            <>
              <p className="muted" style={{ fontSize: '0.9rem' }}>
                {s.intervals.map((iv) => `${fmtClock(iv.start, tz)}–${iv.end ? fmtClock(iv.end, tz) : 'now'}`).join(', ')} · {fmtMin(s.minutes.attended)} attended
              </p>
              <div className="kpis">
                <div className="kpi"><div className="v">{fmtMin(s.minutes.ranked)}</div><div className="l">Ranked play (completed)</div></div>
                <div className="kpi"><div className="v">{fmtMin(s.minutes.partial)}</div><div className="l">Partial (interrupted)</div></div>
                <div className="kpi"><div className="v">{fmtMin(s.minutes.coach)}</div><div className="l">Coach play</div></div>
                <div className="kpi"><div className="v">{fmtMin(s.minutes.readyWait)}</div><div className="l">Ready waiting</div></div>
                <div className="kpi"><div className="v">{fmtMin(s.minutes.reservedWait)}</div><div className="l">Reserved waiting</div></div>
                <div className="kpi"><div className="v">{fmtMin(s.minutes.rest)}</div><div className="l">Voluntary rest</div></div>
              </div>
              <p className="muted" style={{ fontSize: '0.85rem' }}>
                {s.reconciles ? 'These minutes add up to the time attended.' : 'These minutes do not add up to the time attended. Please tell the organizer.'} Longest wait: {fmtMin(Math.max(0, ...s.waitSpells.map((w) => w.minutes)))}
                {s.waitSpells.some((w) => w.terminal) ? ' (includes final wait before leaving)' : ''}.
              </p>
            </>
          )}
          {s.results.length > 0 && (
            <ul className="list">
              {s.results.map((r) => (
                <li key={r.matchId}>
                  <span className="who">
                    <strong>
                      {r.outcome}
                      {r.score ? ` ${r.score}` : ''}
                    </strong>
                    <small>
                      Court {r.court} · {r.startedAt ? fmtClock(r.startedAt, tz) : '—'} · {r.partner ? `with ${r.partner} vs ${r.opponents.join(' & ')}` : `with ${r.opponents.join(', ')}`}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {s.refusals.length > 0 && <p className="muted">Ranked refusals logged: {s.refusals.map((r) => `${fmtClock(r.at, tz)} (${r.reason})`).join(', ')}</p>}
          {s.consentHistory.length > 0 && <p className="muted">Coach consent: {s.consentHistory.map((c) => `${c.consent ? 'yes' : 'withdrawn'} at ${fmtClock(c.at, tz)} (${c.source})`).join('; ')}</p>}
        </div>
      ))}
      {data.corrections.length > 0 && (
        <div className="card">
          <h3>Corrections affecting this player</h3>
          <ul className="list">
            {data.corrections.map((c) => (
              <li key={c.id}>
                <span className="who">
                  <strong>{c.text}</strong>
                  <small>{fmtDate(c.at, tz)} {fmtClock(c.at, tz)}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Level at the end of each session played, starting from 1.00. The same numbers are listed in text below the line. */
function LevelTrend({ history }: { history: { label: string; level: number; sets: number }[] }) {
  const pts = [{ label: 'Start', level: 1 }, ...history];
  const lo = Math.min(...pts.map((p) => p.level)) - 0.05;
  const hi = Math.max(...pts.map((p) => p.level)) + 0.05;
  const W = 300;
  const H = 72;
  const x = (i: number) => (pts.length === 1 ? W / 2 : 6 + (i * (W - 12)) / (pts.length - 1));
  const y = (v: number) => H - 8 - ((v - lo) / (hi - lo)) * (H - 16);
  return (
    <figure style={{ margin: '12px 0 0' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Level after each session: ${history.map((h) => `${h.label} ${h.level.toFixed(2)}`).join(', ')}`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={y(1)} y2={y(1)} stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <polyline fill="none" stroke="var(--accent-text)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" points={pts.map((p, i) => `${x(i)},${y(p.level)}`).join(' ')} />
      </svg>
      <figcaption className="muted" style={{ fontSize: '0.85rem' }}>
        Start 1.00
        {history.map((h) => ` → ${h.label} ${h.level.toFixed(2)}`).join('')}
      </figcaption>
    </figure>
  );
}
