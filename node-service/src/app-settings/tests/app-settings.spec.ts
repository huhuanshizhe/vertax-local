import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { AppSettingsService } from '../app-settings.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('AppSettingsService', () => {
  let tmp: TempDbHandle;
  let svc: AppSettingsService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-settings-');
    seedTaskSettings({});
    svc = new AppSettingsService();
  });
  afterEach(() => cleanupTempDb(tmp));

  it('ensureDefaults 自动写入默认 social 模式与 debug 开关', () => {
    const map = svc.listMap();
    expect(map['social.integration_mode']).toBe('browser');
    expect(map['app.debug_mode']).toBe(false);
  });

  it('isDebugModeEnabled 默认 false；patch 开启后为 true', () => {
    expect(svc.isDebugModeEnabled()).toBe(false);
    svc.patch({ 'app.debug_mode': true });
    expect(svc.isDebugModeEnabled()).toBe(true);
  });

  it('getOne 返回值；不存在抛 NotFound', () => {
    svc.ensureDefaults();
    const one = svc.getOne('social.integration_mode');
    expect(one.key).toBe('social.integration_mode');
    expect(() => svc.getOne('missing.key')).toThrow(/配置不存在/);
  });

  it('patch：空对象抛 BadRequest；非法 social 模式抛错；合法值更新', () => {
    expect(() => svc.patch({})).toThrow(/非空对象/);
    expect(() => svc.patch({ 'social.integration_mode': 'wechat' })).toThrow(/browser 或 api/);
    const map = svc.patch({ 'social.integration_mode': 'api' });
    expect(map['social.integration_mode']).toBe('api');
  });

  it('patch 新 key 走插入，旧 key 走更新，并可在 listMap 读出', () => {
    svc.patch({ 'custom.key': 'hello' });
    expect(svc.listMap()['custom.key']).toBe('hello');
    svc.patch({ 'custom.key': 'world' });
    expect(svc.listMap()['custom.key']).toBe('world');
    // 行不重复新增
    const count = getDb().select().from(schema.appConfig).where(eq(schema.appConfig.key, 'custom.key')).all().length;
    expect(count).toBe(1);
  });
});
