import { afterEach, describe, expect, it } from 'vitest';
import { formatAppIso, getAppTimezoneName, nowIso, parseAppDate } from '../src/common/timeutil.js';

describe('timeutil (APP_TIMEZONE)', () => {
  const prevApp = process.env.APP_TIMEZONE;
  const prevPublic = process.env.NEXT_PUBLIC_APP_TIMEZONE;

  afterEach(() => {
    if (prevApp === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = prevApp;
    if (prevPublic === undefined) delete process.env.NEXT_PUBLIC_APP_TIMEZONE;
    else process.env.NEXT_PUBLIC_APP_TIMEZONE = prevPublic;
  });

  it('reads APP_TIMEZONE over public fallback', () => {
    process.env.APP_TIMEZONE = 'Asia/Tokyo';
    process.env.NEXT_PUBLIC_APP_TIMEZONE = 'Asia/Shanghai';
    expect(getAppTimezoneName()).toBe('Asia/Tokyo');
  });

  it('defaults to Asia/Shanghai', () => {
    delete process.env.APP_TIMEZONE;
    delete process.env.NEXT_PUBLIC_APP_TIMEZONE;
    expect(getAppTimezoneName()).toBe('Asia/Shanghai');
  });

  it('nowIso uses configured zone offset (not bare Z)', () => {
    process.env.APP_TIMEZONE = 'Asia/Shanghai';
    const s = nowIso();
    expect(s).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
    expect(s.endsWith('Z')).toBe(false);
    // Shanghai is UTC+8 year-round
    expect(s.endsWith('+08:00')).toBe(true);
  });

  it('formatAppIso matches wall clock in zone', () => {
    process.env.APP_TIMEZONE = 'Asia/Shanghai';
    // 2026-10-03T02:16:54.000Z == 10:16:54+08:00
    const s = formatAppIso(new Date('2026-10-03T02:16:54.000Z'));
    expect(s.startsWith('2026-10-03T10:16:54')).toBe(true);
    expect(s.endsWith('+08:00')).toBe(true);
  });

  it('parseAppDate treats naive strings as APP_TIMEZONE', () => {
    process.env.APP_TIMEZONE = 'Asia/Shanghai';
    const d = parseAppDate('2026-10-03 10:16:54');
    expect(d).not.toBeNull();
    expect(d!.toISOString()).toBe('2026-10-03T02:16:54.000Z');
  });
});
