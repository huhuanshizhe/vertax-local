import { describe, expect, it } from 'vitest';
import { HttpException } from '@nestjs/common';
import {
  badRequest,
  notFound,
  conflict,
  serviceUnavailable,
  badGateway,
  businessError,
} from '../errors.js';
import { expectThrowDetail } from '../../common/testing/index.js';

function catchHttp(fn: () => never): HttpException {
  try {
    fn();
  } catch (e) {
    return e as HttpException;
  }
  throw new Error('应抛出 HttpException');
}

describe('common/errors 工厂', () => {
  it('badRequest：400 + detail 文案', () => {
    expectThrowDetail(() => badRequest('参数错误'), '参数错误');
    expect(catchHttp(() => badRequest('x')).getStatus()).toBe(400);
  });

  it('notFound：404 + detail 文案', () => {
    expectThrowDetail(() => notFound('资源不存在'), '资源不存在');
    expect(catchHttp(() => notFound('x')).getStatus()).toBe(404);
  });

  it('conflict：409 + detail 文案', () => {
    expectThrowDetail(() => conflict('状态冲突'), '状态冲突');
    expect(catchHttp(() => conflict('x')).getStatus()).toBe(409);
  });

  it('serviceUnavailable / badGateway：503 / 502', () => {
    expect(catchHttp(() => serviceUnavailable('维护中')).getStatus()).toBe(503);
    expect(catchHttp(() => badGateway('上游错误')).getStatus()).toBe(502);
  });

  it('businessError：detail 携带 code 与 meta，状态可定制', () => {
    const err = catchHttp(() => businessError('未授权', 'FORBIDDEN', 403, { scope: 'admin' }));
    const detail = (err.getResponse() as { detail: Record<string, unknown> }).detail;
    expect(detail.code).toBe('FORBIDDEN');
    expect(detail.message).toBe('未授权');
    expect(detail.scope).toBe('admin');
    expect(err.getStatus()).toBe(403);
  });
});
