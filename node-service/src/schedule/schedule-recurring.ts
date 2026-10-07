import type { Logger } from '@nestjs/common';

export const DEFAULT_SCHEDULER_ANCHOR_MS = 30_000;

export function parseSchedulerAnchorDelayMs(): number {
  const raw = process.env.SCHEDULER_STARTUP_DELAY_MS?.trim();
  if (!raw) return DEFAULT_SCHEDULER_ANCHOR_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_SCHEDULER_ANCHOR_MS;
  return Math.floor(n);
}

export type RecurringScheduleOptions = {
  name: string;
  periodMs: number;
  /** 启动后多久才开始计周期（首次执行 = anchorDelayMs + periodMs） */
  anchorDelayMs: number;
  run: () => void | Promise<void>;
  logger?: Logger;
  waitForCompletion?: boolean;
};

/**
 * 非墙钟 cron：先等 anchor，再过一个完整 period 才第一次跑，之后按 period 循环。
 */
export function scheduleRecurringAfterAnchor(opts: RecurringScheduleOptions): { dispose: () => void } {
  const { name, periodMs, anchorDelayMs, run, logger, waitForCompletion = true } = opts;
  let running = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let intervalId: ReturnType<typeof setInterval> | undefined;

  const tick = async () => {
    if (waitForCompletion && running) {
      logger?.debug?.(`${name} skipped (already running)`);
      return;
    }
    if (waitForCompletion) running = true;
    try {
      await run();
    } catch (err) {
      logger?.warn?.(`${name} failed: ${String(err)}`);
    } finally {
      if (waitForCompletion) running = false;
    }
  };

  const firstDelayMs = anchorDelayMs + periodMs;
  timeoutId = setTimeout(() => {
    void tick();
    intervalId = setInterval(() => void tick(), periodMs);
  }, firstDelayMs);

  logger?.log?.(
    `${name}: 周期 ${periodMs}ms，首次执行约在启动后 ${firstDelayMs}ms（锚点 ${anchorDelayMs}ms + 1 周期）`,
  );

  return {
    dispose: () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      if (intervalId !== undefined) clearInterval(intervalId);
    },
  };
}
