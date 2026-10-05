import { waitUntil } from './queue-e2e.js';

export type JobFetchResult = Record<string, unknown>;

export function isTerminalStatus(
  status: string | null | undefined,
  ok: string[],
  bad: string[] = ['failed'],
): 'ok' | 'bad' | 'pending' {
  const s = String(status || '').toLowerCase();
  if (bad.includes(s)) return 'bad';
  if (ok.includes(s)) return 'ok';
  return 'pending';
}

/**
 * Poll until terminal success, or throw on failure / timeout.
 * Prefer status-based waits; use `isDone` for isRunning-style APIs.
 */
export async function waitJobOk<T extends JobFetchResult>(
  fetch: () => Promise<T>,
  opts: {
    label: string;
    timeoutMs?: number;
    intervalMs?: number;
    /** Success statuses (e.g. ['completed']). Ignored if `isDone` provided. */
    ok?: string[];
    bad?: string[];
    getStatus?: (r: T) => string | null | undefined;
    getError?: (r: T) => string | null | undefined;
    /** Custom terminal check (e.g. !isRunning). Return true when settled. */
    isDone?: (r: T) => boolean;
    /** After done, return false to keep waiting (e.g. need data). */
    assertOk?: (r: T) => boolean | void;
  },
): Promise<T> {
  const ok = opts.ok ?? ['completed'];
  const bad = opts.bad ?? ['failed'];
  const getStatus = opts.getStatus ?? ((r: T) => (r.status as string | undefined) ?? null);
  const getError =
    opts.getError ??
    ((r: T) => (r.error as string | null | undefined) ?? (r.errorMessage as string | null | undefined) ?? null);

  let last: T | null = null;
  await waitUntil(
    async () => {
      last = await fetch();
      const err = getError(last);
      const status = getStatus(last);

      if (opts.isDone) {
        if (!opts.isDone(last)) return false;
        if (err) {
          throw new Error(`${opts.label} failed: ${err}`);
        }
        if (status && bad.includes(String(status).toLowerCase())) {
          throw new Error(`${opts.label} failed status=${status}: ${err || ''}`);
        }
        if (opts.assertOk && opts.assertOk(last) === false) {
          throw new Error(`${opts.label} reached terminal state but data assertion failed`);
        }
        return true;
      }

      const term = isTerminalStatus(status, ok, bad);
      if (term === 'bad') {
        throw new Error(`${opts.label} failed status=${status}: ${err || ''}`);
      }
      if (term !== 'ok') return false;
      if (err) {
        throw new Error(`${opts.label} failed: ${err}`);
      }
      if (opts.assertOk && opts.assertOk(last) === false) {
        throw new Error(`${opts.label} reached terminal state but data assertion failed`);
      }
      return true;
    },
    {
      timeoutMs: opts.timeoutMs ?? 180_000,
      intervalMs: opts.intervalMs ?? 1_500,
      label: opts.label,
    },
  );
  return last!;
}

export function packHasContent(content: unknown): boolean {
  if (!content || typeof content !== 'object') return false;
  const c = content as Record<string, unknown>;
  const pack =
    c.outreachPack && typeof c.outreachPack === 'object'
      ? (c.outreachPack as Record<string, unknown>)
      : c;
  return Boolean(
    (Array.isArray(pack.openings) && pack.openings.length > 0) ||
      (Array.isArray(pack.emails) && pack.emails.length > 0) ||
      (Array.isArray(pack.emailDrafts) && pack.emailDrafts.length > 0) ||
      (pack.playbook && typeof pack.playbook === 'object') ||
      (typeof pack.summary === 'string' && pack.summary.trim()) ||
      (typeof pack.strategy === 'string' && pack.strategy.trim()),
  );
}

export function dossierHasContent(content: unknown): boolean {
  if (!content || typeof content !== 'object') return false;
  const c = content as Record<string, unknown>;
  return Boolean(
    (typeof c.summary === 'string' && c.summary.trim()) ||
      (typeof c.overview === 'string' && c.overview.trim()) ||
      (Array.isArray(c.highlights) && c.highlights.length > 0) ||
      (Array.isArray(c.keyPoints) && c.keyPoints.length > 0) ||
      Object.keys(c).length > 0,
  );
}

export function topicClusterHasContent(content: unknown): boolean {
  if (!content || typeof content !== 'object') return false;
  const c = content as Record<string, unknown>;
  const tc = c.topicCluster;
  if (!tc || typeof tc !== 'object') return false;
  const clusters = (tc as Record<string, unknown>).clusters;
  return Array.isArray(clusters) ? clusters.length > 0 : Object.keys(tc as object).length > 0;
}

export function evidenceItemOk(item: Record<string, unknown>): boolean {
  const title = String(item.title || '').trim();
  const type = String(item.type || item.evidenceType || '').trim();
  const content = String(item.content || item.body || item.text || '').trim();
  return Boolean(title || type || content);
}
