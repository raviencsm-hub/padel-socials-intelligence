import { useEffect, useState } from 'react';
import * as account from '../local/account';
import type { ConnectResult, Copy } from '../local/account';
import { ConfirmButton, useToast } from '../ui';

const loadBackend = () => import('../local/backend');
const when = (t: number) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(t));

function useAccountStatus() {
  const [s, setS] = useState(account.status());
  useEffect(() => {
    const off = account.onStatus(() => setS(account.status()));
    return () => void off();
  }, []);
  return s;
}

type Mode = 'signin' | 'create' | 'verify' | 'reset' | 'resetcode';
type Session = Extract<ConnectResult, { ok: true }>['session'];

/**
 * Account backup card. `hasLeague` false = first-run screen: signing in only restores.
 * onRestored is called after a copy from the account replaced this device's league.
 */
export function AccountCard({ hasLeague, onRestored }: { hasLeague: boolean; onRestored: () => void }) {
  const [enabled, setEnabled] = useState(false);
  const st = useAccountStatus();
  useEffect(() => {
    void loadBackend().then((b) => setEnabled(b.accountBackupsAvailable()));
  }, []);
  if (!enabled) return null;
  return (
    <div className="card stack">
      <h3>{hasLeague ? 'Back up to your account' : 'Restore from your account'}</h3>
      {st.on ? <SignedIn onRestored={onRestored} /> : <SignedOut hasLeague={hasLeague} onRestored={onRestored} />}
    </div>
  );
}

function SignedOut({ hasLeague, onRestored }: { hasLeague: boolean; onRestored: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ session: Session; existing: Copy } | null>(null);

  const finish = async (r: ConnectResult) => {
    if (!r.ok) {
      if (r.error === 'verify' || r.error === 'unconfirmed') {
        setMode('verify');
        setError(null);
        toast(account.MESSAGES.verify);
        if (r.error === 'unconfirmed') void account.resendSignup(email);
        return;
      }
      setError(account.MESSAGES[r.error]);
      return;
    }
    setError(null);
    if (!hasLeague) {
      if (!r.existing) {
        setError('You are signed in, but there is no league saved in this account yet. Start a league below; it will back up to this account.');
        await account.start(r.session, { saveNow: false });
        return;
      }
      await account.start(r.session, { saveNow: false });
      await (await loadBackend()).restoreFromAccount(r.existing.data);
      toast('League restored from your account.');
      onRestored();
      return;
    }
    if (r.existing) setPending({ session: r.session, existing: r.existing }); // let the organizer choose which copy wins
    else {
      await account.start(r.session, { saveNow: true });
      toast('Signed in. This league is now backed up to your account.');
    }
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || account.MESSAGES.server);
    } finally {
      setBusy(false);
    }
  };

  if (pending)
    return (
      <div className="stack">
        <div className="banner warn">
          This account already holds a league: <strong>{pending.existing.summary ?? 'saved copy'}</strong>, saved {when(pending.existing.updatedAt)}. Choose which one to keep.
        </div>
        <button
          className="btn primary block"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await account.start(pending.session, { saveNow: true });
              setPending(null);
              toast('This device’s league is now the copy in your account.');
            })
          }
        >
          Keep this device’s league (replace the account copy)
        </button>
        <ConfirmButton
          className="btn block"
          disabled={busy}
          label="Use the account copy on this device"
          confirmLabel="Tap again: this replaces the league on this device"
          onConfirm={() =>
            void run(async () => {
              await account.start(pending.session, { saveNow: false });
              await (await loadBackend()).restoreFromAccount(pending.existing.data);
              setPending(null);
              toast('League restored from your account.');
              onRestored();
            })
          }
        />
        <button className="btn ghost" disabled={busy} onClick={() => setPending(null)}>
          Cancel
        </button>
      </div>
    );

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (mode === 'signin') await finish(await account.connect(email, password));
          else if (mode === 'create') await finish(await account.connect(email, password, { create: true }));
          else if (mode === 'verify') await finish(code.trim() ? await account.verifySignup(email, code) : await account.connect(email, password));
          else if (mode === 'reset') {
            const r = await account.sendReset(email);
            if (r.ok) {
              setMode('resetcode');
              setError(null);
              toast('If that email has an account, a code is on its way.');
            } else setError(account.MESSAGES[r.error ?? 'server']);
          } else await finish(await account.resetWithCode(email, code, password));
        });
      }}
    >
      <p className="muted">
        {hasLeague
          ? 'Optional. Create an account (or sign in) and every change is also saved to it, so a new or wiped phone gets the league back.'
          : 'Already backed up a league? Sign in to bring it to this device.'}
      </p>
      <label className="field">
        Email
        <input id="acct-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      {(mode === 'signin' || mode === 'create' || mode === 'resetcode') && (
        <label className="field">
          {mode === 'resetcode' ? 'New password' : 'Password'}
          <input id="acct-password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
        </label>
      )}
      {mode === 'verify' && (
        <div className="banner info">
          We sent a confirmation email to <strong>{email}</strong>. If it has a <strong>link</strong>, tap it, then come back here and press “I confirmed — sign in”. If it has a <strong>code</strong>, enter it below.
        </div>
      )}
      {(mode === 'verify' || mode === 'resetcode') && (
        <label className="field">
          {mode === 'verify' ? 'Code from the email (if it has one)' : 'Code from the email'}
          <input id="acct-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required={mode === 'resetcode'} />
        </label>
      )}
      {error && <div className="banner bad" role="alert">{error}</div>}
      <button className="btn primary block" type="submit" disabled={busy}>
        {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : mode === 'create' ? 'Create account' : mode === 'verify' ? (code.trim() ? 'Confirm code' : 'I confirmed — sign in') : mode === 'reset' ? 'Email me a reset code' : 'Set new password and sign in'}
      </button>
      <div className="row">
        {mode !== 'signin' && <button type="button" className="btn small ghost" onClick={() => { setMode('signin'); setError(null); }}>Sign in instead</button>}
        {mode === 'signin' && <button type="button" className="btn small ghost" onClick={() => { setMode('create'); setError(null); }}>Create an account</button>}
        {mode === 'signin' && <button type="button" className="btn small ghost" onClick={() => { setMode('reset'); setError(null); }}>Forgot password</button>}
        {mode === 'verify' && <button type="button" className="btn small ghost" disabled={busy} onClick={() => void account.resendSignup(email).then((r) => toast(r.ok ? 'A new code was sent.' : account.MESSAGES[r.error ?? 'server'], r.ok ? 'ok' : 'error'))}>Send a new code</button>}
      </div>
    </form>
  );
}

function SignedIn({ onRestored }: { onRestored: () => void }) {
  const st = useAccountStatus();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [versions, setVersions] = useState<{ id: number; date: number; summary: string | null }[] | null>(null);
  if (!st.on) return null;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const m = (e as Error).message as keyof typeof account.MESSAGES;
      toast(account.MESSAGES[m] ?? (e as Error).message ?? account.MESSAGES.server, 'error');
    } finally {
      setBusy(false);
    }
  };
  const restore = (id?: number) =>
    run(async () => {
      const data = await account.fetchCopy(id);
      await (await loadBackend()).restoreFromAccount(data);
      toast('League restored from your account.');
      onRestored();
    });
  return (
    <div className="stack">
      <p>
        Signed in as <strong>{st.email}</strong>
      </p>
      {st.error ? (
        <div className={`banner ${st.error === 'offline' ? 'warn' : 'bad'}`} role="alert">
          {account.MESSAGES[st.error]}
        </div>
      ) : (
        <p>
          <span className={`pill ${st.waiting ? 'warn' : 'ok'}`}>{st.waiting ? 'Saving…' : 'Backed up'}</span> {st.lastOk ? `Last saved ${when(st.lastOk)}.` : ''}
        </p>
      )}
      <div className="row">
        {st.error === 'other' ? (
          <ConfirmButton className="btn primary" disabled={busy} label="Use this device from now on" confirmLabel="Tap again: this replaces the account copy" onConfirm={() => void run(() => account.save({ take: true }))} />
        ) : (
          <button className="btn" disabled={busy} onClick={() => run(() => account.save())}>
            Back up now
          </button>
        )}
        <button className="btn" disabled={busy} onClick={() => run(async () => setVersions(await account.versions()))}>
          Restore from account…
        </button>
        <button className="btn ghost" disabled={busy} onClick={() => { account.signOut(); toast('Signed out. The league stays on this device.'); }}>
          Sign out
        </button>
      </div>
      {versions && (
        <div className="stack">
          <p className="muted">Restoring replaces the league on this device. Copies are kept about once an hour while you make changes.</p>
          {versions.length === 0 && <p>No saved copies yet.</p>}
          <ul className="list">
            {versions.map((v, i) => (
              <li key={v.id}>
                <span className="who">
                  <strong>{when(v.date)}{i === 0 ? ' (latest kept copy)' : ''}</strong>
                  <small>{v.summary}</small>
                </span>
                <ConfirmButton className="btn small" disabled={busy} label="Restore" confirmLabel="Tap again to replace" onConfirm={() => void restore(v.id)} />
              </li>
            ))}
          </ul>
          <button className="btn small ghost" onClick={() => setVersions(null)}>Close</button>
        </div>
      )}
      <details>
        <summary>Remove my league from the account</summary>
        <p className="muted">Deletes the saved copies from your account. The league on this device and your sign-in are not touched.</p>
        <ConfirmButton
          disabled={busy}
          label="Delete account copies"
          confirmLabel="Tap again to delete the copies"
          onConfirm={() =>
            void run(async () => {
              await account.deleteCopies();
              account.signOut();
              toast('Account copies deleted and signed out.');
            })
          }
        />
      </details>
    </div>
  );
}
