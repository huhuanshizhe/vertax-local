import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveOwnerUserId, requireOwnerUserId } from '../owner.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../testing/index.js';

describe('owner 解析', () => {
  let tmp: TempDbHandle;
  beforeEach(() => {
    tmp = prepareTempDb('vertax-owner-');
    seedTaskSettings({});
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'false';
  });
  afterEach(() => cleanupTempDb(tmp));

  it('无登录用户且未强制鉴权 → resolveOwnerUserId 返回 mock-user', () => {
    expect(resolveOwnerUserId()).toBe('mock-user');
  });

  it('requireOwnerUserId 有值时返回该 id，不抛错', () => {
    expect(requireOwnerUserId()).toBe('mock-user');
  });

  it('强制鉴权且无登录用户 → resolveOwnerUserId 返回 null，requireOwnerUserId 抛错', () => {
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'true';
    expect(resolveOwnerUserId()).toBeNull();
    expect(() => requireOwnerUserId()).toThrow(/未找到默认用户/);
  });
});
