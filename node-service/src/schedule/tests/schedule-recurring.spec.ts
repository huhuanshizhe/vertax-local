import { afterEach, describe, expect, it } from 'vitest';
import { parseSchedulerAnchorDelayMs, scheduleRecurringAfterAnchor } from '../schedule-recurring.js';

const ORIGINAL = { ...process.env };
afterEach(() => {
  delete process.env.SCHEDULER_STARTUP_DELAY_MS;
  process.env = { ...ORIGINAL };
});

describe('schedule-recurring', () => {
  it('parseSchedulerAnchorDelayMs：缺省 30s；合法数取整；非法/负数回退默认', () => {
    delete process.env.SCHEDULER_STARTUP_DELAY_MS;
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
    process.env.SCHEDULER_STARTUP_DELAY_MS = '5000';
    expect(parseSchedulerAnchorDelayMs()).toBe(5000);
    process.env.SCHEDULER_STARTUP_DELAY_MS = '-1';
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
    process.env.SCHEDULER_STARTUP_DELAY_MS = 'abc';
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
  });

  it('scheduleRecurringAfterAnchor：到期触发 run，dispose 清理定时器', async () => {
    let calls = 0;
    const { dispose } = scheduleRecurringAfterAnchor({
      name: 'test-loop',
      periodMs: 20,
      anchorDelayMs: 0,
      run: () => {
        calls += 1;
      },
    });
    // 首次执行 = anchor + period，这里给短时间窗等待一次
    await new Promise((r) => setTimeout(r, 60));
    expect(calls).toBeGreaterThanOrEqual(1);
    dispose();
  });
});
