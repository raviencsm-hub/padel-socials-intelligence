import { useEffect, useState } from 'react';
import type { DemoScan } from '../local/cleanup';
import { saveFile } from '../local/files';
import { useAction } from '../ui';

const load = () => import('../local/backend');
const list = (xs: { name?: string; label?: string }[], max = 12) => {
  const names = xs.map((x) => x.name ?? x.label ?? '');
  return names.length > max ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', ');
};

/**
 * Shows exactly what counts as demo data on this device and what is yours, then removes the demo part.
 * Order of work: download a backup file, keep a second copy on the device, and only then remove.
 */
export function DemoCleanup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [scan, setScan] = useState<DemoScan | null | undefined>(undefined);
  const [parked, setParked] = useState(false);
  const [agree, setAgree] = useState(false);
  const { busy, run } = useAction();
  useEffect(() => {
    void load().then((b) => {
      setScan(b.demoScan());
      setParked(b.hasParkedLeague());
    });
  }, []);
  if (scan === undefined) return <p className="muted">Checking this device…</p>;
  if (scan === null || scan.clean)
    return (
      <>
        <h2 style={{ marginTop: 0 }}>No demo data here</h2>
        <p>
          Everything on this device is yours: {scan ? scan.genuinePlayers.length : 0} {scan?.genuinePlayers.length === 1 ? 'player' : 'players'} and {scan ? scan.genuineSessions.length : 0}{' '}
          {scan?.genuineSessions.length === 1 ? 'session' : 'sessions'}.
        </p>
        {onCancel && (
          <button className="btn" onClick={onCancel}>
            Close
          </button>
        )}
      </>
    );
  const needsAgree = scan.practiceSessions.length > 0;
  return (
    <>
      <h2 style={{ marginTop: 0 }}>Demo data found on this device</h2>
      <p>The live app is for your real league only. Here is what would happen.</p>
      <ul className="plain">
        <li>
          <strong>Removed:</strong> {scan.demoPlayers.length - scan.ambiguous.length} example {scan.demoPlayers.length === 1 ? 'player' : 'players'}
          {scan.demoSessions.length > 0 && `, ${scan.demoSessions.length} example ${scan.demoSessions.length === 1 ? 'session' : 'sessions'} with their matches, results and standings`}.
        </li>
        <li>
          <strong>Kept:</strong>{' '}
          {parked
            ? 'your own league, exactly as you left it before opening the demo'
            : scan.genuinePlayers.length
              ? `${scan.genuinePlayers.length} ${scan.genuinePlayers.length === 1 ? 'player' : 'players'} you added: ${list(scan.genuinePlayers)}`
              : 'you have not added any players of your own yet, so you start with an empty league'}
          {scan.genuineSessions.length > 0 && `, and ${scan.genuineSessions.length} of your own sessions with all their results`}.
        </li>
        {scan.practiceSessions.length > 0 && (
          <li>
            <strong>Not carried over:</strong> {scan.practiceSessions.length} {scan.practiceSessions.length === 1 ? 'session' : 'sessions'} you made inside the demo ({list(scan.practiceSessions)}). They ran on the demo clock with example players, so they are not real results. They stay in the backup file.
          </li>
        )}
        {scan.ambiguous.length > 0 && (
          <li>
            <strong>Left alone, for you to decide:</strong> {list(scan.ambiguous)}. These look like example players but appear in your real sessions.
          </li>
        )}
      </ul>
      <p className="muted">A backup file is downloaded first, and a second copy of everything is kept on this device. Nothing else is changed.</p>
      {needsAgree && (
        <label className="check">
          <input id="cleanup-agree" type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I understand the sessions made inside the demo are not carried over.</span>
        </label>
      )}
      <div className="row">
        <button
          className="btn primary"
          style={{ flex: 1 }}
          disabled={busy || (needsAgree && !agree)}
          onClick={() =>
            run(async () => {
              const b = await load();
              const day = new Date().toISOString().slice(0, 10);
              await saveFile(`mmc-before-demo-cleanup-${day}.json`, b.exportBackup(), 'application/json').catch(() => 'declined');
              await b.cleanDemoData(); // refuses to run unless the on-device safety copy was written
              onDone();
            }, 'Demo data removed. Your players are kept.')
          }
        >
          Back up, then remove demo data
        </button>
        {onCancel && (
          <button className="btn ghost" onClick={onCancel}>
            Not now
          </button>
        )}
      </div>
    </>
  );
}
