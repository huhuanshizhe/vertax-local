import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import {
  cleanupTempDb,
  hasLlmKey,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';
import { generatePlanFromSelection } from '../plan-generate.js';

const runLive = hasLlmKey();

/**
 * generatePlanFromSelection 主流程真跑（用户已授权少量 token）。
 * 喂临时库：companyProfile（含 ICP）+ growthTopicClusters（一条可命中的 contentMap 方向）。
 * 内部两次 LLM：generateTempKeywords（临时切入词）+ callPlanLlm（规划字段）。
 * 无 OPENAI/LLM key 时自动 skip。
 */
describe('growth generatePlanFromSelection 主流程真跑（守门：无 key 跳过）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-plangen-');
    seedTaskSettings({});
    const now = new Date().toISOString();
    getDb()
      .insert(schema.companyProfile)
      .values({
        id: 'cp-1',
        profileKey: 'default',
        companyName: 'Vertax Robotics',
        companyIntro: '工业六轴焊接机械臂制造商，面向欧洲汽车零部件供应商。',
        coreProducts: JSON.stringify(['六轴焊接机械臂', '焊接工作站']),
        techAdvantages: JSON.stringify(['±0.02mm 重复定位精度', '本地售后响应']),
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
      .insert(schema.growthTopicClusters)
      .values({
        id: 'tc-1',
        profileKey: 'default',
        content: JSON.stringify({
          topicCluster: {
            clusters: [
              {
                pillar: '焊接机器人供应商选型',
                contentMap: [
                  {
                    title: '采购经理评估焊接机器人供应商的关键维度',
                    targetRole: 'Procurement Manager',
                    briefGoal: '帮助采购经理形成焊接机器人供应商对比框架。',
                    targetQuestion: '采购经理如何比较焊接机器人供应商并控制总拥有成本？',
                    funnel: 'MOFU',
                    type: 'BuyingGuide',
                    intent: 'commercial',
                  },
                ],
              },
            ],
          },
        }),
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(() => cleanupTempDb(tmp));

  it.skipIf(!runLive)(
    '按选中画像与内容方向生成规划字段，返回绑定 ICP 的 GeneratedPlanFields',
    async () => {
      const fields = await generatePlanFromSelection({
        persona_ref: 'Procurement Manager',
        topic_item_id: '0:0',
      });

      expect(fields.title).toBeTypeOf('string');
      expect(fields.title!.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(fields.target_keywords)).toBe(true);
      expect(fields.target_keywords!.length).toBeGreaterThan(0);
      expect(fields.target_persona_ref).toBe('Procurement Manager');
      expect(fields.source_topic_item_id).toBe('0:0');
      expect(fields.status).toBe('in_progress');
      expect(fields.intent).toBeTypeOf('string');
      expect(fields.intent!.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(fields.evidence_ids)).toBe(true);
    },
    240_000,
  );
});
