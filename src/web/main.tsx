import { StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, MemoryRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { LOCAL } from './mode';
import { LocalGate, DataPage } from './pages/Personal';
import './styles.css';
import { api, auth } from './api';
import { ErrorBox, Loading, ToastProvider, useAction, useApi } from './ui';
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
  if (info.league.clockMode !== 'demo') return null;
  const adv = (m: number) =>
    run(async () => {
      await api.post(`/api/leagues/${info.league.id}/clock`, { advanceMinutes: m });
      reload();
      window.dispatchEvent(new Event('mmc:clock'));
    });
  return (
    <div className="demo-bar" role="note">
      <strong>DEMO CLOCK</strong>
      <span className="mono">
        {fmtDate(info.league.now, info.league.timezone)} {fmtClock(info.league.now, info.league.timezone)}
      </span>
      <span className="muted">Simulated time for demonstration; not a real session.</span>
      {info.role === 'organizer' && (
        <span className="row" style={{ gap: 4 }}>
          {[1, 5, 15, 45].map((m) => (
            <button key={m} className="btn small" disabled={busy} onClick={() => adv(m)}>
              +{m} min
            </button>
          ))}
        </span>
      )}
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
        <Link to="/">{data.league.name}</Link>
        <div className="right">
          {!LOCAL && <span className="pill neutral" title="Your role">{data.role === 'organizer' ? 'Organizer' : 'Read-only'}</span>}
          {LOCAL ? <Link to="/data" className="pill neutral" style={{ textDecoration: 'none' }}>Your data</Link> : <button
            className="btn small"
            onClick={async () => {
              await auth.signOut().catch(() => {});
              nav('/login');
              window.location.reload();
            }}
          >
            Sign out
          </button>}
        </div>
      </header>
      <DemoBar info={data} reload={reload} />
      {children}
    </LeagueCtx.Provider>
  );
}

export function SeasonNav({ seasonId }: { seasonId: string }) {
  const links: [string, string][] = [
    ['', 'Overview'],
    ['/standings', 'Standings'],
    ['/players', 'Players'],
    ['/rules', 'Rules'],
    ['/review', 'Fairness review'],
    ['/audit', 'Audit & corrections'],
  ];
  if (LOCAL) links.push(['/data', 'Your data']);
  return (
    <nav className="nav" aria-label="Season">
      {links.map(([p, l]) => (
        <NavLink key={p} end to={`/s/${seasonId}${p}`} className={({ isActive }) => (isActive ? 'active' : '')}>
          {l}
        </NavLink>
      ))}
    </nav>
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
