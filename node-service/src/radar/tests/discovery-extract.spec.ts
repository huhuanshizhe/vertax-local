import { describe, expect, it } from 'vitest';
import { buildProfileSummary, extractCandidatesWithLlm } from '../discovery-extract.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

describe('discovery-extract 纯逻辑', () => {
  it('buildProfileSummary：序列化档案关键字段', () => {
    const summary = JSON.parse(
      buildProfileSummary({
        companyName: '甲公司',
        companyIntro: '工业机器人臂供应商',
        coreProducts: [{ name: '六轴焊接臂' }],
        targetRegions: ['eu'],
      }),
    ) as Record<string, unknown>;
    expect(summary.companyName).toBe('甲公司');
    expect(summary.coreProducts).toHaveLength(1);
    expect(summary.targetRegions).toEqual(['eu']);
  });

  it('extractCandidatesWithLlm：空搜索结果直接返回 []，不发请求', async () => {
    const out = await extractCandidatesWithLlm({}, []);
    expect(out).toEqual([]);
  });
});

describe('extractCandidatesWithLlm LLM 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)('从模拟搜索结果中解析候选数组', async () => {
    const candidates = await extractCandidatesWithLlm(
      {
        companyIntro: '面向汽车厂的工业机器人臂供应商，目标欧洲市场。',
        coreProducts: [{ name: '六轴焊接臂' }],
      },
      [
        {
          title: 'WeldTech GmbH — robotic welding cells for EV assembly',
          url: 'https://weldtech.example',
          snippet: 'German maker of six-axis welding cells for mixed-model EV lines.',
        },
        {
          title: 'AutoFab SpA — body panel stamping supplier',
          url: 'https://autofab.example',
          snippet: 'Italian stamping supplier for European OEMs, no robotic arm line.',
        },
      ],
    );
    expect(Array.isArray(candidates)).toBe(true);
  }, 180_000);
});
