import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import {
  cleanupTempDb,
  hasLlmKey,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';
import { syncTopicClusterFromKnowledge } from '../topic-sync.js';

const runLive = hasLlmKey();

/**
 * syncTopicClusterFromKnowledge 主流程真跑（用户已授权少量 token）。
 * 喂临时库一行 companyProfile（含非空 buyerPersonas ICP），evidence 留空。
 * 内部一次 chatJsonSchema（300s 超时），再经绑定角色与 ICP 覆盖补全。
 * 无 OPENAI/LLM key 时自动 skip。
 */
describe('growth syncTopicClusterFromKnowledge 主流程真跑（守门：无 key 跳过）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-topicsync-');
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
  });

  afterEach(() => cleanupTempDb(tmp));

  it.skipIf(!runLive)(
    '读 ICP 生成 Topic Cluster JSON，返回绑定角色后的 content 与 source_meta',
    async () => {
      const { content, source_meta } = await syncTopicClusterFromKnowledge();

      // content 经 normalize + 绑定 buyer role + ICP 覆盖补全，应含 topicCluster
      expect(content).toBeTypeOf('object');
      expect(content.topicCluster).toBeTypeOf('object');
      const tc = content.topicCluster as Record<string, unknown>;
      expect(Array.isArray(tc.clusters)).toBe(true);
      expect((tc.clusters as unknown[]).length).toBeGreaterThan(0);

      // source_meta 记录同步时间、模型与覆盖元信息
      expect(source_meta.syncedAt).toBeTypeOf('string');
      expect(source_meta.syncedAt.trim().length).toBeGreaterThan(0);
      expect(source_meta.model).toBeTypeOf('string');
      expect(source_meta.model!.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(source_meta.icpCoverageWarnings)).toBe(true);
      expect(Array.isArray(source_meta.icpAutoFilledRoles)).toBe(true);
      expect(source_meta.evidenceCount).toBe(0);
      expect(source_meta.focusSegment).toBeNull();
    },
    300_000,
  );
});
