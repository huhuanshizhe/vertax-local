import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../src/db/index.js';
import { nowIso, toJson } from '../src/common/json.js';
import { RemoteParserClient } from '../src/kb/remote-parser.client.js';
import { JobsService } from '../src/queue/jobs.service.js';
import { SocialBrowserService } from '../src/social/social-browser.service.js';
import { SocialService } from '../src/social/social.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedOwnerUser,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('SocialService', () => {
  let tmp: TempDbHandle;
  let svc: SocialService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-social-');
    seedOwnerUser();
    svc = new SocialService(
      new JobsService(),
      new RemoteParserClient(),
      { publish: async () => ({ ok: false, cancelled: false, error: 'stub', stdout: '', stderr: '' }) } as unknown as SocialBrowserService,
    );
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('calendar includes campaigns by startDate in range', () => {
    const a = svc.createCampaign({
      name: '十月五日活动',
      status: 'draft',
      startDate: '2026-10-05T00:00:00+08:00',
      endDate: '2026-10-11T00:00:00+08:00',
      platforms: ['linkedin'],
    });
    const b = svc.createCampaign({
      name: '十月十一活动',
      status: 'active',
      startDate: '2026-10-11 16:00:00.000000',
      endDate: '2026-10-17 16:00:00.000000',
      platforms: ['x'],
    });
    svc.createCampaign({
      name: '九月活动',
      status: 'draft',
      startDate: '2026-09-01T00:00:00+08:00',
      endDate: '2026-09-10T00:00:00+08:00',
    });

    const oct = svc.calendar('2026-10-01', '2026-10-31');
    const ids = oct.campaigns.map((c: { id: string }) => c.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
    expect(oct.campaigns.every((c: { startDate?: string }) => String(c.startDate || '').includes('2026-10'))).toBe(
      true,
    );

    // 区间边界带时区，避免裸日期按 UTC 解析把 +08:00 的 startDate 排到区间外
    const week = svc.calendar('2026-10-05T00:00:00+08:00', '2026-10-11T23:59:59+08:00');
    expect(week.campaigns.some((c: { id: string }) => c.id === a.id)).toBe(true);
  });

  it('campaigns list/create/get/patch/delete; status from dates; asset switches on create', () => {
    const draft = svc.createCampaign({
      name: '草稿活动',
      status: 'draft',
      startDate: '2026-10-20T00:00:00+08:00',
      useSourceFiles: true,
      useMediaFiles: true,
      useBrandProfile: false,
    });
    expect(draft.status).toBe('draft'); // missing endDate
    expect(draft.useSourceFiles).toBe(true);
    expect(draft.useMediaFiles).toBe(true);
    expect(draft.useBrandProfile).toBe(false);

    const unscheduled = svc.createCampaign({ name: '未排期', status: 'active' });
    expect(unscheduled.status).toBe('draft');

    const active = svc.createCampaign({
      name: '进行中',
      startDate: '2020-01-01T00:00:00+08:00',
      endDate: '2099-12-31T00:00:00+08:00',
    });
    expect(active.status).toBe('active');

    const list = svc.listCampaigns();
    const statuses = new Set(list.map((c: { status: string }) => c.status));
    expect(statuses.has('draft')).toBe(true);
    expect(statuses.has('active')).toBe(true);

    const byStatus = svc.listCampaigns({ status: 'active' });
    expect(byStatus.every((c: { status: string }) => c.status === 'active')).toBe(true);

    const detail = svc.getCampaign(draft.id);
    expect(detail.name).toBe('草稿活动');

    const patched = svc.patchCampaign(draft.id, {
      name: '草稿活动-改',
      startDate: '2090-01-01T00:00:00+08:00',
      endDate: '2090-01-14T00:00:00+08:00',
    });
    expect(patched.name).toBe('草稿活动-改');
    expect(patched.status).toBe('pending');

    svc.deleteCampaign(draft.id);
    expect(svc.listCampaigns().some((c: { id: string }) => c.id === draft.id)).toBe(false);
  });

  it('content prompts list/patch/delete; generated scheduledAt; sync aiGenerate stub', () => {
    const campaign = svc.createCampaign({ name: '提示词活动', status: 'draft' });
    const now = nowIso();
    const promptId = 'prompt-unit-1';
    getDb()
      .insert(schema.contentPrompt)
      .values({
        id: promptId,
        campaignId: campaign.id,
        contentType: 'text',
        status: 'ready',
        textPrompt: '原始提示',
        platforms: toJson(['linkedin']),
        generated: false,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const prompts = svc.listPrompts(campaign.id);
    expect(prompts.some((p: { id: string }) => p.id === promptId)).toBe(true);

    const patched = svc.patchPrompt(campaign.id, promptId, { textPrompt: '编辑后的提示' });
    expect(patched.textPrompt).toBe('编辑后的提示');

    const gcId = 'gc-unit-1';
    getDb()
      .insert(schema.generatedContent)
      .values({
        id: gcId,
        campaignId: campaign.id,
        contentType: 'text',
        status: 'ready',
        reviewStatus: 'pending',
        title: '草稿',
        textContent: '正文',
        platforms: '{}',
        publishStatus: 'unpublished',
        scheduledAt: '2026-10-08T10:00:00+08:00',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const scheduled = svc.patchGenerated(gcId, { scheduledAt: '2026-10-09T12:00:00+08:00' });
    expect(scheduled.scheduledAt).toContain('2026-10-09');

    // 帖子详情：通过 / 不发布（reviewStatus）
    const approved = svc.patchGenerated(gcId, { reviewStatus: 'approved' });
    expect(approved.reviewStatus).toBe('approved');
    const rejected = svc.patchGenerated(gcId, { reviewStatus: 'rejected' });
    expect(rejected.reviewStatus).toBe('rejected');
    const pendingAgain = svc.patchGenerated(gcId, { reviewStatus: 'pending' });
    expect(pendingAgain.reviewStatus).toBe('pending');

    svc.deletePrompt(campaign.id, promptId);
    expect(svc.listPrompts(campaign.id).some((p: { id: string }) => p.id === promptId)).toBe(false);

    const ai = svc.aiGenerate({ prompt: '写一句 LinkedIn 开场' });
    expect(ai).toHaveProperty('success');
  });

  it('strategies list/get/create/toggle/delete with type filter', () => {
    const custom = svc.createStrategy({
      name: '自定义策略-单元',
      strategyType: 'custom',
      description: 'unit',
    });
    expect(custom.id).toBeTruthy();

    const customs = svc.listStrategies('custom');
    expect(customs.some((s: { id: string }) => s.id === custom.id)).toBe(true);

    const presets = svc.listStrategies('preset');
    expect(presets.every((s: { strategyType?: string }) => s.strategyType === 'preset')).toBe(true);

    const detail = svc.getStrategy(custom.id);
    expect(detail.name).toContain('自定义策略');

    const toggled = svc.toggleStrategy(custom.id);
    expect(typeof toggled.isActive).toBe('boolean');

    svc.deleteStrategy(custom.id);
    expect(() => svc.getStrategy(custom.id)).toThrow();
  });

  it('integrations: listAccounts and publishConfigGet/Save', () => {
    const accounts = svc.listAccounts();
    expect(Array.isArray(accounts)).toBe(true);

    svc.publishConfigSave({
      platform: 'linkedin',
      config: { connected: true, accountName: 'unit-li' },
    });
    const cfg = svc.publishConfigGet('linkedin');
    expect(cfg).toBeTruthy();
  });
});
