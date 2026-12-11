import { expect } from 'vitest';

/**
 * 同步调用应抛出 Nest HttpException，且 response.detail 包含子串。
 * HttpException.message 固定为 'Http Exception'，业务文案在 response.detail。
 */
export function expectThrowDetail(fn: () => unknown, detail: string): void {
  let err: unknown;
  try {
    fn();
  } catch (e) {
    err = e;
  }
  expect(err, '应抛出错误').toBeDefined();
  const he = err as { response?: { detail?: string } };
  expect(String(he.response?.detail ?? err)).toContain(detail);
}

/**
 * async 调用应 reject 且 response.detail 包含子串。
 */
export async function expectRejectDetail(p: Promise<unknown>, detail: string): Promise<void> {
  await expect(p).rejects.toMatchObject({
    response: { detail: expect.stringContaining(detail) },
  });
}
