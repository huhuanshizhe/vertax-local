export const DEFAULT_JOB_TIMEOUT_MS = 5 * 60_000;

export async function waitUntil(
  predicate: () => boolean | Promise<boolean>,
  opts?: { timeoutMs?: number; intervalMs?: number; label?: string },
): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
  const intervalMs = opts?.intervalMs ?? 1_000;
  const label = opts?.label || "condition";
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`waitUntil timeout after ${timeoutMs}ms: ${label}`);
}
