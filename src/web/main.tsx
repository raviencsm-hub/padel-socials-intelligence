import { StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, MemoryRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { LOCAL } from './mode';
import { LocalGate, DataPage } from './pages/Personal';
import './styles.css';
import { api, auth } from './api';
import { ErrorBox, Loading, ThemeToggle, ToastProvider, applyTheme, currentTheme, useAction, useApi } from './ui';
import { fmtDate, fmtClock } from '../shared/time';
import { LoginPage } from './pages/Login';
import { SeasonPage } from './pages/Season';
import { StandingsPage } from './pages/Standings';
import { RulesPage } from './pages/Rules';
import { PlayersPage, PlayerHistoryPage } from './pages/Players';
import { SetupPage } from './pages/Setup';
import { LivePage } from './pages/Live';
import { ReviewPage } from './pages/Review';
import { AuditPage } from './pages/Audit';
import { PublicPage } from './pages/Public';

export interface Me {
  user: { userId: string; name: string };
  leagues: { leagueId: string; name: string; role: 'organizer' | 'viewer'; clockMode: string; timezone: string }[];
}
export interface LeagueInfo {
  league: { id: string; name: string; timezone: string; clockMode: string; now: number; publicToken: string | null };
  role: 'organizer' | 'viewer';
  seasons: { id: string; name: string; demoAssumptions: boolean }[];
}

const LeagueCtx = createContext<{ info: LeagueInfo; reload: () => void } | null>(null);
export const useLeague = () => {
  const v = useContext(LeagueCtx);
  if (!v) throw new Error('League context missing');
  return v;
};

function DemoBar({ info, reload }: { info: LeagueInfo; reload: () => void }) {
  const { busy, run } = useAction();
  const [leaving, setLeaving] = useState(false);
  if (info.league.clockMode !== 'demo') return null;
  const adv = (m: number) =>
    run(async () => {
      await api.post(`/api/leagues/${info.league.id}/clock`, { advanceMinutes: m });
      reload();
      window.dispatchEvent(new Event('mmc:clock'));
    });
  return (
    <>
    <div className="demo-bar" role="note" aria-label="Demo clock: simulated time, not a real session">
      <strong>DEMO</strong>
      <span className="mono">
        {fmtDate(info.league.now, info.league.timezone)} {fmtClock(info.league.now, info.league.timezone)}
      </span>
      {info.role === 'organizer' && (
        <span className="row" style={{ gap: 4 }}>
          {[5, 15, 45].map((m) => (
            <button key={m} className="btn small ghost" disabled={busy} onClick={() => adv(m)} aria-label={`Move the demo clock forward ${m} minutes`}>
              +{m} min
            </button>
          ))}
        </span>
      )}
      {LOCAL && (
        <button className="btn small ghost" onClick={() => setLeaving(true)}>
          Use real players
        </button>
      )}
    </div>
    {leaving && <LeaveDemo onClose={() => setLeaving(false)} />}
    </>
  );
}

/** Leave the demo for a league with your own players. The demo's example names go with it. */
function LeaveDemo({ onClose }: { onClose: () => void }) {
  const { busy, run } = useAction();
  const [name, setName] = useState('Monday Morning Crew');
  const [back, setBack] = useState<boolean | null>(null);
  useEffect(() => {
    void import('./local/backend').then((b) => setBack(b.hasParkedLeague()));
  }, []);
  if (back === null) return null;
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Use real players">
      <div className="sheet stack">
        <h2 style={{ marginTop: 0 }}>{back ? 'Go back to your league' : 'Start with your own players'}</h2>
        <p>
          {back
            ? 'Your league comes back exactly as you left it. The demo and its example players are removed.'
            : 'The demo and its 26 example players are removed. You get an empty league on the real clock, ready for your own names.'}
        </p>
        <p className="muted">You can open the demo again any time from More, Your data.</p>
        {!back && (
          <label className="field">
            League name
            <input id="real-league-name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <div className="row">
          <button
            className="btn primary"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={() =>
              run(async () => {
                const b = await import('./local/backend');
                await b.useRealLeague(name);
                window.location.reload();
              })
            }
          >
            {back ? 'Back to my league' : 'Remove demo and start'}
          </button>
          <button className="btn ghost" onClick={onClose}>
            Stay in demo
          </button>
        </div>
      </div>
    </div>
  );
}

function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const leagueId = me.leagues[0]?.leagueId;
  const { data, error, reload } = useApi<LeagueInfo>(leagueId ? `/api/leagues/${leagueId}` : null, { poll: 15000 });
  useEffect(() => {
    const h = () => void reload();
    window.addEventListener('mmc:clock', h);
    return () => window.removeEventListener('mmc:clock', h);
  }, [reload]);
  const nav = useNavigate();
  if (!leagueId) return <div className="wrap"><div className="card">Your account is not a member of any league yet. Ask an organizer to add you.</div></div>;
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  return (
    <LeagueCtx.Provider value={{ info: data, reload }}>
      <header className="topbar">
        <Link className="brand" to="/">{data.league.name}</Link>
        <div className="right">{!LOCAL && data.role !== 'organizer' && <span className="pill neutral">View only</span>}</div>
      </header>
      <DemoBar info={data} reload={reload} />
      {children}
      <AppTabs seasonId={data.seasons[0]?.id} />
    </LeagueCtx.Provider>
  );
}

/** Kept for the pages that used the old pill row; navigation now lives in the bottom tab bar. */
export function SeasonNav(_props: { seasonId: string }) {
  return null;
}

/** App sections in a bottom bar within thumb reach. Hidden while a session is being set up or run. */
function AppTabs({ seasonId }: { seasonId?: string }) {
  const { pathname } = useLocation();
  if (!seasonId || pathname.startsWith('/session/')) return null;
  const base = `/s/${seasonId}`;
  const more = ['/more', '/rules', '/review', '/audit', '/data'].some((x) => pathname.endsWith(x)) || pathname === '/data';
  const tab = (to: string, label: string, active: boolean) => (
    <Link to={to} aria-current={active ? 'page' : undefined}>
      <span className="mark" />
      {label}
    </Link>
  );
  return (
    <nav className="tabbar" aria-label="Sections">
      {tab(base, 'Home', pathname === base)}
      {tab(`${base}/standings`, 'Standings', pathname.endsWith('/standings'))}
      {tab(`${base}/players`, 'Players', pathname.includes('/players'))}
      {tab(`${base}/more`, 'More', more)}
    </nav>
  );
}

function MorePage() {
  const { seasonId } = useParams();
  const { info } = useLeague();
  const nav = useNavigate();
  const base = `/s/${seasonId}`;
  return (
    <div className="wrap">
      <h1>More</h1>
      <div className="menu" style={{ marginTop: 16 }}>
        <Link to={`${base}/rules`}>
          <strong>Rules</strong>
          <span>How matches are picked and how the standings work</span>
        </Link>
        <Link to={`${base}/review`}>
          <strong>Fairness review</strong>
          <span>Who played how much, waits and repeat partners</span>
        </Link>
        {info.role === 'organizer' && (
          <Link to={`${base}/audit`}>
            <strong>History and corrections</strong>
            <span>Everything that was recorded, fix a score or a time, download files</span>
          </Link>
        )}
        {LOCAL && (
          <Link to={`${base}/data`}>
            <strong>Your data</strong>
            <span>Where it is saved, account backup, start over</span>
          </Link>
        )}
      </div>
      <h2>Appearance</h2>
      <ThemeToggle />
      {!LOCAL && (
        <>
          <h2>Account</h2>
          <button
            className="btn ghost"
            onClick={async () => {
              await auth.signOut().catch(() => {});
              nav('/login');
              window.location.reload();
            }}
          >
            Sign out
          </button>
        </>
      )}
    </div>
  );
}

function Home() {
  const { info } = useLeague();
  const first = info.seasons[0];
  if (!first) return <NoSeason />;
  return <Navigate to={`/s/${first.id}`} replace />;
}

function NoSeason() {
  const { info, reload } = useLeague();
  const { busy, run } = useAction();
  const [name, setName] = useState('Pilot Season 1');
  const nav = useNavigate();
  return (
    <div className="wrap">
      <div className="card">
        <h1>No season yet</h1>
        {info.role === 'organizer' ? (
          <>
            <label className="field">
              Season name
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await api.post<{ id: string }>(`/api/leagues/${info.league.id}/seasons`, { name });
                  reload();
                  nav(`/s/${r.id}`);
                })
              }
            >
              Create season
            </button>
          </>
        ) : (
          <p>An organizer has not created a season yet.</p>
        )}
      </div>
    </div>
  );
}

function SessionRoute({ page }: { page: 'setup' | 'live' }) {
  const { id } = useParams();
  return page === 'setup' ? <SetupPage sessionId={id!} /> : <LivePage sessionId={id!} />;
}

function Authed() {
  const [me, setMe] = useState<Me | null | 'anon'>(null);
  useEffect(() => {
    api
      .get<Me>('/api/me')
      .then(setMe)
      .catch(() => setMe('anon'));
    const h = () => setMe('anon');
    window.addEventListener('mmc:unauthenticated', h);
    return () => window.removeEventListener('mmc:unauthenticated', h);
  }, []);
  if (me === null) return <div className="wrap"><Loading /></div>;
  if (me === 'anon') return <Navigate to="/login" replace />;
  return (
    <Shell me={me}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/s/:seasonId" element={<SeasonPage />} />
        <Route path="/s/:seasonId/standings" element={<StandingsPage />} />
        <Route path="/s/:seasonId/rules" element={<RulesPage />} />
        <Route path="/s/:seasonId/players" element={<PlayersPage />} />
        <Route path="/s/:seasonId/players/:playerId" element={<PlayerHistoryPage />} />
        <Route path="/s/:seasonId/review" element={<ReviewPage />} />
        <Route path="/s/:seasonId/audit" element={<AuditPage />} />
        <Route path="/session/:id/setup" element={<SessionRoute page="setup" />} />
        <Route path="/session/:id/live" element={<SessionRoute page="live" />} />
        <Route path="/s/:seasonId/data" element={<DataPage />} />
        <Route path="/s/:seasonId/more" element={<MorePage />} />
        <Route path="/data" element={<DataPage />} />
        <Route path="*" element={<div className="wrap"><div className="card">Page not found. <Link to="/">Go home</Link></div></div>} />
      </Routes>
    </Shell>
  );
}

const ROUTE_KEY = 'mmc-league-last-screen';
/** Personal mode keeps its route in memory; remember it so a refresh or relaunch returns to the same screen. */
function lastScreen(): string {
  try {
    const p = localStorage.getItem(ROUTE_KEY);
    return p && p.startsWith('/') && p !== '/data' ? p : '/';
  } catch {
    return '/';
  }
}
function RememberScreen() {
  const loc = useLocation();
  useEffect(() => {
    try {
      localStorage.setItem(ROUTE_KEY, loc.pathname);
    } catch {
      /* storage unavailable */
    }
  }, [loc.pathname]);
  return null;
}

function App() {
  if (LOCAL)
    return (
      <MemoryRouter initialEntries={[lastScreen()]}>
        <ToastProvider>
          <LocalGate>
            <RememberScreen />
            <Authed />
          </LocalGate>
        </ToastProvider>
      </MemoryRouter>
    );
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/public/:token" element={<PublicPage />} />
          <Route path="/*" element={<Authed />} />
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  );
}

applyTheme(currentTheme(), false);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
