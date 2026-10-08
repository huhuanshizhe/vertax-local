/** App display/business timezone from NEXT_PUBLIC_APP_TIMEZONE (default Asia/Shanghai). */

const DEFAULT_APP_TIMEZONE = "Asia/Shanghai";

export function getAppTimeZone(): string {
  const raw = (import.meta.env.NEXT_PUBLIC_APP_TIMEZONE as string | undefined)?.trim();
  return raw || DEFAULT_APP_TIMEZONE;
}

/** Offset of `timeZone` relative to UTC at `date`, in milliseconds (e.g. +08:00 → 28800000). */
function getTimeZoneOffsetMs(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(
    dtf
      .formatToParts(date)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - date.getTime();
}

/** Interpret YYYY-MM-DD as midnight in APP_TIMEZONE, return UTC Date. */
export function dateStringToAppTimeZoneDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  const utcMidnight = Date.UTC(year, month - 1, day, 0, 0, 0);
  const guess = new Date(utcMidnight);
  const offset = getTimeZoneOffsetMs(getAppTimeZone(), guess);
  return new Date(utcMidnight - offset);
}

/** Format Date as YYYY-MM-DD in APP_TIMEZONE. */
export function formatDateInAppTimeZone(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: getAppTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  const day = parts.find((p) => p.type === "day")!.value;
  return `${year}-${month}-${day}`;
}

/** 与后端一致：按计划发布时间完整时分秒起算，宽限 24 小时 */
const SCHEDULE_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * 自动发布过期：仍未发布，且已超过计划发布时间 24 小时（完整时分秒）。
 * 仅用于前端展示；自动入队同样用该窗口过滤。
 */
export function isAutoPublishExpired(opts: {
  publishStatus?: string | null;
  scheduledAt?: string | null;
  now?: Date;
}): boolean {
  if (opts.publishStatus !== "unpublished") return false;
  if (!opts.scheduledAt) return false;
  const scheduled = new Date(opts.scheduledAt);
  if (!Number.isFinite(scheduled.getTime())) return false;
  const now = opts.now ?? new Date();
  return now.getTime() >= scheduled.getTime() + SCHEDULE_GRACE_MS;
}
