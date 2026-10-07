/**
 * Business timezone helpers — mirrors python-service `src/timeutil.py`.
 * Source of truth: env `APP_TIMEZONE` (fallback `NEXT_PUBLIC_APP_TIMEZONE`, then Asia/Shanghai).
 */

const DEFAULT_APP_TIMEZONE = 'Asia/Shanghai';

export function getAppTimezoneName(): string {
  const name = (process.env.APP_TIMEZONE || process.env.NEXT_PUBLIC_APP_TIMEZONE || DEFAULT_APP_TIMEZONE)
    .trim();
  return name || DEFAULT_APP_TIMEZONE;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

/** Offset for `timeZone` at `date`, e.g. `+08:00`. */
function offsetForZone(date: Date, timeZone: string): string {
  const tzName =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(date)
      .find((p) => p.type === 'timeZoneName')?.value || 'GMT';
  const m = tzName.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
  if (!m) return '+00:00';
  return `${m[1]}${pad(Number(m[2]))}:${pad(Number(m[3] || '0'))}`;
}

/**
 * Format an instant as ISO-like wall clock in APP_TIMEZONE with numeric offset.
 * Example: `2026-10-03T22:05:12.345+08:00`
 */
export function formatAppIso(date: Date = new Date()): string {
  const timeZone = getAppTimezoneName();
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      fractionalSecondDigits: 3,
    })
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;

  const ms = parts.fractionalSecond ?? pad(date.getMilliseconds(), 3);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${ms}${offsetForZone(date, timeZone)}`;
}

/** Current time in APP_TIMEZONE (for DB writes / API timestamps). */
export function nowIso(): string {
  return formatAppIso(new Date());
}

/** YYYY-MM-DD wall calendar day in APP_TIMEZONE. */
export function wallDateYmd(date: Date, timeZone = getAppTimezoneName()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Parse DB/API timestamps. Naive values (no Z/offset) are treated as APP_TIMEZONE wall clock.
 */
export function parseAppDate(value: string | Date | null | undefined): Date | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const raw = String(value).trim();
  if (!raw) return null;

  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Normalize "YYYY-MM-DD HH:mm:ss(.fraction)" → attach APP_TIMEZONE offset
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const offset = offsetForZone(new Date(), getAppTimezoneName());
  const d = new Date(`${normalized}${offset}`);
  if (!Number.isNaN(d.getTime())) return d;

  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}
