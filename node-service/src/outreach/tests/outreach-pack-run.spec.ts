import { describe, expect, it } from 'vitest';
import { normalizeTierValue } from '../outreach-pack-run.js';

describe('outreach-pack-run 纯函数', () => {
  it('normalizeTierValue：取首个 A/B/C，无命中回退 B', () => {
    expect(normalizeTierValue('C', 'A')).toBe('C');
    expect(normalizeTierValue(null, 'B', undefined)).toBe('B');
    expect(normalizeTierValue('X', 42)).toBe('B');
    expect(normalizeTierValue()).toBe('B');
  });
});
