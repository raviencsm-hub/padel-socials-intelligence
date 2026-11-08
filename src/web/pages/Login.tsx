import { useState } from 'react';
import { useNavigate } from 'react-router';
import { auth } from '../api';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  return (
    <div className="wrap" style={{ maxWidth: 440, paddingTop: 48 }}>
      <div className="card">
        <h1>Monday Morning Crew</h1>
        <p className="muted">ProSmash padel league manager — organizer sign-in</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await auth.signIn(email.trim(), password);
              nav('/');
              window.location.reload();
            } catch (err) {
              setError((err as Error).message === 'Invalid email or password' ? 'Email or password is incorrect.' : (err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="field">
            Email
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="field">
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {error && <div className="banner bad" role="alert">{error}</div>}
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="muted" style={{ fontSize: '0.85rem' }}>Accounts are created by an administrator. There is no public sign-up.</p>
      </div>
    </div>
  );
}
