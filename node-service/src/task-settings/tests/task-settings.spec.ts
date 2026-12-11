import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import { JobsService } from '../../queue/jobs.service.js';
import { TaskSettingsService } from '../task-settings.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('TaskSettingsService', () => {
  let tmp: TempDbHandle;
  let svc: TaskSettingsService;
  const drainSpy = vi.fn(async () => undefined);
  const obliterateSpy = vi.fn(async () => undefined);

  beforeEach(() => {
    tmp = prepareTempDb('vertax-ts-');
    seedTaskSettings({});
    const jobs = { drain: drainSpy, obliterate: obliterateSpy } as unknown as JobsService;
    svc = new TaskSettingsService(jobs);
  });
  afterEach(() => cleanupTempDb(tmp));

  it('getPayload：建默认行，含 4 个分组与开关字段', () => {
    const p = svc.getPayload();
    expect(p.groups).toHaveLength(4);
    expect(p.kb_enabled).toBe(true);
    expect(p.growth_enabled).toBe(true);
    expect(p.monthly_leads_remaining).toBe(-1);
    expect(p.monthly_leads_unlimited).toBe(true);
  });

  it('patch：写入 discovery 开关并在 payload 读回', () => {
    const p = svc.patch({ discovery_enabled: true, kb_enabled: false });
    expect(p.discovery_enabled).toBe(true);
    expect(p.kb_enabled).toBe(false);
    const row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
    expect(row?.discoveryEnabled).toBe(true);
    expect(row?.kbEnabled).toBe(false);
  });

  it('purge：未知 group 抛 BadRequest；all 调 obliterate，其他调 drain', async () => {
    await expect(svc.purge('unknown')).rejects.toThrow(/unknown group/);
    await svc.purge('all');
    expect(obliterateSpy).toHaveBeenCalled();
    await svc.purge('kb');
    expect(drainSpy).toHaveBeenCalled();
  });

  it('setDiscoveryInterval：小于 1 抛 BadRequest', () => {
    expect(() => svc.setDiscoveryInterval(0)).toThrow(/invalid discovery_interval/);
    expect(() => svc.setDiscoveryInterval('-5')).toThrow(/invalid discovery_interval/);
  });

  it('setDiscoveryProvider：非法值抛 BadRequest', () => {
    expect(() => svc.setDiscoveryProvider('xxx')).toThrow(/invalid discovery_provider/);
  });

  it('setMonthlyLeadsRemaining / setDiscoveryProvider：写库并在 payload 读回', () => {
    const now = nowIso();
    getDb()
      .insert(schema.pyRadarDiscoverySettings)
      .values({ id: 'ds-1', createdAt: now, updatedAt: now, monthlyLeadsRemaining: -1, discoveryProvider: 'local' })
      .run();
    let p = svc.setMonthlyLeadsRemaining('12');
    expect(p.monthly_leads_remaining).toBe(12);
    p = svc.setMonthlyLeadsRemaining(null);
    expect(p.monthly_leads_remaining).toBe(-1);
    p = svc.setDiscoveryProvider('online');
    expect(p.discovery_provider).toBe('online');
  });

  it('setDiscoveryInterval：合法值接受并返回 payload', () => {
    const p = svc.setDiscoveryInterval(45);
    expect(p).toBeTruthy();
  });
});
