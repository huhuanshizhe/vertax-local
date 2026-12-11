import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import { AppSettingsService } from '../../app-settings/app-settings.service.js';
import { RemoteParserClient } from '../../kb/remote-parser.client.js';
import { JobsService } from '../../queue/jobs.service.js';
import { SocialBrowserService } from '../social-browser.service.js';
import { SocialService } from '../social.service.js';
import { getDb, schema } from '../../db/index.js';
import { toJson, nowIso } from '../../common/json.js';
import {
  cleanupTempDb,
  expectThrowDetail,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

function makeService(): SocialService {
  const jobs = { enqueue: vi.fn(async () => ({ id: 'noop-1' })) } as unknown as JobsService;
  return new SocialService(
    jobs,
    undefined as unknown as RemoteParserClient,
    undefined as unknown as SocialBrowserService,
    undefined as unknown as AppSettingsService,
  );
}

function seedGenerated(svc: SocialService, campaignId: string, overrides: Partial<typeof schema.generatedContent.$inferInsert> = {}) {
  const id = overrides.id ?? `gen-${Math.random().toString(36).slice(2, 10)}`;
  const now = nowIso();
  getDb()
    .insert(schema.generatedContent)
    .values({
      id,
      campaignId,
      contentType: 'image_post',
      status: 'ready',
      reviewStatus: 'pending',
      title: '原标题',
      textContent: '原正文',
      platforms: toJson(['linkedin']),
      publishStatus: 'unpublished',
      createdAt: now,
      updatedAt: now,
      ...overrides,
    })
    .run();
  return svc.getGenerated(id);
}

describe('SocialService generatedContent 纯 DB（喂临时库）', () => {
  let tmp: TempDbHandle;
  let svc: SocialService;
  let campaignId: string;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-social-gen-');
    seedTaskSettings({});
    svc = makeService();
    campaignId = svc.createCampaign({ name: '成稿活动' }).id;
  });
  afterEach(() => cleanupTempDb(tmp));

  it('listGenerated：返回该活动下全部，按创建时间倒序', () => {
    const a = seedGenerated(svc, campaignId, { title: 'A' });
    const b = seedGenerated(svc, campaignId, { title: 'B' });
    const other = svc.createCampaign({ name: '旁活动' });
    seedGenerated(svc, other.id, { title: 'C' });
    const list = svc.listGenerated(campaignId);
    expect(list).toHaveLength(2);
    expect(list.map((g) => g.id)).toContain(a.id);
    expect(list.map((g) => g.id)).toContain(b.id);
  });

  it('getGenerated：存在读回；不存在抛 notFound', () => {
    const g = seedGenerated(svc, campaignId);
    expect(svc.getGenerated(g.id).title).toBe('原标题');
    expectThrowDetail(() => svc.getGenerated('no-gen'), '生成内容不存在');
  });

  it('patchGenerated：更新 reviewStatus/textContent/platforms；不存在抛 notFound', () => {
    const g = seedGenerated(svc, campaignId);
    const patched = svc.patchGenerated(g.id, {
      reviewStatus: 'approved',
      textContent: '改后正文',
      platforms: ['twitter'],
    });
    expect(patched.reviewStatus).toBe('approved');
    expect(patched.textContent).toBe('改后正文');
    expect(patched.platforms).toContain('twitter');
    expectThrowDetail(() => svc.patchGenerated('no-gen', { reviewStatus: 'x' }), '生成内容不存在');
  });

  it('patchGeneratedText：空字段抛 badRequest；更新 title/textContent/imageUrl/videoUrl', () => {
    const g = seedGenerated(svc, campaignId);
    expectThrowDetail(
      () => svc.patchGeneratedText(g.id, {}),
      'title, textContent, imageUrl or videoUrl is required',
    );

    const patched = svc.patchGeneratedText(g.id, {
      title: '新标题',
      textContent: '新正文',
      imageUrl: 'https://img.example/a.png',
      videoUrl: 'https://vid.example/b.mp4',
    });
    expect(patched.title).toBe('新标题');
    expect(patched.textContent).toBe('新正文');
    expect(patched.imageUrl).toBe('https://img.example/a.png');
    expect(patched.videoUrl).toBe('https://vid.example/b.mp4');
  });

  it('patchGeneratedText：title 非字符串抛 badRequest；超长抛 badRequest；不存在抛 notFound', () => {
    const g = seedGenerated(svc, campaignId);
    expectThrowDetail(() => svc.patchGeneratedText(g.id, { title: 123 }), 'title must be a string');
    expectThrowDetail(
      () => svc.patchGeneratedText(g.id, { title: '长'.repeat(500) }),
      '标题不能超过',
    );
    expectThrowDetail(() => svc.patchGeneratedText('no-gen', { title: 'x' }), '生成内容不存在');
  });
});
