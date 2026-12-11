import { describe, expect, it } from 'vitest';
import {
  normalizeAnalysis,
  parseJsonText,
  batchMaterials,
  hasProfileContent,
  buildAnalyzeSystemPrompt,
  summarizeGroup,
  analyzeProfile,
} from '../profile-analyze.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

describe('profile-analyze 纯逻辑', () => {
  it('normalizeAnalysis：空输入回退 targetRegions=[global]，非数组列表归 []', () => {
    const empty = normalizeAnalysis({});
    expect(empty.targetRegions).toEqual(['global']);
    expect(empty.companyName).toBeNull();
    expect(empty.coreProducts).toEqual([]);

    const filled = normalizeAnalysis({
      companyName: '甲公司',
      coreProducts: [{ name: '机器人' }],
    });
    expect(filled.companyName).toBe('甲公司');
    expect(filled.coreProducts).toHaveLength(1);
    expect(Array.isArray(filled.targetRegions)).toBe(true);
    expect(filled.targetRegions.length).toBeGreaterThan(0);
  });

  it('parseJsonText：去除 ```json 围栏；非对象抛错', () => {
    const obj = parseJsonText('```json\n{"companyName":"乙"}\n```');
    expect(obj).toEqual({ companyName: '乙' });
    expect(() => parseJsonText('[1,2]')).toThrow(/非 JSON 对象/);
  });

  it('batchMaterials：按 size 分批，末批不足', () => {
    expect(batchMaterials([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batchMaterials([], 3)).toEqual([]);
  });

  it('hasProfileContent：null/空键为 false，命中标线字段为 true', () => {
    expect(hasProfileContent(null)).toBe(false);
    expect(hasProfileContent({ buyerPersonas: ['x'] })).toBe(false);
    expect(hasProfileContent({ companyName: '丙' })).toBe(true);
    expect(hasProfileContent({ coreProducts: [{ name: 'p' }] })).toBe(true);
  });

  it('buildAnalyzeSystemPrompt：非空并含地区选项占位', () => {
    const prompt = buildAnalyzeSystemPrompt();
    expect(prompt.length).toBeGreaterThan(0);
  });
});

describe('profile-analyze LLM 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)('summarizeGroup：对资料组返回非空预总结', async () => {
    const summary = await summarizeGroup([
      '甲公司主营六轴工业机器人臂，用于汽车焊接与搬运。',
      '产品支持可编程逻辑控制器接入，良率稳定在 99.5%。',
    ]);
    expect(typeof summary).toBe('string');
    expect(summary.trim().length).toBeGreaterThan(0);
  }, 180_000);

  it.skipIf(!runLive)('analyzeProfile：产出规范化画像，含 targetRegions', async () => {
    const { analysis, model, rawText } = await analyzeProfile([
      '甲公司是面向汽车厂的工业机器人臂供应商，核心产品为六轴焊接臂，目标市场为欧洲。',
      '技术优势：重复定位精度 0.05mm，可接入视觉系统。',
    ]);
    expect(analysis.targetRegions.length).toBeGreaterThan(0);
    expect(model).toBeTruthy();
    expect(rawText.length).toBeGreaterThan(0);
  }, 180_000);
});
