import { describe, expect, it, afterEach } from 'vitest';
import { newId32, newIdHex, normalizeCandidateId, toUuid36, candidateIdLookupKeys } from '../ids.js';
import { formatAppIso, getAppTimezoneName, nowIso, parseAppDate, wallDateYmd } from '../timeutil.js';
import { parseJson, toJson } from '../json.js';

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('ids', () => {
  it('newId32 为带连字符 UUID，newIdHex 为无连字符 32 位', () => {
    expect(newId32()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newIdHex()).toMatch(/^[0-9a-f]{32}$/);
  });

  it('normalizeCandidateId：32hex 小写化；36dashed 去连字符；非法/空→null', () => {
    expect(normalizeCandidateId('a0e1f234b567c890d123e456789abcde')).toBe('a0e1f234b567c890d123e456789abcde');
    const dashed = 'a0e1f234-b567-c890-d123-e456789abcde';
    expect(normalizeCandidateId(dashed)).toBe('a0e1f234b567c890d123e456789abcde');
    expect(normalizeCandidateId('   ')).toBeNull();
    expect(normalizeCandidateId('not-an-id!')).toBeNull();
  });

  it('toUuid36 把 32hex 拆成 dashed UUID', () => {
    const h = 'a0e1f234b567c890d123e456789abcde';
    expect(toUuid36(h)).toBe('a0e1f234-b567-c890-d123-e456789abcde');
  });

  it('candidateIdLookupKeys：合法 id 返回 [36,32]，非法原样返回，空返回 []', () => {
    const keys = candidateIdLookupKeys('a0e1f234b567c890d123e456789abcde');
    expect(keys).toContain('a0e1f234-b567-c890-d123-e456789abcde');
    expect(keys).toContain('a0e1f234b567c890d123e456789abcde');
    expect(candidateIdLookupKeys('raw-token')).toEqual(['raw-token']);
    expect(candidateIdLookupKeys('   ')).toEqual([]);
  });
});

describe('timeutil', () => {
  it('getAppTimezoneName：env 优先，缺省回退 Asia/Shanghai', () => {
    delete process.env.APP_TIMEZONE;
    delete process.env.NEXT_PUBLIC_APP_TIMEZONE;
    expect(getAppTimezoneName()).toBe('Asia/Shanghai');
    process.env.APP_TIMEZONE = 'America/New_York';
    expect(getAppTimezoneName()).toBe('America/New_York');
  });

  it('formatAppIso 输出 ISO 样墙钟并带数字偏移', () => {
    process.env.APP_TIMEZONE = 'Asia/Shanghai';
    const s = formatAppIso(new Date(2026, 9, 3, 22, 5, 12));
    expect(s).toMatch(/^2026-10-03T22:05:12\.\d{3}[+-]\d{2}:\d{2}$/);
    expect(s).toContain('+08:00');
  });

  it('nowIso / wallDateYmd 格式正确', () => {
    expect(nowIso()).toMatch(/\.\d{3}[+-]\d{2}:\d{2}$/);
    expect(wallDateYmd(new Date(2026, 0, 31))).toBe('2026-01-31');
  });

  it('parseAppDate：null/Date/空串/带Z/naive 都可解析，坏串返回 null', () => {
    process.env.APP_TIMEZONE = 'Asia/Shanghai';
    expect(parseAppDate(null)).toBeNull();
    expect(parseAppDate(undefined)).toBeNull();
    expect(parseAppDate('')).toBeNull();
    const d = parseAppDate(new Date('2026-01-02T00:00:00Z'));
    expect(d).toBeInstanceOf(Date);
    expect(parseAppDate('2026-01-02T00:00:00Z')?.getTime()).toBe(new Date('2026-01-02T00:00:00Z').getTime());
    const naive = parseAppDate('2026-01-02 08:00:00');
    expect(naive).toBeInstanceOf(Date);
    expect(parseAppDate('not-a-date')).toBeNull();
  });
});

describe('json', () => {
  it('parseJson：null 回退、非字符串原样返回、合法 JSON 解析、坏 JSON 回退', () => {
    expect(parseJson(null, 'fb')).toBe('fb');
    expect(parseJson({ a: 1 }, 'fb')).toEqual({ a: 1 });
    expect(parseJson('{"a":2}', null)).toEqual({ a: 2 });
    expect(parseJson('{bad', 'fb')).toBe('fb');
  });

  it('toJson：null 序列化为 "null"，对象序列化', () => {
    expect(toJson(null)).toBe('null');
    expect(toJson({ k: 'v' })).toBe('{"k":"v"}');
  });
});
