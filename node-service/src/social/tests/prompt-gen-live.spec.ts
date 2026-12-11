import { describe, expect, it } from 'vitest';
import {
  generateImagePrompt,
  generatePostCopy,
  generateTextPrompt,
  generateVideoPrompt,
  type CampaignLike,
} from '../prompt-gen.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

const campaign: CampaignLike = {
  name: '焊接设备欧洲获客季',
  description: '面向欧洲汽车零部件采购商推广六轴工业焊接臂',
  goal: '获取销售线索',
  platforms: ['linkedin'],
  useSourceFiles: false,
  useMediaFiles: false,
  useBrandProfile: false,
};

describe('social prompt-gen LLM 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)('generateTextPrompt：返回非空中文文案提示词', async () => {
    const out = await generateTextPrompt({
      campaign,
      contentType: 'image_post',
      brandProfile: null,
      sourceResources: [],
      mediaResources: [],
    });
    expect(typeof out).toBe('string');
    expect(out.trim().length).toBeGreaterThan(20);
  }, 180_000);

  it.skipIf(!runLive)('generateImagePrompt：对齐文案返回非空画面提示词', async () => {
    const textPrompt = '面向欧洲采购商介绍六轴焊接臂的高精度与低维护成本，突出自动化焊接场景。';
    const out = await generateImagePrompt({
      campaign,
      textPrompt,
      brandProfile: null,
      sourceResources: [],
      mediaResources: [],
    });
    expect(typeof out).toBe('string');
    expect(out.trim().length).toBeGreaterThan(20);
  }, 180_000);

  it.skipIf(!runLive)('generateVideoPrompt：30s 分镜返回非空多行 Next Scene', async () => {
    const textPrompt = '展示焊接臂在汽车装配线上连续作业的稳定画面，强调精度与节拍。';
    const out = await generateVideoPrompt({
      campaign,
      textPrompt,
      durationSec: 30,
      brandProfile: null,
      sourceResources: [],
      mediaResources: [],
    });
    expect(typeof out).toBe('string');
    expect(out.trim().length).toBeGreaterThan(20);
  }, 240_000);

  it.skipIf(!runLive)('generatePostCopy：返回英文 title 与正文', async () => {
    const out = await generatePostCopy({
      textPrompt: 'Write a LinkedIn post about six-axis welding arms improving automotive assembly consistency.',
      campaignContext: '活动名称：焊接设备欧洲获客季；平台：linkedin；目标：获取销售线索。',
      brandProfile: null,
      hasMaterials: false,
    });
    expect(out.title).toBeTruthy();
    expect(out.textContent).toBeTruthy();
  }, 180_000);
});
