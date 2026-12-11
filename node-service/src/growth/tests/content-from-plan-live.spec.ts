import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import {
  cleanupTempDb,
  hasLlmKey,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';
import { generateContentFieldsFromPlan } from '../content-generate.js';

const runLive = hasLlmKey();

/**
 * generateContentFieldsFromPlan 主流程真跑（用户已授权少量 token）。
 * 喂临时库：companyProfile（企业背景）+ contentPlans 一行 status='ready'（含目标关键词）。
 * evidenceIds 留空；内部转调 runSeoGeoPipeline 五段产出正文与 SEO 字段。
 * 无 OPENAI/LLM key 时自动 skip。
 */
describe('growth generateContentFieldsFromPlan 主流程真跑（守门：无 key 跳过）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-cfromplan-');
    seedTaskSettings({});
    const now = new Date().toISOString();
    getDb()
      .insert(schema.companyProfile)
      .values({
        id: 'cp-1',
        profileKey: 'default',
        companyName: 'Vertax Robotics',
        companyIntro: '工业六轴焊接机械臂制造商，面向欧洲汽车零部件供应商。',
        coreProducts: JSON.stringify([{ name: '六轴焊接机械臂' }, { name: '焊接工作站' }]),
        techAdvantages: JSON.stringify([{ title: '±0.02mm 重复定位精度' }, { title: '本地售后响应' }]),
        scenarios: JSON.stringify(['汽车零部件焊接产线']),
        differentiators: JSON.stringify(['欧洲本地备件仓']),
        targetIndustries: JSON.stringify(['汽车制造', '金属加工']),
        targetRegions: JSON.stringify(['德国', '法国', '意大利']),
        buyerPersonas: JSON.stringify([
          {
            role: 'Procurement Manager',
            title: '采购经理',
            concerns: ['供应商可靠性', '总拥有成本', '交付周期'],
          },
        ]),
        painPoints: JSON.stringify([]),
        buyingTriggers: JSON.stringify([]),
        analysisSource: 'manual',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    getDb()
      .insert(schema.contentPlans)
      .values({
        id: 'plan-1',
        title: '欧洲市场焊接机器人内容规划',
        targetKeywords: JSON.stringify(['six-axis industrial welding robot']),
        intent: 'commercial',
        cta: null,
        notes: '面向欧洲采购经理，突出可靠性与总拥有成本。',
        targetPersonaRef: 'Procurement Manager',
        evidenceIds: JSON.stringify([]),
        sourceTopicItemId: '0:0',
        status: 'ready',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(() => cleanupTempDb(tmp));

  it.skipIf(!runLive)(
    '读 ready 规划生成正文与 SEO 字段，返回 ContentFromPlanResult',
    async () => {
      const result = await generateContentFieldsFromPlan('plan-1');

      expect(result.plan_id).toBe('plan-1');
      expect(result.status).toBe('draft');
      expect(result.generated_by).toBe('ai');

      expect(result.title.trim().length).toBeGreaterThan(0);
      expect(result.content.trim().length).toBeGreaterThan(200);
      expect(result.meta_title).toBeTruthy();
      expect(result.meta_description).toBeTruthy();
      expect(Array.isArray(result.keywords)).toBe(true);
      expect(result.keywords!.length).toBeGreaterThan(0);
      expect(result.ai_metadata).toBeTypeOf('object');
      expect(result.ai_metadata.wordCount).toBeGreaterThan(0);
    },
    300_000,
  );
});
