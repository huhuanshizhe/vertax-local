import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { AppSettingsService } from '../../app-settings/app-settings.service.js';
import { RemoteParserClient } from '../../kb/remote-parser.client.js';
import { JobsService } from '../../queue/jobs.service.js';
import { JOB_NAMES } from '../../queue/queue.constants.js';
import { SocialBrowserService } from '../social-browser.service.js';
import { SocialService } from '../social.service.js';
import { getDb, schema } from '../../db/index.js';
import { toJson, nowIso } from '../../common/json.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

async function expectDetail(p: Promise<unknown>, detail: string): Promise<void> {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err, '应抛出错误').toBeDefined();
  const d = (err as { response?: { detail?: string } })?.response?.detail ?? String(err);
  expect(String(d)).toContain(detail);
}

function makeService(enqueue: ReturnType<typeof vi.fn>): SocialService {
  const jobs = { enqueue } as unknown as JobsService;
  return new SocialService(
    jobs,
    undefined as unknown as RemoteParserClient,
    undefined as unknown as SocialBrowserService,
    undefined as unknown as AppSettingsService,
  );
}

function seedPrompt(
  campaignId: string,
  overrides: Partial<typeof schema.contentPrompt.$inferInsert> = {},
): string {
  const id = `p-${Math.random().toString(36).slice(2, 10)}`;
  const now = nowIso();
  getDb()
    .insert(schema.contentPrompt)
    .values({
      id,
      campaignId,
      contentType: 'image_post',
      status: 'completed',
      textPrompt: '焊接机器人选型提示词',
      platforms: toJson(['linkedin']),
      generated: false,
      contentStatus: 'pending',
      scheduledAt: null,
      taskId: null,
      error: null,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    })
    .run();
  return id;
}

describe('SocialService enqueueContentForPrompt 成稿入队编排（临时库）', () => {
  let tmp: TempDbHandle;
  let enqueue: ReturnType<typeof vi.fn>;
  let svc: SocialService;
  let campaignId: string;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-social-enq-');
    seedTaskSettings({});
    enqueue = vi.fn(async () => ({ id: 'noop-1' }));
    svc = makeService(enqueue);
    campaignId = svc.createCampaign({ name: '成稿活动' }).id;
  });

  afterEach(() => cleanupTempDb(tmp));

  it('校验：prompt.status 非 completed 抛“尚未就绪”', async () => {
    const promptId = seedPrompt(campaignId, { status: 'failed' });
    await expectDetail(
      svc.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true }),
      '提示词尚未就绪',
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('校验：prompt 不属于该活动抛“不属于该活动”', async () => {
    const other = svc.createCampaign({ name: '旁活动' }).id;
    const promptId = seedPrompt(other);
    await expectDetail(
      svc.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true }),
      '不属于该活动',
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('校验：contentStatus=generating 抛“正在生成中”', async () => {
    const promptId = seedPrompt(campaignId, { contentStatus: 'generating' });
    await expectDetail(
      svc.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true }),
      '正在生成中',
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('校验：allowPendingOnly 下已 completed 抛“已生成过”', async () => {
    const promptId = seedPrompt(campaignId, { generated: true, contentStatus: 'completed' });
    await expectDetail(
      svc.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true }),
      '已生成过',
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('成功：新建 GC 置 generating、写 taskId、prompt 转 generating，enqueue SOCIAL_CONTENT', async () => {
    enqueue.mockResolvedValue({ id: 'real-job-9' });
    const promptId = seedPrompt(campaignId);

    const gc = await svc.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true });

    expect(gc.status).toBe('generating');
    expect(gc.taskId).toBe('real-job-9');
    expect(enqueue).toHaveBeenCalledWith(JOB_NAMES.SOCIAL_CONTENT, {
      campaignId,
      generatedContentId: gc.id,
      promptId,
    });

    const promptRow = getDb()
      .select()
      .from(schema.contentPrompt)
      .where(eq(schema.contentPrompt.id, promptId))
      .get();
    expect(promptRow!.contentStatus).toBe('generating');
    expect(promptRow!.taskId).toBe('real-job-9');
  });

  it('入队返回 noop jobId 时回滚 prompt 为 pending 并抛“内容生成入队失败”', async () => {
    enqueue.mockResolvedValue({ id: 'noop-1' });
    const promptId = seedPrompt(campaignId);

    await expectDetail(
      svc.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true }),
      '内容生成入队失败',
    );

    const promptRow = getDb()
      .select()
      .from(schema.contentPrompt)
      .where(eq(schema.contentPrompt.id, promptId))
      .get();
    expect(promptRow!.contentStatus).toBe('pending');
    expect(promptRow!.taskId).toBeNull();
  });
});
