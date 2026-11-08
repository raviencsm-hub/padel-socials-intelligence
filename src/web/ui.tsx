import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from './api';
import { fmtClock } from '../shared/time';

// ------------------------------------------------------------- data hook
export function useApi<T>(path: string | null, opts: { poll?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    try {
      const d = await api.get<T>(path);
      if (my === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (my === seq.current) setError(e as ApiError);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    setLoading(true);
    void load();
    if (!opts.poll) return;
    const id = setInterval(() => document.visibilityState === 'visible' && void load(), opts.poll);
    const vis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('online', vis);
    };
  }, [load, opts.poll]);
  return { data, error, loading, reload: load };
}

// ------------------------------------------------------------- toasts
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'error') => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ msg, kind });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), kind === 'error' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast ${toast.kind === 'error' ? 'error' : ''}`} role="status" aria-live="polite" onClick={() => setToast(null)}>
          {toast.msg}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Run an async action with busy state and friendly errors. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string | undefined)): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        const msg = typeof okMsg === 'function' ? okMsg(r) : okMsg;
        const warnings = (r as { warnings?: string[] } | undefined)?.warnings;
        if (warnings?.length) toast([msg, ...warnings].filter(Boolean).join(' '), 'ok');
        else if (msg) toast(msg);
        return r;
      } catch (e) {
        const err = e as ApiError;
        const prefix = err.code === 'availability_changed' ? 'Availability changed — refreshed. ' : '';
        toast(prefix + (err.message ?? 'Something went wrong.'), 'error');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { busy, run };
}

// ------------------------------------------------------------- bits
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn small ghost" onClick={onClose} aria-label="Close">
            ✕ Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return (
    <div className="card row" aria-busy="true">
      <span className="spinner" /> {what}…
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: ApiError | null; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="banner bad" role="alert">
      <strong>Could not load.</strong> {error.message} {retry && <button className="btn small" onClick={retry}>Try again</button>}
    </div>
  );
}

const STATUS: Record<string, [string, string, string]> = {
  ready: ['ok', '●', 'Ready'],
  reserved: ['info', '◆', 'Reserved'],
  playing: ['info', '▶', 'Playing'],
  resting: ['warn', '❚❚', 'Resting'],
  left: ['neutral', '⏏', 'Left'],
  absent: ['neutral', '○', 'Not checked in'],
};
export function StatusPill({ status, label }: { status: string; label?: string }) {
  const [cls, icon, text] = STATUS[status] ?? ['neutral', '•', status];
  return (
    <span className={`pill ${cls}`}>
      <span aria-hidden>{icon}</span> {label ?? text}
    </span>
  );
}

export function SessionStatus({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    draft: ['neutral', 'Draft'],
    ready: ['info', 'Ready to activate'],
    live: ['ok', 'Live'],
    closed: ['neutral', 'Closed'],
    reopened: ['warn', 'Reopened for corrections'],
  };
  const [cls, text] = map[status] ?? ['neutral', status];
  return <span className={`pill ${cls}`}>{text}</span>;
}

export const fmtBalance = (b: number) => (b < -0.05 ? `owed ${Math.abs(b).toFixed(1)}` : b > 0.05 ? `ahead ${b.toFixed(1)}` : 'even');
export const fmtMin = (m: number | null | undefined) => (m === null || m === undefined ? '—' : `${Math.round(m)} min`);
export const fmtPct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`);

export function Clock({ t, tz }: { t: number | null | undefined; tz: string }) {
  return <span className="mono">{fmtClock(t ?? null, tz)}</span>;
}

export function Teams({ teams, players }: { teams: { id: string; name: string }[][] | null; players?: { id: string; name: string }[] }) {
  if (!teams) return <div className="team">{players?.map((p) => p.name).join(', ')}</div>;
  return (
    <div className="teams">
      <div className="team">
        {teams[0][0].name} &amp; {teams[0][1].name}
      </div>
      <div className="vs">vs</div>
      <div className="team">
        {teams[1][0].name} &amp; {teams[1][1].name}
      </div>
    </div>
  );
}

/** Two-step button: the first tap arms it, a second tap within 5 s confirms. Works where confirm() dialogs are blocked. */
export function ConfirmButton({ label, confirmLabel, onConfirm, className = 'btn danger', disabled }: { label: string; confirmLabel: string; onConfirm: () => void; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      className={className}
      disabled={disabled}
      aria-live="polite"
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}
