import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Loading, useAction, useToast } from '../ui';
import { saveFile } from '../local/files';
import { AccountCard } from './Account';

type Backend = typeof import('../local/backend');
const load = () => import('../local/backend');

const STORAGE_LABEL: Record<string, string> = {
  account: 'Saved privately to your Claude account. It is there on any device where you open this page.',
  browser: 'Saved on this device, in this browser. Sign in below to also back it up to your account, or use “Download backup”.',
  memory: 'Not saved: storage is unavailable here. Download a backup before closing.',
};

/** First run: choose the demo or an empty league. Shows the app once a league exists. */
export function LocalGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<'loading' | 'welcome' | 'ready'>('loading');
  const [storage, setStorage] = useState('memory');
  useEffect(() => {
    void load().then(async (b) => {
      const r = await b.initLocal();
      setStorage(r.storage);
      setPhase(r.hasLeague ? 'ready' : 'welcome');
    });
  }, []);
  if (phase === 'loading') return <div className="wrap"><Loading what="Opening your league" /></div>;
  if (phase === 'welcome') return <Welcome storage={storage} onDone={() => setPhase('ready')} />;
  return <SaveBar>{children}</SaveBar>;
}

function SaveBar({ children }: { children: ReactNode }) {
  const [s, setS] = useState<{ saving: boolean; error: string | null; kind: string } | null>(null);
  useEffect(() => {
    let off = () => {};
    void load().then((b) => (off = b.onSaveStatus(setS)));
    return () => off();
  }, []);
  return (
    <>
      {children}
      {s?.error && (
        <div className="banner bad" role="alert" style={{ position: 'fixed', left: 16, right: 16, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', zIndex: 40 }}>
          Your last change could not be saved ({s.error}). It stays on this screen; download a backup from “Your data”.
        </div>
      )}
    </>
  );
}

function Welcome({ storage, onDone }: { storage: string; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState('Monday Morning Crew');
  const toast = useToast();
  const run = async (fn: (b: Backend) => Promise<void>, label: string) => {
    setBusy(label);
    try {
      await fn(await load());
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(null);
    }
  };
  return (
    <div className="wrap" style={{ maxWidth: 560, paddingTop: 24 }}>
      <div className="card">
        <h1>Monday Morning Crew</h1>
        <p>Run a four-Monday rotating-partner padel league from your phone: check-ins, fair next-match suggestions, full-set results and standings.</p>
        <p className="muted" style={{ fontSize: '0.9rem' }}>{STORAGE_LABEL[storage]}</p>
      </div>
      <div className="card stack">
        <h2 style={{ marginTop: 0 }}>Try it with a demo season</h2>
        <p>26 example players and three Mondays already played. Monday 4 is ready for you to run live on a demo clock you can move forward.</p>
        <button className="btn primary block" disabled={!!busy} onClick={() => run((b) => import('../local/demo').then((d) => d.buildDemo((m) => setBusy(m))), 'demo')}>
          {busy && busy !== 'mine' ? busy : 'Open the demo season'}
        </button>
      </div>
      <div className="card stack">
        <h2 style={{ marginTop: 0 }}>Start my own league</h2>
        <p>Empty league on the real clock. You add your players and Mondays.</p>
        <label className="field">
          League name
          <input id="league-name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          className="btn block"
          disabled={!!busy || !name.trim()}
          onClick={() =>
            run(async (b) => {
              const st = b.emptyState(name.trim(), 'real');
              const season = b.newSeason(st, 'Season 1', { confirmed: true });
              void season;
              await b.replaceState(st);
            }, 'mine')
          }
        >
          {busy === 'mine' ? 'Creating…' : 'Start my league'}
        </button>
      </div>
      <AccountCard hasLeague={false} onRestored={onDone} />
      <RestoreCard onDone={onDone} />
    </div>
  );
}

function RestoreCard({ onDone }: { onDone: () => void }) {
  const { busy, run } = useAction();
  return (
    <div className="card stack">
      <h3>Restore a backup</h3>
      <p className="muted">Choose a backup file you downloaded earlier. It replaces what is here.</p>
      <input
        id="restore-file"
        type="file"
        accept="application/json,.json"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          void run(async () => {
            const b = await load();
            await b.importBackup(await f.text());
            onDone();
          }, 'Backup restored.');
        }}
      />
    </div>
  );
}

/** Real league only: try things in the demo season without touching the real league. */
function PracticeCard() {
  const [demo, setDemo] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { busy, run } = useAction();
  useEffect(() => {
    void load().then((b) => setDemo(b.isDemo()));
  }, []);
  if (demo !== false) return null;
  return (
    <div className="card stack">
      <h3>Practice with the demo</h3>
      <p className="muted">Opens a demo season with example players and a clock you can move forward. Your league is set aside on this device and comes back, unchanged, when you leave the demo.</p>
      <button
        className="btn"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const b = await load();
            await b.openPractice(setMsg);
            window.location.reload();
          })
        }
      >
        {busy ? (msg ?? 'Opening…') : 'Open the demo'}
      </button>
    </div>
  );
}

export function DataPage() {
  const [kind, setKind] = useState('memory');
  const [confirm, setConfirm] = useState(false);
  const { busy, run } = useAction();
  const nav = useNavigate();
  useEffect(() => {
    void load().then((b) => setKind(b.storageKind()));
  }, []);
  return (
    <div className="wrap">
      <button className="btn quiet" onClick={() => nav(-1)}>
        Back
      </button>
      <h1>Your data</h1>
      <div className="card">
        <h3>Where it is saved</h3>
        <p>{STORAGE_LABEL[kind]}</p>
        <p className="muted" style={{ fontSize: '0.9rem' }}>Only you can open it. Changes save as you go.</p>
      </div>
      <AccountCard hasLeague onRestored={() => window.location.reload()} />
      <div className="card stack">
        <h3>Backup</h3>
        <p className="muted">A single file with everything: players, Mondays, every check-in, match and correction.</p>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const b = await load();
              const day = new Date().toISOString().slice(0, 10);
              const r = await saveFile(`mmc-league-backup-${day}.json`, b.exportBackup(), 'application/json');
              if (r === 'declined') throw new Error('Download cancelled.');
            }, 'Backup downloaded.')
          }
        >
          Download backup
        </button>
      </div>
      <RestoreCard onDone={() => window.location.reload()} />
      <PracticeCard />
      <div className="card stack">
        <h3>Start over</h3>
        <p className="muted">Deletes this league from storage and returns to the start screen. Download a backup first if you may want it back.</p>
        {!confirm ? (
          <button className="btn danger" onClick={() => setConfirm(true)}>Delete this league…</button>
        ) : (
          <div className="row">
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const b = await load();
                  await b.resetAll();
                  window.location.reload();
                })
              }
            >
              Yes, delete everything
            </button>
            <button className="btn ghost" onClick={() => setConfirm(false)}>Keep it</button>
          </div>
        )}
      </div>
    </div>
  );
}
