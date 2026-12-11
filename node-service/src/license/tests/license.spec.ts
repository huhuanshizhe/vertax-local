import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { LicenseService } from '../license.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('LicenseService 持久化与开关', () => {
  let tmp: TempDbHandle;
  let svc: LicenseService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-license-');
    seedTaskSettings({});
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'false';
    svc = new LicenseService();
  });
  afterEach(() => cleanupTempDb(tmp));

  it('未强制时 getCheck 落库 mock 授权，status=active', () => {
    const check = svc.getCheck();
    expect(check.status).toBe('active');
    expect(check.code).toBe('VERTAX-DEV-MOCK-LICENSE');
  });

  it('ensureMockLicense 幂等：二次调用不重复建，仍 active', () => {
    svc.ensureMockLicense();
    svc.ensureMockLicense();
    const row = getDb().select().from(schema.clientLicense).where(eq(schema.clientLicense.id, 1)).get();
    expect(row?.status).toBe('active');
    expect(row?.code).toBe('VERTAX-DEV-MOCK-LICENSE');
  });

  it('upsert 插入并返回 active；再次调用走更新', () => {
    const r = svc.upsert({
      code: 'PRO-123',
      customer_name: '客户甲',
      modules: ['radar'],
      period: 'year',
      monthly_leads_limit: 100,
      expires_at: '2099-01-01',
    });
    expect(r.status).toBe('active');
    const r2 = svc.upsert({
      code: 'PRO-456',
      customer_name: '客户乙',
      modules: ['social'],
      period: 'month',
      monthly_leads_limit: 50,
      expires_at: '2099-01-01',
    });
    expect(r2.code).toBe('PRO-456');
  });

  it('activateAcquisition 打开获客开关，deactivateAcquisition 关闭', () => {
    svc.activateAcquisition();
    expect(isDiscoveryEnabledSafe()).toBe(true);
    svc.deactivateAcquisition();
    expect(isDiscoveryEnabledSafe()).toBe(false);
  });

  it('evaluateExpiry：过期授权置 expired 并关闭获客', () => {
    svc.upsert({
      code: 'OLD-1',
      customer_name: '旧客户',
      modules: ['radar'],
      period: 'year',
      monthly_leads_limit: 10,
      expires_at: '2000-01-01',
    });
    svc.evaluateExpiry();
    const row = getDb().select().from(schema.clientLicense).where(eq(schema.clientLicense.id, 1)).get();
    expect(row?.status).toBe('expired');
  });

  it('clear：未强制时不删库，返回 getCheck；强制时清除返回 none', () => {
    svc.ensureMockLicense();
    // 未强制：clear 走 getCheck，不删
    const r = svc.clear();
    expect(r).toBeDefined();
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'true';
    const cleared = svc.clear();
    expect(cleared).toEqual({ status: 'none' });
  });
});

function isDiscoveryEnabledSafe(): boolean {
  const row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
  return Boolean(row?.discoveryEnabled);
}
