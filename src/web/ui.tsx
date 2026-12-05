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

/**
 * True once `id` has been on screen for `ms`. Used for a button that appears where another one just was
 * (Reserve turns into Start): the second tap of a double tap must not trigger it.
 */
export function useSettled(id: string | null | undefined, ms = 900): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    const t = window.setTimeout(() => setSettled(id), ms);
    return () => window.clearTimeout(t);
  }, [id, ms]);
  return !!id && settled === id;
}

// ------------------------------------------------------------- toasts
export type ToastKind = 'ok' | 'refused' | 'error';
const ToastCtx = createContext<(msg: string, kind?: ToastKind) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; kind: ToastKind } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((msg: string, kind: ToastKind = 'ok') => {
    setToast({ msg, kind });
    window.clearTimeout(timer.current);
    // A refusal or a fault stays long enough to be read courtside; a confirmation clears quickly. Tap dismisses any of them.
    timer.current = window.setTimeout(() => setToast(null), kind === 'ok' ? 3500 : 10000);
  }, []);
  // The message never blocks a control underneath it: taps pass through, and any tap anywhere dismisses it.
  useEffect(() => {
    if (!toast) return;
    const dismiss = () => setToast(null);
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [toast]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast ${toast.kind === 'ok' ? '' : toast.kind}`} data-kind={toast.kind} role={toast.kind === 'ok' ? 'status' : 'alert'} aria-live={toast.kind === 'ok' ? 'polite' : 'assertive'}>
          {toast.kind !== 'ok' && <strong className="toast-label">{toast.kind === 'refused' ? 'Not done' : 'Problem'}</strong>}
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
        // A refusal (the app said no, with a reason) and a fault (something broke) must not look alike.
        const err = e as ApiError;
        const fault = !(e instanceof ApiError) || err.status >= 500;
        const prefix = fault ? 'Something went wrong. ' : err.code === 'availability_changed' ? 'This changed while you were looking. ' : '';
        toast(prefix + (err.message ?? 'Please try again.'), fault ? 'error' : 'refused');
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
          <button className="btn small ghost" onClick={onClose}>
            Close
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
      {error.message} {retry && <button className="btn small" onClick={retry}>Try again</button>}
    </div>
  );
}

// Status is carried by words and a shape, never by colour alone.
const STATUS: Record<string, [string, string]> = {
  ready: ['', 'Ready'],
  reserved: ['info', 'Reserved'],
  playing: ['info', 'Playing'],
  resting: ['neutral', 'Resting'],
  left: ['neutral', 'Left'],
  absent: ['neutral', 'Not here'],
};
export function StatusPill({ status, label }: { status: string; label?: string }) {
  const [cls, text] = STATUS[status] ?? ['neutral', status];
  return <span className={`pill ${cls}`}>{label ?? text}</span>;
}

export function SessionStatus({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    draft: ['neutral', 'Not set up yet'],
    ready: ['info', 'Ready to go live'],
    live: ['live', 'Live now'],
    closed: ['neutral', 'Finished'],
    reopened: ['warn', 'Open for corrections'],
  };
  const [cls, text] = map[status] ?? ['neutral', status];
  return <span className={`pill ${cls}`}>{text}</span>;
}

export const fmtBalance = (b: number) => (b < -0.05 ? `${Math.abs(b).toFixed(1)} sets behind` : b > 0.05 ? `${b.toFixed(1)} sets ahead` : 'level');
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
      className={`${className}${armed ? ' armed' : ''}`}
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

/** The screen's one primary action, fixed at the bottom within thumb reach, with a summary of the current choice. */
export function ActionBar({ title, detail, children, tabs = true }: { title?: ReactNode; detail?: ReactNode; children: ReactNode; tabs?: boolean }) {
  return (
    <div className={`actionbar${tabs ? '' : ' no-tabs'}`} role="region" aria-label="Next step">
      <div className="inner">
        {(title || detail) && (
          <div className="summary">
            {title && <strong>{title}</strong>}
            {detail && <span>{detail}</span>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------- theme
const THEME_KEY = 'mmc-league-theme';
export type Theme = 'light' | 'dark';
/** Light is the default (readable courtside in daylight); the person's choice is remembered. */
export function currentTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* storage unavailable */
  }
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' ? 'dark' : 'light';
}
export function applyTheme(t: Theme, remember = true) {
  document.documentElement.setAttribute('data-theme', t);
  if (remember)
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      /* storage unavailable */
    }
}
export function ThemeToggle() {
  const [t, setT] = useState<Theme>(currentTheme());
  const next: Theme = t === 'light' ? 'dark' : 'light';
  return (
    <button
      className="btn small ghost"
      aria-pressed={t === 'dark'}
      onClick={() => {
        applyTheme(next);
        setT(next);
      }}
    >
      {t === 'light' ? 'Dark mode' : 'Light mode'}
    </button>
  );
}

/** Tick the courts you actually have today, by their real numbers. */
export function CourtPicker({ value, onChange, disabled, id }: { value: number[]; onChange: (v: number[]) => void; disabled?: boolean; id: string }) {
  return (
    <fieldset className="courts-pick" disabled={disabled}>
      <legend>Courts you have</legend>
      <div className="seg">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value.includes(n);
          return (
            <button key={n} id={`${id}-${n}`} type="button" role="checkbox" aria-checked={on} aria-label={`Court ${n}`} className={on ? 'on' : ''} onClick={() => onChange(on ? value.filter((x) => x !== n) : [...value, n].sort((a, b) => a - b))}>
              {on ? '✓ ' : ''}
              {n}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
