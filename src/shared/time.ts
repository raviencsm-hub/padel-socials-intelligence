// Timezone helpers (no external dependency). Instants are epoch ms.

function offsetMs(instant: number, timeZone: string): number {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(f.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** Convert a local date (YYYY-MM-DD) and time (HH:MM) in `timeZone` to an instant. */
export function zonedToInstant(date: string, time: string, timeZone: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMs(guess, timeZone);
  t = guess - offsetMs(t, timeZone);
  return t;
}

export function localParts(instant: number, timeZone: string): { date: string; time: string; weekday: string } {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday };
}

export function fmtClock(instant: number | null | undefined, timeZone: string): string {
  if (instant === null || instant === undefined) return '—';
  return localParts(instant, timeZone).time;
}

export function fmtDate(instant: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(instant));
}

/** Mondays: the Monday on/after `fromDate` in the given timezone, then weekly. */
export function nextMondays(fromInstant: number, count: number, timeZone: string, offsetWeeks = 0): string[] {
  const { date } = localParts(fromInstant, timeZone);
  const [y, m, d] = date.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const dow = base.getUTCDay(); // 0 Sun..6 Sat
  const delta = (8 - dow) % 7; // days until Monday (0 if Monday)
  base.setUTCDate(base.getUTCDate() + delta + offsetWeeks * 7);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = new Date(base);
    x.setUTCDate(base.getUTCDate() + i * 7);
    out.push(x.toISOString().slice(0, 10));
  }
  return out;
}
