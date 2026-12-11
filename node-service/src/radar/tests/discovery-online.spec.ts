import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedOwnerUser,
} from '../../common/testing/index.js';
import {
  buildClientContext,
  isLeadgenServiceApiConfigured,
  mapOnlineCandidate,
  runOnlineDiscovery,
} from '../discovery-online.js';

let tmp: ReturnType<typeof prepareTempDb> | null = null;

beforeEach(() => {
  tmp = prepareTempDb('online-unit-');
  seedOwnerUser();
});

afterEach(() => {
  cleanupTempDb(tmp);
  tmp = null;
  delete process.env.LEADGEN_SERVICE_API_URL;
  delete process.env.LEADGEN_SERVICE_API_KEY;
});

function insertActiveLicense() {
  const now = nowIso();
  getDb()
    .insert(schema.clientLicense)
    .values({
      id: 1,
      code: 'LIC-ABCDEFGH-12345678',
      customerName: 'Acme GmbH',
      modules: '[]',
      period: 'yearly',
      monthlyLeadsLimit: 100,
      expiresAt: '2027-01-01',
      status: 'active',
      activatedAt: now,
      updatedAt: now,
    })
    .run();
}

const fakeRun = { id: 'run-1', profileKey: 'default', triggerSource: 'scheduler' } as never;

function stubFetch(handler: (url: string, init: RequestInit) => unknown) {
  vi.stubGlobal(
    'fetch',
    async (url: string, init: RequestInit = {}) => handler(String(url), init),
  );
}

function jsonResponse(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as unknown as Response;
}


describe('isLeadgenServiceApiConfigured', () => {
  it('未配置 URL 返回 false，配置后返回 true', () => {
    delete process.env.LEADGEN_SERVICE_API_URL;
    expect(isLeadgenServiceApiConfigured()).toBe(false);
    process.env.LEADGEN_SERVICE_API_URL = 'https://huoke.example/api/public/scan';
    expect(isLeadgenServiceApiConfigured()).toBe(true);
  });
});

describe('mapOnlineCandidate 纯映射', () => {
  it('qualified→A，齐全字段映射，dataGaps 为空，confidence=matchScore', () => {
    const out = mapOnlineCandidate({
      qualificationTier: 'qualified',
      displayName: 'WeldTech GmbH',
      website: 'https://weldtech.example',
      email: 'sales@weldtech.example',
      description: 'six-axis welding cells',
      phone: '+49 30 123456',
      matchScore: 0.87,
      matchExplain: { reasons: ['欧洲汽车厂配套'], channel: 'linkedin' },
      rawData: { source: 'linkedin' },
      country: 'DE',
      city: 'Berlin',
    });
    expect(out).not.toBeNull();
    expect(out!.tier).toBe('A');
    expect(out!.name).toBe('WeldTech GmbH');
    expect(out!.confidence).toBe(0.87);
    expect(out!.dataGaps).toEqual([]);
    expect(out!.emails).toEqual(['sales@weldtech.example']);
    expect(out!.phones).toEqual(['+49 30 123456']);
    expect(out!.approachAngle).toBe('Via linkedin');
    expect(out!.source).toBe('linkedin');
    expect(out!.matchReasons).toEqual(['欧洲汽车厂配套']);
  });

  it('review→B，reasons 回退到 qualificationReasons', () => {
    const out = mapOnlineCandidate({
      qualificationTier: 'review',
      name: 'AutoFab SpA',
      qualificationReasons: ['冲压供应商'],
    });
    expect(out).not.toBeNull();
    expect(out!.tier).toBe('B');
    expect(out!.matchReasons).toEqual(['冲压供应商']);
    // 缺 website/email/description → dataGaps 三项
    expect(out!.dataGaps).toEqual(['email', 'website', 'description']);
    expect(out!.website).toBe('');
    expect(out!.emails).toEqual([]);
  });

  it('非 qualified/review（nurture/空）返回 null', () => {
    expect(mapOnlineCandidate({ qualificationTier: 'nurture', name: 'X' })).toBeNull();
    expect(mapOnlineCandidate({ name: 'Y' })).toBeNull();
  });

  it('无 displayName/name 返回 null', () => {
    expect(mapOnlineCandidate({ qualificationTier: 'qualified' })).toBeNull();
    expect(mapOnlineCandidate({ qualificationTier: 'qualified', displayName: '   ' })).toBeNull();
  });

  it('非对象/空输入返回 null', () => {
    expect(mapOnlineCandidate(null)).toBeNull();
    expect(mapOnlineCandidate(undefined)).toBeNull();
    expect(mapOnlineCandidate('str')).toBeNull();
  });
});

describe('buildClientContext（喂临时 DB）', () => {
  it('已登录用户 + active license 时携带 userId 与 license 字段', () => {
    insertActiveLicense();
    const ctx = buildClientContext(fakeRun);
    expect(ctx.authenticated).toBe(true);
    expect(ctx.discoveryRunId).toBe('run-1');
    expect(ctx.triggerSource).toBe('scheduler');
    expect(ctx.userId).toBe('unit-owner-1');
    expect(ctx.userEmail).toBe('unit@test.local');
    expect(ctx.licenseCustomerName).toBe('Acme GmbH');
    expect(ctx.licenseCode).toBe('LIC-ABCDEFGH-12345678');
    expect(ctx.licenseCodePrefix).toBe('LIC-ABCD');
  });

  it('无 license 时 license 字段为空串', () => {
    const ctx = buildClientContext(fakeRun);
    expect(ctx.authenticated).toBe(true);
    expect(ctx.licenseCustomerName).toBe('');
    expect(ctx.licenseCode).toBe('');
  });
});

describe('runOnlineDiscovery（mock fetch）', () => {
  it('未配置 LEADGEN_SERVICE_API_URL 直接抛错', async () => {
    delete process.env.LEADGEN_SERVICE_API_URL;
    await expect(
      runOnlineDiscovery({ profile: {}, run: fakeRun, keywordPool: ['welding'], regions: ['DE'], keywordMeta: {} }),
    ).rejects.toThrow('未配置');
  });

  it('成功：映射候选、按 website 去重、统计 sourceCounts/onlineCalls', async () => {
    process.env.LEADGEN_SERVICE_API_URL = 'https://huoke.example/api/public/scan';
    process.env.LEADGEN_SERVICE_API_KEY = 'k';
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init.body));
      expect(body.keyword).toBe('welding');
      expect(body.country).toBe('DE');
      expect(body.clientContext.authenticated).toBe(true);
      return jsonResponse(200, {
        success: true,
        data: {
          runId: 'scan-1',
          totalQualified: 2,
          totalReview: 0,
          candidates: [
            {
              qualificationTier: 'qualified',
              displayName: 'WeldTech GmbH',
              website: 'https://weldtech.example',
              email: 'a@weldtech.example',
              description: 'cells',
              matchScore: 0.9,
              matchExplain: { reasons: ['配套'] },
              rawData: { source: 'linkedin' },
            },
            // 同 website 重复 → 去重
            {
              qualificationTier: 'qualified',
              displayName: 'WeldTech GmbH Dup',
              website: 'https://weldtech.example',
              email: 'b@weldtech.example',
              description: 'cells',
              matchScore: 0.8,
            },
          ],
        },
      });
    });
    const [merged, stats] = await runOnlineDiscovery({
      profile: {},
      run: fakeRun,
      keywordPool: ['welding'],
      regions: ['DE'],
      keywordMeta: {},
    });
    expect(merged).toHaveLength(1);
    expect(merged[0]!.name).toBe('WeldTech GmbH');
    expect(stats.sourceCounts).toMatchObject({ linkedin: 1 });
    expect((stats.onlineCalls as unknown[])[0]).toMatchObject({ ok: true, runId: 'scan-1', candidateCount: 2 });
  });

  it('全部调用失败时聚合首个错误并抛出', async () => {
    process.env.LEADGEN_SERVICE_API_URL = 'https://huoke.example/api/public/scan';
    stubFetch(() => jsonResponse(500, { error: 'server down' }));
    await expect(
      runOnlineDiscovery({ profile: {}, run: fakeRun, keywordPool: ['welding'], regions: ['DE'], keywordMeta: {} }),
    ).rejects.toThrow('server down');
  });
});
