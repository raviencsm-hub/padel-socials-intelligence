import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Loading, useAction, useToast } from '../ui';
import { saveFile } from '../local/files';
import { AccountCard } from './Account';
import { DemoCleanup } from './Cleanup';
import { HAS_PRACTICE, PRACTICE } from '../mode';

type Backend = typeof import('../local/backend');
const load = () => import('../local/backend');

const STORAGE_LABEL: Record<string, string> = {
  account: 'Saved privately to your Claude account. It is there on any device where you open this page.',
  browser: 'Saved on this device, in this browser. Sign in below to also back it up to your account, or use “Download backup”.',
  memory: 'Not saved: storage is unavailable here. Download a backup before closing.',
};

/** First run: choose the demo or an empty league. Shows the app once a league exists. */
export function LocalGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<'loading' | 'welcome' | 'demo-found' | 'ready'>('loading');
  const [storage, setStorage] = useState('memory');
  useEffect(() => {
    void load().then(async (b) => {
      const r = await b.initLocal();
      setStorage(r.storage);
      // The live app never runs on demo data silently: say so first, and offer to remove it.
      setPhase(!r.hasLeague ? 'welcome' : !PRACTICE && b.demoScan()?.clean === false ? 'demo-found' : 'ready');
    });
  }, []);
  if (phase === 'loading') return <div className="wrap"><Loading what="Opening your league" /></div>;
  if (phase === 'welcome') return <Welcome storage={storage} onDone={() => setPhase('ready')} />;
  if (phase === 'demo-found')
    return (
      <div className="wrap" style={{ maxWidth: 560, paddingTop: 24 }}>
        <div className="card stack">
          <DemoCleanup onDone={() => window.location.reload()} onCancel={() => setPhase('ready')} />
        </div>
      </div>
    );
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
  if (PRACTICE)
    return (
      <div className="wrap" style={{ maxWidth: 560, paddingTop: 24 }}>
        <div className="card stack">
          <div className="eyebrow">Practice app</div>
          <h1>Try it with example players</h1>
          <p>This is a separate practice copy. It holds 26 example players and three example Mondays, with a clock you can move forward. Nothing here touches your real league, and nothing is sent to your account.</p>
          <button className="btn primary block" disabled={!!busy} onClick={() => run((b) => b.openPractice((m) => setBusy(m)), 'demo')}>
            {busy ?? 'Open the practice season'}
          </button>
          <a className="btn ghost block" href="../">
            Go to the live app
          </a>
        </div>
      </div>
    );
  return (
    <div className="wrap" style={{ maxWidth: 560, paddingTop: 24 }}>
      <div className="card">
        <h1>Ready for game day</h1>
        <p>Run your padel socials from your phone: check-ins, fair next-match suggestions, full-set results and standings.</p>
        <p className="muted" style={{ fontSize: '0.9rem' }}>{STORAGE_LABEL[storage]}</p>
      </div>
      <div className="card stack">
        <h2 style={{ marginTop: 0 }}>Start your league</h2>
        <p>An empty league on the real clock. You add your players and sessions; nothing is filled in for you.</p>
        <label className="field">
          League name
          <input id="league-name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          className="btn primary block"
          disabled={!!busy || !name.trim()}
          onClick={() =>
            run(async (b) => {
              const st = b.emptyState(name.trim(), 'real');
              b.newSeason(st, 'Season 1', { confirmed: true });
              await b.replaceState(st);
            }, 'mine')
          }
        >
          {busy === 'mine' ? 'Creating…' : 'Start my league'}
        </button>
      </div>
      <AccountCard hasLeague={false} onRestored={onDone} />
      <RestoreCard onDone={onDone} />
      {HAS_PRACTICE && (
        <p className="muted" style={{ textAlign: 'center' }}>
          Want to try things out first? <a href="practice/">Open the practice app</a>. It uses example players and is kept apart from your league.
        </p>
      )}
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

/** Live app: confirms there is no demo data on this device, or offers to remove it. Practice app: rebuild the demo. */
function DemoDataCard() {
  const { busy, run } = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  if (PRACTICE)
    return (
      <div className="card stack">
        <h3>Practice data</h3>
        <p className="muted">This practice app holds example data only. It is stored apart from your real league and is never sent to your account.</p>
        <button className="btn" disabled={busy} onClick={() => run(async () => { await (await load()).openPractice(setMsg); window.location.reload(); })}>
          {busy ? (msg ?? 'Rebuilding…') : 'Rebuild the practice season'}
        </button>
        <a className="btn ghost" href="../">
          Go to the live app
        </a>
      </div>
    );
  return (
    <div className="card stack" id="demo-check">
      <DemoCleanup onDone={() => window.location.reload()} />
      {HAS_PRACTICE && (
        <p className="muted">
          To try things with example players, use the separate <a href="practice/">practice app</a>.
        </p>
      )}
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
      {!PRACTICE && <AccountCard hasLeague onRestored={() => window.location.reload()} />}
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
      <DemoDataCard />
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
