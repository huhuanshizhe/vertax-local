import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { isDiscoveryEnabled, isDiscoveryInfoEnabled, setDiscoveryEnabled } from '../task-guard.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../testing/index.js';

describe('task-guard 发现开关', () => {
  let tmp: TempDbHandle;
  beforeEach(() => {
    tmp = prepareTempDb('vertax-guard-');
    seedTaskSettings({});
  });
  afterEach(() => cleanupTempDb(tmp));

  it('seed 后默认未开启发现', () => {
    expect(isDiscoveryEnabled()).toBe(false);
    expect(isDiscoveryInfoEnabled()).toBe(false);
  });

  it('setDiscoveryEnabled(true) 后读取为 true', () => {
    setDiscoveryEnabled(true);
    expect(isDiscoveryEnabled()).toBe(true);
    // info 开关不受影响
    expect(isDiscoveryInfoEnabled()).toBe(false);
  });

  it('无设置行时 setDiscoveryEnabled 走插入分支', () => {
    // 清空已有行，模拟首次写入
    getDb().delete(schema.taskSettings).run();
    setDiscoveryEnabled(true);
    expect(isDiscoveryEnabled()).toBe(true);
    const row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
    expect(row?.discoveryEnabled).toBe(true);
  });
});
