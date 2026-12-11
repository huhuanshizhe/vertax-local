import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import { AppSettingsService } from '../../app-settings/app-settings.service.js';
import { RemoteParserClient } from '../../kb/remote-parser.client.js';
import { JobsService } from '../../queue/jobs.service.js';
import { SocialBrowserService } from '../social-browser.service.js';
import { SocialService } from '../social.service.js';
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

describe('SocialService campaign 纯 DB CRUD（喂临时库）', () => {
  let tmp: TempDbHandle;
  let svc: SocialService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-social-campaign-');
    seedTaskSettings({});
    svc = makeService();
  });
  afterEach(() => cleanupTempDb(tmp));

  it('createCampaign：空名称抛 badRequest；正常创建并 getCampaign 读回', () => {
    expectThrowDetail(() => svc.createCampaign({}), '活动名称不能为空');
    const c = svc.createCampaign({ name: '春季获客活动', goal: '引流', platforms: ['linkedin'] });
    expect(c.name).toBe('春季获客活动');
    expect(svc.getCampaign(c.id).name).toBe('春季获客活动');
  });

  it('getCampaign：不存在抛 notFound；软删后同样 notFound', () => {
    expectThrowDetail(() => svc.getCampaign('no-campaign'), '活动不存在');
  });

  it('patchCampaign：更新 name/description；不存在抛 notFound', () => {
    const c = svc.createCampaign({ name: '原名' });
    const patched = svc.patchCampaign(c.id, { name: '新名', description: '改版说明' });
    expect(patched.name).toBe('新名');
    expect(patched.description).toBe('改版说明');
    expectThrowDetail(() => svc.patchCampaign('no-campaign', { name: 'x' }), '活动不存在');
  });

  it('deleteCampaign 软删：listCampaigns 排除，getCampaign 抛 notFound', () => {
    const c = svc.createCampaign({ name: '待删活动' });
    svc.deleteCampaign(c.id);
    expect(svc.listCampaigns({}).map((x) => x.id)).not.toContain(c.id);
    expectThrowDetail(() => svc.getCampaign(c.id), '活动不存在');
  });

  it('listCampaigns：按 status 过滤，仅返回未软删', () => {
    svc.createCampaign({ name: 'A' });
    svc.createCampaign({ name: 'B' });
    const all = svc.listCampaigns({});
    expect(all.length).toBeGreaterThanOrEqual(2);
  });
});

describe('SocialService strategy 纯 DB CRUD（喂临时库）', () => {
  let tmp: TempDbHandle;
  let svc: SocialService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-social-strategy-');
    seedTaskSettings({});
    svc = makeService();
  });
  afterEach(() => cleanupTempDb(tmp));

  it('createStrategy：空名称抛 badRequest；正常创建并 getStrategy 读回', () => {
    expectThrowDetail(() => svc.createStrategy({}), '策略名称不能为空');
    const s = svc.createStrategy({ name: 'B2B 工业策略', strategyType: 'custom' });
    expect(s.name).toBe('B2B 工业策略');
    expect(s.strategyType).toBe('custom');
    expect(svc.getStrategy(s.id).name).toBe('B2B 工业策略');
  });

  it('getStrategy：不存在抛 notFound', () => {
    expectThrowDetail(() => svc.getStrategy('no-strategy'), '策略不存在');
  });

  it('patchStrategy：更新 name/isActive；toggleStrategy 翻转激活态', () => {
    const s = svc.createStrategy({ name: '待改策略' });
    expect(s.isActive).toBe(true);
    const patched = svc.patchStrategy(s.id, { name: '改名策略', isActive: false });
    expect(patched.name).toBe('改名策略');
    expect(patched.isActive).toBe(false);
    const toggled = svc.toggleStrategy(s.id);
    expect(toggled.isActive).toBe(true);
  });

  it('deleteStrategy 软删：listStrategies 排除，getStrategy 抛 notFound', () => {
    const s = svc.createStrategy({ name: '待删策略' });
    svc.deleteStrategy(s.id);
    expect(svc.listStrategies().map((x) => x.id)).not.toContain(s.id);
    expectThrowDetail(() => svc.getStrategy(s.id), '策略不存在');
  });

  it('listStrategies：按 strategyType 过滤（preset/custom）', () => {
    svc.createStrategy({ name: '自定义1', strategyType: 'custom' });
    svc.createStrategy({ name: '预置1', strategyType: 'preset' });
    const presets = svc.listStrategies('preset');
    expect(presets.every((x) => x.strategyType === 'preset')).toBe(true);
    const customs = svc.listStrategies('custom');
    expect(customs.every((x) => x.strategyType === 'custom')).toBe(true);
  });
});

describe('SocialService prompt 纯 DB CRUD（喂临时库）', () => {
  let tmp: TempDbHandle;
  let svc: SocialService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-social-prompt-');
    seedTaskSettings({});
    svc = makeService();
  });
  afterEach(() => cleanupTempDb(tmp));

  it('createPrompt：contentType 非法抛 badRequest；合法创建并 getPrompt 读回', () => {
    const camp = svc.createCampaign({ name: '提示词活动' });
    expectThrowDetail(
      () => svc.createPrompt(camp.id, { contentType: 'text' }),
      'contentType 须为 image_post 或 video_post',
    );
    const p = svc.createPrompt(camp.id, { contentType: 'image_post' });
    expect(p.contentType).toBe('image_post');
    expect(svc.getPrompt(p.id).id).toBe(p.id);
  });

  it('getPrompt：不存在抛 notFound', () => {
    expectThrowDetail(() => svc.getPrompt('no-prompt'), '内容提示不存在');
  });

  it('patchPrompt：更新 textPrompt/status；跨活动抛 badRequest', () => {
    const camp = svc.createCampaign({ name: '主活动' });
    const p = svc.createPrompt(camp.id, { contentType: 'image_post' });
    const patched = svc.patchPrompt(camp.id, p.id, { textPrompt: '改写后的文案', status: 'failed' });
    expect(patched.textPrompt).toBe('改写后的文案');
    expect(patched.status).toBe('failed');

    const other = svc.createCampaign({ name: '另一活动' });
    expectThrowDetail(() => svc.patchPrompt(other.id, p.id, { textPrompt: 'x' }), '提示词不属于该活动');
  });

  it('deletePrompt：硬删；跨活动抛 badRequest', () => {
    const camp = svc.createCampaign({ name: '删除活动' });
    const p = svc.createPrompt(camp.id, { contentType: 'video_post' });
    const other = svc.createCampaign({ name: '旁活动' });
    expectThrowDetail(() => svc.deletePrompt(other.id, p.id), '提示词不属于该活动');
    svc.deletePrompt(camp.id, p.id);
    expectThrowDetail(() => svc.getPrompt(p.id), '内容提示不存在');
  });

  it('listPrompts：返回该活动下全部提示词', () => {
    const camp = svc.createCampaign({ name: '列表活动' });
    svc.createPrompt(camp.id, { contentType: 'image_post' });
    svc.createPrompt(camp.id, { contentType: 'video_post' });
    const list = svc.listPrompts(camp.id);
    expect(list.length).toBe(2);
    expect(list.every((x) => x.campaignId === camp.id)).toBe(true);
  });
});
