import { describe, expect, it } from 'vitest';
import { fixMultipartText } from '../multipart.js';

describe('fixMultipartText Latin-1 → UTF-8 还原', () => {
  it('ASCII 原样返回，空/非字符串回退 undefined', () => {
    expect(fixMultipartText('report.pdf')).toBe('report.pdf');
    expect(fixMultipartText('')).toBe('');
    expect(fixMultipartText(null)).toBeUndefined();
    expect(fixMultipartText(undefined)).toBeUndefined();
  });

  it('Latin-1 误码还原为 UTF-8 中文', () => {
    const garbled = Buffer.from('中文资料.pdf', 'utf8').toString('latin1');
    expect(fixMultipartText(garbled)).toBe('中文资料.pdf');
  });
});
