import { describe, expect, it, vi } from 'vitest';
import { JOB_NAMES } from '../../queue/queue.constants.js';
import { registerSocialJobs } from '../social.jobs.js';
import type { SocialService } from '../social.service.js';

/**
 * social.jobs 注册回调单元测试：缺参短路 {skipped:true}，齐全则转发到 SocialService。
 * processor 用对象捕获 handler，service 方法全部 vi.fn，不连队列/DB。
 */
describe('registerSocialJobs 回调短路与转发', () => {
  function buildHooks() {
    const handlers: Record<string, (job: unknown) => unknown> = {};
    const processor = {
      register: (name: string, fn: (job: unknown) => unknown) => {
        handlers[name] = fn;
      },
    };
    const social = {
      handlePromptJob: vi.fn(async (..._args: unknown[]) => 'prompt-result'),
      handleContentJob: vi.fn(async (..._args: unknown[]) => 'content-result'),
      executeBrowserPublish: vi.fn(async (..._args: unknown[]) => 'publish-result'),
    } as unknown as SocialService;
    registerSocialJobs(processor, social);
    return { handlers, social };
  }

  it('SOCIAL_PROMPT：缺 campaignId 或 promptId 短路，齐全转发 handlePromptJob', async () => {
    const { handlers, social } = buildHooks();
    const run = handlers[JOB_NAMES.SOCIAL_PROMPT]!;

    expect(await run({ data: { promptId: 'p-1' } })).toEqual({ skipped: true });
    expect(await run({ data: { campaignId: 'c-1' } })).toEqual({ skipped: true });
    expect(social.handlePromptJob).not.toHaveBeenCalled();

    const out = await run({ data: { campaignId: 'c-1', promptId: 'p-1' } });
    expect(out).toBe('prompt-result');
    expect(social.handlePromptJob).toHaveBeenCalledWith('c-1', 'p-1');
  });

  it('SOCIAL_CONTENT：缺 campaignId 或 generatedContentId 短路，齐全转发 handleContentJob（promptId 透传）', async () => {
    const { handlers, social } = buildHooks();
    const run = handlers[JOB_NAMES.SOCIAL_CONTENT]!;

    expect(await run({ data: { generatedContentId: 'g-1' } })).toEqual({ skipped: true });
    expect(await run({ data: { campaignId: 'c-1' } })).toEqual({ skipped: true });
    expect(social.handleContentJob).not.toHaveBeenCalled();

    await run({ data: { campaignId: 'c-1', generatedContentId: 'g-1', promptId: 'p-9' } });
    expect(social.handleContentJob).toHaveBeenCalledWith('c-1', 'g-1', 'p-9');

    await run({ data: { campaignId: 'c-1', generatedContentId: 'g-1' } });
    expect(social.handleContentJob).toHaveBeenCalledWith('c-1', 'g-1', undefined);
  });

  it('SOCIAL_PUBLISH：缺 generatedContentId 短路，齐全转发 executeBrowserPublish 并归一 platforms', async () => {
    const { handlers, social } = buildHooks();
    const run = handlers[JOB_NAMES.SOCIAL_PUBLISH]!;

    expect(await run({ data: {} })).toEqual({ skipped: true });
    expect(social.executeBrowserPublish).not.toHaveBeenCalled();

    await run({ data: { generatedContentId: 'g-1', platforms: ['LinkedIn', '  ', 'X'] } });
    expect(social.executeBrowserPublish).toHaveBeenCalledWith('g-1', ['LinkedIn', 'X']);

    await run({ data: { generatedContentId: 'g-2' } });
    expect(social.executeBrowserPublish).toHaveBeenCalledWith('g-2', undefined);
  });
});
