import { afterEach, beforeEach, describe, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { setDiscoveryEnabled } from '../../common/task-guard.js';
import {
  getOrCreateSettings,
  licenseMonthlyLimit,
  patchDiscoverySettings,
  quotaBlocksDiscovery,
  quotaWorkspaceFields,
} from '../radar.repository.js';
import { UNLIMITED_LEADS } from '../radar.constants.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('radar.repository discovery settings 纯 DB（喂临时库）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-settings-');
    seedTaskSettings({});
  });
  afterEach(() => cleanupTempDb(tmp));

  it('getOrCreateSettings：首建默认字段，二次调用幂等返回同行', () => {
    const first = getOrCreateSettings('default');
    expect(first.discoveryIntervalMinutes).toBe(30);
    expect(first.monthlyLeadsRemaining).toBe(UNLIMITED_LEADS);
    expect(first.discoveryProvider).toBe('local');
    const second = getOrCreateSettings('default');
    expect(second.id).toBe(first.id);
  });

  it('getOrCreateSettings：不同 profileKey 各自建行', () => {
    const def = getOrCreateSettings('default');
    const alt = getOrCreateSettings('europe');
    expect(alt.id).not.toBe(def.id);
    expect(alt.profileKey).toBe('europe');
  });

  it('quotaBlocksDiscovery：无限额余量不拦截', () => {
    expect(quotaBlocksDiscovery('default')).toBe(false);
  });

  it('quotaWorkspaceFields：无 license 视为无限额，unlimited=true', () => {
    const s = getOrCreateSettings('default');
    const fields = quotaWorkspaceFields(s);
    expect(fields.monthlyLeadsUnlimited).toBe(true);
    expect(fields.monthlyLeadsRemaining).toBe(UNLIMITED_LEADS);
    expect(fields.monthlyLeadsLimit).toBe(UNLIMITED_LEADS);
  });

  it('licenseMonthlyLimit：无 clientLicense 行返回 UNLIMITED_LEADS', () => {
    expect(licenseMonthlyLimit()).toBe(UNLIMITED_LEADS);
  });

  it('patchDiscoverySettings：intervalMinutes 下界 30、上界 1440 clamp', () => {
    const low = patchDiscoverySettings('default', { intervalMinutes: 5 });
    expect(low.discoveryIntervalMinutes).toBe(30);
    const high = patchDiscoverySettings('default', { intervalMinutes: 5000 });
    expect(high.discoveryIntervalMinutes).toBe(1440);
  });

  it('patchDiscoverySettings：未启用时不重算下次运行时间', () => {
    setDiscoveryEnabled(false);
    const s = patchDiscoverySettings('default', { intervalMinutes: 60 });
    expect(s.discoveryNextRunAt).toBeNull();
  });

  it('patchDiscoverySettings：已启用且无锁时重算 discoveryNextRunAt', () => {
    setDiscoveryEnabled(true);
    const s = patchDiscoverySettings('default', { intervalMinutes: 60 });
    expect(s.discoveryNextRunAt).not.toBeNull();
    setDiscoveryEnabled(false);
  });

  it('quotaBlocksDiscovery：余量耗尽返回 true', () => {
    const s = getOrCreateSettings('default');
    getDb()
      .update(schema.pyRadarDiscoverySettings)
      .set({ monthlyLeadsRemaining: 0 })
      .where(eq(schema.pyRadarDiscoverySettings.id, s.id))
      .run();
    expect(quotaBlocksDiscovery('default')).toBe(true);
  });
});
