import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamableFile } from '@nestjs/common';
import { SocialController } from '../social.controller.js';

/**
 * SocialController 路由层单元测试：直接实例化，mock SocialService / SocialBrowser。
 * 只测内联返回、校验抛错、字段映射与分支；不起 Nest、不连 DB、不发外网。
 */
describe('SocialController 路由层', () => {
  function build() {
    const service = {
      // 内联/分支涉及
      publishConfigSave: vi.fn(async () => 'pc-save'),
      uploadSocialAsset: vi.fn(async () => 'asset'),
      parseUploadedFile: vi.fn(async () => 'parsed'),
      importLocalAsset: vi.fn(async () => 'imported'),
      listCampaigns: vi.fn(async () => []),
      getGenerated: vi.fn(),
      regenerateContentForPrompt: vi.fn(async () => 'regen'),
      generateNow: vi.fn(async () => 'now'),
      patchGenerated: vi.fn(async () => 'patched'),
      startBrowserPublish: vi.fn(async () => 'published'),
      getPlatformPublishLog: vi.fn(async () => 'log'),
      createStrategy: vi.fn(async () => 'strategy'),
      getAssetFilePayload: vi.fn(() => ({ mimeType: 'image/png', fileName: 'a.png', path: '/f/a.png' })),
      openFileStream: vi.fn(() => 'stream'),
      // 纯转发抽样
      getCampaign: vi.fn(async () => 'campaign'),
      createCampaign: vi.fn(async () => 'created'),
      listGenerated: vi.fn(async () => []),
      getGeneratedContent: vi.fn(async () => 'g'),
    };
    const browser = {
      getBrowserStatus: vi.fn(() => ({ running: false })),
    };
    const controller = new SocialController(
      service as never,
      browser as never,
    );
    return { controller, service, browser };
  }

  afterEach(() => vi.unstubAllGlobals());

  it('publishTest：内联返回 {ok:true, platform}，缺省 platform 为 null', () => {
    const { controller } = build();
    expect(controller.publishTest({ platform: 'LinkedIn' })).toEqual({ ok: true, platform: 'LinkedIn' });
    expect(controller.publishTest({})).toEqual({ ok: true, platform: null });
  });

  it('publishResults：内联回显 {id, results}', () => {
    const { controller } = build();
    expect(controller.publishResults('gc-1', { a: 1 })).toEqual({ id: 'gc-1', results: { a: 1 } });
  });

  it('aiStrategy：包装为 createStrategy({name:"AI 策略", description: prompt})', () => {
    const { controller, service } = build();
    controller.aiStrategy({ prompt: '出海焊接单元策略' });
    expect(service.createStrategy).toHaveBeenCalledWith({
      name: 'AI 策略',
      description: '出海焊接单元策略',
    });
  });

  it('assetsUpload：无 buffer 抛 badRequest；正常组装 uploadSocialAsset 入参', () => {
    const { controller, service } = build();
    expect(() => controller.assetsUpload({ buffer: undefined }, {})).toThrow();

    controller.assetsUpload(
      { originalname: 'a.png', mimetype: 'image/png', buffer: Buffer.from('xx') },
      { title: '封面' },
    );
    expect(service.uploadSocialAsset).toHaveBeenCalledWith({
      fileName: 'a.png',
      contentType: 'image/png',
      fileBytes: Buffer.from('xx'),
      title: '封面',
    });
  });

  it('fileParse：透传文件给 parseUploadedFile', () => {
    const { controller, service } = build();
    const file = { originalname: 'd.pdf', mimetype: 'application/pdf', buffer: Buffer.from('p') };
    controller.fileParse(file);
    expect(service.parseUploadedFile).toHaveBeenCalledWith(expect.objectContaining({ originalname: 'd.pdf' }));
  });

  it('importLocal：空 path 抛 badRequest；正常传 path 与 title', () => {
    const { controller, service } = build();
    expect(() => controller.importLocal({ path: '   ' })).toThrow();
    controller.importLocal({ path: '/tmp/a.png', title: '图' });
    expect(service.importLocalAsset).toHaveBeenCalledWith('/tmp/a.png', '图');
  });

  it('campaigns：offset/limit 空串归一 undefined，否则转 Number', () => {
    const { controller, service } = build();
    controller.campaigns(undefined, '', '');
    expect(service.listCampaigns).toHaveBeenCalledWith({ status: undefined, offset: undefined, limit: undefined });

    controller.campaigns('active', '10', '20');
    expect(service.listCampaigns).toHaveBeenCalledWith({ status: 'active', offset: 10, limit: 20 });
  });

  it('retryGenerated：有 promptId 走 regenerateContentForPrompt，无则走 generateNow', async () => {
    const { controller, service } = build();
    service.getGenerated.mockReturnValue({ campaignId: 'c1', promptId: 'p1' });
    await controller.retryGenerated('gc-1');
    expect(service.regenerateContentForPrompt).toHaveBeenCalledWith('c1', 'p1');
    expect(service.generateNow).not.toHaveBeenCalled();

    service.getGenerated.mockReturnValue({ campaignId: 'c2', promptId: null });
    await controller.retryGenerated('gc-2');
    expect(service.generateNow).toHaveBeenCalledWith('c2');
  });

  it('reviewGenerated / scheduleGenerated / accountGroupGenerated：camel 与 snake 字段都映射到 patchGenerated', () => {
    const { controller, service } = build();
    controller.reviewGenerated('gc-1', { reviewStatus: 'approved' });
    expect(service.patchGenerated).toHaveBeenCalledWith('gc-1', { reviewStatus: 'approved' });

    controller.reviewGenerated('gc-1', { review_status: 'rejected' });
    expect(service.patchGenerated).toHaveBeenCalledWith('gc-1', { reviewStatus: 'rejected' });

    controller.scheduleGenerated('gc-1', { scheduledAt: 't1' });
    expect(service.patchGenerated).toHaveBeenCalledWith('gc-1', { scheduledAt: 't1' });
    controller.scheduleGenerated('gc-1', { scheduled_at: 't2' });
    expect(service.patchGenerated).toHaveBeenCalledWith('gc-1', { scheduledAt: 't2' });

    controller.accountGroupGenerated('gc-1', { accountGroupId: 'g1' });
    expect(service.patchGenerated).toHaveBeenCalledWith('gc-1', { accountGroupId: 'g1' });
    controller.accountGroupGenerated('gc-1', { account_group_id: 'g2' });
    expect(service.patchGenerated).toHaveBeenCalledWith('gc-1', { accountGroupId: 'g2' });
  });

  it('startPublish：accountGroupId(camel/snake) 与 platforms 归一后透传 startBrowserPublish', () => {
    const { controller, service } = build();
    controller.startPublish('gc-1', { accountGroupId: 'g1', platforms: ['LinkedIn', 'X'] });
    expect(service.startBrowserPublish).toHaveBeenCalledWith('gc-1', {
      accountGroupId: 'g1',
      platforms: ['LinkedIn', 'X'],
    });

    controller.startPublish('gc-2', { account_group_id: 'g2' });
    expect(service.startBrowserPublish).toHaveBeenCalledWith('gc-2', { accountGroupId: 'g2', platforms: undefined });
  });

  it('mediaProxy：空 url / 非法 URL / 非 http(s) 抛 badRequest；fetch 非 ok 抛错', async () => {
    const { controller } = build();
    const res = { setHeader: vi.fn() };
    await expect(controller.mediaProxy('', res as never)).rejects.toThrow();
    await expect(controller.mediaProxy('not a url', res as never)).rejects.toThrow();
    await expect(controller.mediaProxy('ftp://x.com/a.png', res as never)).rejects.toThrow();

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));
    await expect(controller.mediaProxy('https://x.com/a.png', res as never)).rejects.toThrow();
  });

  it('mediaProxy：成功时 setHeader 并返回 StreamableFile', async () => {
    const { controller } = build();
    const res = { setHeader: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: (k: string) => (k === 'content-type' ? 'image/png' : 'no-store') },
      arrayBuffer: async () => new ArrayBuffer(8),
    })));
    const out = await controller.mediaProxy('https://x.com/a.png', res as never);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'image/png');
    expect(out).toBeInstanceOf(StreamableFile);
  });

  it('纯转发抽样：getCampaign / createCampaign / listGenerated 透传参数与返回', async () => {
    const { controller, service } = build();
    service.getCampaign.mockResolvedValue('campaign');
    expect(await controller.campaign('c1')).toBe('campaign');
    expect(service.getCampaign).toHaveBeenCalledWith('c1');

    service.createCampaign.mockResolvedValue('created');
    expect(await controller.createCampaign({ title: 'T' })).toBe('created');
    expect(service.createCampaign).toHaveBeenCalledWith({ title: 'T' });

    service.listGenerated.mockResolvedValue([]);
    expect(await controller.generated('c1')).toEqual([]);
    expect(service.listGenerated).toHaveBeenCalledWith('c1');
  });
});
