import { getAppTimezoneName, parseAppDate } from '../common/timeutil.js';

export type CampaignLifecycleStatus = 'draft' | 'pending' | 'upcoming' | 'active' | 'ended';

const UPCOMING_DAYS = 2;

/** YYYY-MM-DD in APP_TIMEZONE (default Asia/Shanghai). */
function wallDateYmd(date: Date, timeZone = getAppTimezoneName()): string {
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

/** Subtract calendar days from YYYY-MM-DD (UTC noon anchor avoids DST edge cases). */
function subtractCalendarDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  utc.setUTCDate(utc.getUTCDate() - days);
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Derive campaign lifecycle status from start/end dates.
 * - draft: missing start or end
 * - ended: now calendar day > end
 * - active: start <= now <= end (inclusive calendar days)
 * - upcoming: within 2 calendar days before start
 * - pending: scheduled but before upcoming window
 */
export function computeCampaignStatus(
  startDate: string | Date | null | undefined,
  endDate: string | Date | null | undefined,
  now: Date = new Date(),
): CampaignLifecycleStatus {
  const start = parseAppDate(startDate);
  const end = parseAppDate(endDate);
  if (!start || !end) return 'draft';

  const nowYmd = wallDateYmd(now);
  const startYmd = wallDateYmd(start);
  const endYmd = wallDateYmd(end);

  if (nowYmd > endYmd) return 'ended';
  if (nowYmd >= startYmd) return 'active';

  const upcomingFromYmd = subtractCalendarDays(startYmd, UPCOMING_DAYS);
  if (nowYmd >= upcomingFromYmd) return 'upcoming';
  return 'pending';
}

export const CAMPAIGN_DATE_LOCKED_STATUSES: ReadonlySet<string> = new Set([
  'upcoming',
  'active',
  'ended',
]);

export const CAMPAIGN_REFRESH_STATUSES = ['pending', 'upcoming', 'active'] as const;
