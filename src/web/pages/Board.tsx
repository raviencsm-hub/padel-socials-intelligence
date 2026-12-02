// The public player experience: a read-only player view (live, rankings, players) and a Court TV screen.
// It shows confirmed assignments, real elapsed times, recorded scores and counts from finished sets.
// It has no organizer controls and never shows suggestions, fairness ledgers, predictions or ratings.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { PublicView } from '../../server/publicView';
import { fmtClock, fmtDate } from '../../shared/time';
import { ErrorBox, Loading, useApi } from '../ui';

type Named = { id: string; name: string };
const team = (t: Named[]) => t.map((p) => p.name).join(' & ');
const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Updated({ at, tz }: { at: number; tz: string }) {
  return <p className="muted" style={{ fontSize: '0.85rem' }}>Updated {fmtClock(at, tz)}</p>;
}

function Courts({ v, tv = false }: { v: PublicView; tv?: boolean }) {
  if (!v.live) return null;
  return (
    <div className={tv ? 'tv-courts' : 'pub-courts'}>
      {v.live.courts.map((c) => (
        <section key={c.court} className={`card ${c.state === 'playing' ? 'urgent' : ''}`} aria-label={`Court ${c.court}`}>
          <div className="court-head">
            <span className="court-no">Court {c.court}</span>
            {c.state === 'playing' && <span className="pill live">Playing · {c.elapsedMinutes} min</span>}
            {c.state === 'up_next' && <span className="pill info">Up next</span>}
            {c.state === 'free' && <span className="pill neutral">Free</span>}
          </div>
          {c.teams ? (
            <div className="pub-teams">
              <span>{team(c.teams[0])}</span>
              <small>against</small>
              <span>{team(c.teams[1])}</span>
            </div>
          ) : (
            <p className="muted" style={{ margin: '8px 0 0' }}>{c.state === 'free' ? 'Waiting for the next four.' : 'Players confirmed.'}</p>
          )}
        </section>
      ))}
    </div>
  );
}

function Rows({ rows, unit, max, onPick }: { rows: PublicView['boards']['season']['rows']; unit: 'wins' | 'rate'; max?: number; onPick?: (id: string) => void }) {
  const shown = rows.filter((r) => r.sets > 0).slice(0, max ?? rows.length);
  if (!shown.length) return <p className="muted">No finished set yet.</p>;
  return (
    <ol className="list pub-board">
      {shown.map((r) => (
        <li key={r.id}>
          <span className="big" style={{ minWidth: 40 }} aria-label={`Place ${r.rank}`}>{r.rank}</span>
          <span className="who">
            <strong>{onPick ? <button className="linklike" onClick={() => onPick(r.id)}>{r.name}</button> : r.name}</strong>
            <small>{plural(r.sets, 'set', 'sets')} · {unit === 'wins' ? `${pct(r.winRate)} won` : plural(r.wins, 'victory', 'victories')}</small>
          </span>
          <span className="big" style={{ fontSize: '1.4rem' }}>{unit === 'wins' ? r.wins : pct(r.winRate)}</span>
        </li>
      ))}
    </ol>
  );
}

function LiveTab({ v }: { v: PublicView }) {
  const tz = v.league.timezone;
  if (v.phase === 'live' && v.live)
    return (
      <>
        <div className="card lead">
          <div className="eyebrow">Live now</div>
          <h2 style={{ margin: 0 }}>{v.live.session.label}</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            {fmtClock(v.live.session.start, tz)}–{fmtClock(v.live.session.end, tz)} · {plural(v.live.waiting, 'player', 'players')} waiting
          </p>
        </div>
        <Courts v={v} />
        <h2>Today</h2>
        <div className="card">
          <div className="eyebrow">{v.live.standings.champions.length ? `Leading: ${v.live.standings.champions.join(' and ')}` : 'Victories today'}</div>
          <Rows rows={v.live.standings.rows} unit="wins" />
        </div>
        {v.live.results.length > 0 && (
          <>
            <h2>Finished sets</h2>
            <div className="card">
              <ul className="list">
                {v.live.results.map((r, i) => (
                  <li key={i}>
                    <span className="who"><strong>{team(r.teams[0])}</strong><small>against {team(r.teams[1])}</small></span>
                    <span className="big" style={{ fontSize: '1.2rem' }}>{r.score}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </>
    );
  return (
    <>
      {v.next ? (
        <div className="card lead">
          <div className="eyebrow">Next session</div>
          <h2 style={{ margin: 0 }}>{v.next.label}</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>{fmtDate(v.next.start, tz)} · {fmtClock(v.next.start, tz)}–{fmtClock(v.next.end, tz)}</p>
        </div>
      ) : (
        <div className="card lead">
          <div className="eyebrow">No session planned</div>
          <p style={{ margin: 0 }}>The next session will appear here when the organizer plans it.</p>
        </div>
      )}
      {v.lastSession && (
        <div className="card">
          <div className="eyebrow">Last session · {v.lastSession.label}</div>
          <h3 style={{ margin: '0 0 4px' }}>{v.lastSession.champions.length ? `Champion: ${v.lastSession.champions.join(' and ')}` : 'No finished set'}</h3>
          <Rows rows={v.lastSession.rows} unit="wins" max={5} />
        </div>
      )}
    </>
  );
}

function RankingsTab({ v, onPick }: { v: PublicView; onPick: (id: string) => void }) {
  const [board, setBoard] = useState<'wins' | 'rate'>('wins');
  return (
    <>
      <div className="seg" role="tablist" aria-label="Ranking" style={{ margin: '8px 0 12px' }}>
        <button role="tab" aria-selected={board === 'wins'} onClick={() => setBoard('wins')}>Victories</button>
        <button role="tab" aria-selected={board === 'rate'} onClick={() => setBoard('rate')}>Win rate</button>
      </div>
      {board === 'wins' ? (
        <div className="card">
          <div className="eyebrow">{v.season.name} · {plural(v.boards.season.sets, 'set', 'sets')}</div>
          <Rows rows={v.boards.season.rows} unit="wins" onPick={onPick} />
          <p className="muted" style={{ fontSize: '0.85rem' }}>{v.boards.rule}</p>
        </div>
      ) : (
        <div className="card">
          <div className="eyebrow">Win rate · at least {v.boards.winRate.minSets} sets over {v.boards.winRate.minSessions} sessions</div>
          {v.boards.winRate.rows.length ? <Rows rows={v.boards.winRate.rows} unit="rate" onPick={onPick} /> : <p className="muted">Nobody has played enough sets yet to be listed here.</p>}
        </div>
      )}
      <p className="muted" style={{ fontSize: '0.85rem' }}>{v.rating.note}</p>
    </>
  );
}

function PlayersTab({ v, pick, onPick }: { v: PublicView; pick: string | null; onPick: (id: string | null) => void }) {
  const p = v.players.find((x) => x.id === pick);
  if (p)
    return (
      <>
        <button className="btn small" onClick={() => onPick(null)}>All players</button>
        <div className="card lead">
          <div className="eyebrow">{p.rank ? `Place ${p.rank} this season` : 'No finished set yet'}</div>
          <h2 style={{ margin: 0 }}>{p.name}</h2>
          <div className="kpis" style={{ marginTop: 12 }}>
            <div className="kpi"><div className="v">{p.wins}</div><div className="l">Victories</div></div>
            <div className="kpi"><div className="v">{p.sets}</div><div className="l">Sets</div></div>
            <div className="kpi"><div className="v">{pct(p.winRate)}</div><div className="l">Win rate</div></div>
            <div className="kpi"><div className="v">{p.sessions}</div><div className="l">Sessions</div></div>
            <div className="kpi"><div className="v">{p.courtMinutes}</div><div className="l">Minutes on court</div></div>
          </div>
        </div>
        <div className="card">
          <div className="eyebrow">Last five sets</div>
          {p.recentForm.length ? (
            <p className="pub-form" aria-label={p.recentForm.map((x) => (x === 'W' ? 'won' : 'lost')).join(', ')}>
              {p.recentForm.map((x, i) => <span key={i} className={`pill plain ${x === 'W' ? 'ok' : 'neutral'}`}>{x === 'W' ? 'Won' : 'Lost'}</span>)}
            </p>
          ) : (
            <p className="muted">No finished set yet.</p>
          )}
        </div>
        <div className="card">
          <div className="eyebrow">Partners</div>
          {p.partners.length ? (
            <ul className="list">
              {p.partners.map((q) => (
                <li key={q.name}><span className="who"><strong>{q.name}</strong><small>{plural(q.sets, 'set', 'sets')} together</small></span><span>{plural(q.wins, 'win', 'wins')}</span></li>
              ))}
            </ul>
          ) : (
            <p className="muted">No finished set yet.</p>
          )}
        </div>
        <p className="muted" style={{ fontSize: '0.85rem' }}>{v.rating.note}</p>
      </>
    );
  return (
    <div className="card">
      <ul className="list">
        {[...v.players].sort((a, b) => a.name.localeCompare(b.name)).map((x) => (
          <li key={x.id}>
            <span className="who"><strong><button className="linklike" onClick={() => onPick(x.id)}>{x.name}</button></strong><small>{x.sets ? `${plural(x.wins, 'victory', 'victories')} in ${plural(x.sets, 'set', 'sets')}` : 'No finished set yet'}</small></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The whole public experience for one season. `exit` is a way back for the organizer; public links have none. */
export function PublicBoard({ v, exit, tvLink }: { v: PublicView; exit?: React.ReactNode; tvLink?: string }) {
  const [tab, setTab] = useState<'live' | 'rankings' | 'players'>('live');
  const [pick, setPick] = useState<string | null>(null);
  const open = (id: string | null) => {
    setPick(id);
    if (id) setTab('players');
  };
  return (
    <div className="wrap">
      <header className="pub-head">
        <div>
          <div className="eyebrow">{v.league.name}</div>
          <h1 style={{ margin: 0 }}>{v.season.name}</h1>
        </div>
        <span className="pill neutral">View only</span>
      </header>
      <div className="seg" role="tablist" aria-label="Section" style={{ margin: '8px 0 12px' }}>
        {([['live', v.phase === 'live' ? 'Live' : 'Home'], ['rankings', 'Rankings'], ['players', 'Players']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (k !== 'players') setPick(null); }}>{label}</button>
        ))}
      </div>
      {tab === 'live' && <LiveTab v={v} />}
      {tab === 'rankings' && <RankingsTab v={v} onPick={open} />}
      {tab === 'players' && <PlayersTab v={v} pick={pick} onPick={open} />}
      <Updated at={v.updatedAt} tz={v.league.timezone} />
      <div className="row" style={{ marginTop: 8 }}>
        {tvLink && <Link className="btn small" to={tvLink}>Open TV screen</Link>}
        {exit}
      </div>
    </div>
  );
}

/** Court TV: courts and today's victories, large, landscape, no interaction needed. */
export function TvScreen({ v, exit }: { v: PublicView; exit?: React.ReactNode }) {
  const tz = v.league.timezone;
  // the league's own clock (it can differ from the device clock in practice mode), advanced between refreshes
  const [clock, setClock] = useState(v.updatedAt);
  useEffect(() => {
    setClock(v.updatedAt);
    const got = Date.now();
    const t = setInterval(() => setClock(v.updatedAt + (Date.now() - got)), 15000);
    return () => clearInterval(t);
  }, [v.updatedAt]);
  const rows = v.live ? v.live.standings.rows : (v.lastSession?.rows ?? v.boards.season.rows);
  return (
    <div className="tv">
      <header className="tv-head">
        <div>
          <div className="eyebrow">{v.league.name}</div>
          <h1>{v.live ? v.live.session.label : v.next ? `Next: ${v.next.label}` : v.season.name}</h1>
        </div>
        <div className="tv-clock" aria-label="Time now">{fmtClock(clock, tz)}</div>
      </header>
      <div className="tv-body">
        <div>
          {v.live ? (
            <Courts v={v} tv />
          ) : (
            <>
              <div className="card lead" style={{ margin: 0 }}>
                <div className="eyebrow">{v.next ? 'Next session' : 'No session is live'}</div>
                <p style={{ margin: 0 }}>{v.next ? `${fmtDate(v.next.start, tz)} · ${fmtClock(v.next.start, tz)}–${fmtClock(v.next.end, tz)}` : 'The next session will appear here when it is planned.'}</p>
              </div>
              {v.lastSession && v.lastSession.champions.length > 0 && (
                <div className="card lead">
                  <div className="eyebrow">Champion · {v.lastSession.label}</div>
                  <h2 style={{ margin: 0, fontSize: '2em' }}>{v.lastSession.champions.join(' and ')}</h2>
                </div>
              )}
            </>
          )}
        </div>
        <aside className="card">
          <div className="eyebrow">{v.live ? 'Victories today' : v.lastSession ? `Last session · ${v.lastSession.label}` : 'Season victories'}</div>
          <Rows rows={rows} unit="wins" max={8} />
        </aside>
      </div>
      <footer className="tv-foot">
        <span className="muted">Updated {fmtClock(v.updatedAt, tz)} · one point for every set won</span>
        {exit}
      </footer>
    </div>
  );
}

/** Inside the organizer's app: the same read-only screens, with a way back. */
export function PlayerViewPage({ tv = false }: { tv?: boolean }) {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<PublicView>(`/api/seasons/${seasonId}/public`, { poll: tv ? 10000 : 15000 });
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const back = <Link className="btn small" to={tv ? `/s/${seasonId}/board` : `/s/${seasonId}/more`}>{tv ? 'Leave TV screen' : 'Back to organizer screens'}</Link>;
  return tv ? <TvScreen v={data} exit={back} /> : <PublicBoard v={data} exit={back} tvLink={`/s/${seasonId}/tv`} />;
}
