import { describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { badRequest, notFound, conflict, serviceUnavailable, badGateway, businessError } from '../errors.js';
import { isProviderQuotaOrBillingError, logSearchProviderFailure } from '../provider-errors.js';
import { fixMultipartText } from '../multipart.js';

describe('common/errors', () => {
  const cases: [string, (m: string) => never, number][] = [
    ['badRequest', badRequest, 400],
    ['notFound', notFound, 404],
    ['conflict', conflict, 409],
    ['serviceUnavailable', serviceUnavailable, 503],
    ['badGateway', badGateway, 502],
  ];
  for (const [name, fn, status] of cases) {
    it(`${name} 抛 ${status} 且 detail 为消息`, () => {
      try {
        fn('出错了');
        throw new Error('should throw');
      } catch (e) {
        const ex = e as HttpException;
        expect(ex.getStatus()).toBe(status);
        expect((ex.getResponse() as { detail: string }).detail).toBe('出错了');
      }
    });
  }

  it('businessError 带 code 与 meta，可自定义 statusCode', () => {
    try {
      businessError('余额不足', 'INSUFFICIENT', 402, { plan: 'free' });
      throw new Error('should throw');
    } catch (e) {
      const ex = e as HttpException;
      expect(ex.getStatus()).toBe(402);
      expect(ex.getResponse()).toEqual({ detail: { code: 'INSUFFICIENT', message: '余额不足', plan: 'free' } });
    }
  });
});

describe('common/provider-errors', () => {
  it('识别 402/429 与计费配额关键词', () => {
    expect(isProviderQuotaOrBillingError(new Error('HTTP 402 Payment Required'))).toBe(true);
    expect(isProviderQuotaOrBillingError(new Error('HTTP 429 Too Many Requests'))).toBe(true);
    expect(isProviderQuotaOrBillingError('insufficient_quota')).toBe(true);
    expect(isProviderQuotaOrBillingError('rate limit exceeded')).toBe(true);
    expect(isProviderQuotaOrBillingError('credits exhausted')).toBe(true);
    expect(isProviderQuotaOrBillingError('account is currently disabled')).toBe(true);
  });

  it('普通错误不视为配额/计费', () => {
    expect(isProviderQuotaOrBillingError(new Error('network timeout'))).toBe(false);
    expect(isProviderQuotaOrBillingError('')).toBe(false);
  });

  it('logSearchProviderFailure：配额走 debug，其它走 warn', () => {
    const debug = vi.fn();
    const warn = vi.fn();
    const logger = { debug, warn } as never;
    logSearchProviderFailure(logger, 'search', new Error('insufficient_quota'));
    expect(debug).toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    logSearchProviderFailure(logger, 'search', new Error('network timeout'));
    expect(warn).toHaveBeenCalled();
  });
});

describe('common/multipart fixMultipartText', () => {
  it('ASCII 原样返回，不转码', () => {
    expect(fixMultipartText('hello.pdf')).toBe('hello.pdf');
  });
  it('Latin-1 乱码还原为 UTF-8 中文', () => {
    const garbled = Buffer.from('销售明细').toString('latin1');
    expect(fixMultipartText(garbled)).toBe('销售明细');
  });
  it('空值/非字符串返回 undefined，空串原样', () => {
    expect(fixMultipartText('')).toBe('');
    expect(fixMultipartText(null)).toBeUndefined();
    expect(fixMultipartText(undefined)).toBeUndefined();
  });
});
