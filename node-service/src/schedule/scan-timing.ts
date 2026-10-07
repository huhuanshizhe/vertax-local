import { formatAppIso } from '../common/timeutil.js';

/** 进程内扫描下次可执行时刻（启动时重置；对齐发现任务的 next_run 语义）。 */
const nextAtMs = new Map<string, number>();

export type TimedScanName = 'enrichment' | 'contact_search' | 'dossier';

export function resetTimedScanOnStartup(
  name: TimedScanName,
  periodMs: number,
  anchorDelayMs: number,
): string {
  const at = Date.now() + Math.max(0, anchorDelayMs) + Math.max(1, periodMs);
  nextAtMs.set(name, at);
  return formatAppIso(new Date(at));
}

export function isTimedScanDue(name: TimedScanName): boolean {
  const at = nextAtMs.get(name);
  if (at == null) return false;
  return Date.now() >= at;
}

/** 执行一轮后推进下次时间 = 现在 + 周期（不会立刻再次到期）。 */
export function markTimedScanRan(name: TimedScanName, periodMs: number): string {
  const at = Date.now() + Math.max(1, periodMs);
  nextAtMs.set(name, at);
  return formatAppIso(new Date(at));
}

export function getTimedScanNextAt(name: TimedScanName): string | null {
  const at = nextAtMs.get(name);
  if (at == null) return null;
  return formatAppIso(new Date(at));
}

export function getTimedScanNextAtMs(name: TimedScanName): number | null {
  return nextAtMs.get(name) ?? null;
}
