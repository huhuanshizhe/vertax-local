import { describe, expect, it } from 'vitest';
import {
  listBuyerPersonas,
  findPersonaByRef,
  resolvePersonaRole,
  countIcpContentCoverage,
  ensureIcpContentCoverage,
} from '../buyer-personas.js';

const P1 = { role: '采购经理', title: '采购总监', name: '张三', concerns: ['价格', '交付'] };
const P2 = { role: '技术负责人', title: 'CTO', name: '李四', concerns: ['集成'] };

describe('buyer-personas', () => {
  it('listBuyerPersonas：非数组返回 []，过滤非对象项', () => {
    expect(listBuyerPersonas(null)).toEqual([]);
    expect(listBuyerPersonas([P1, 'x', null, P2])).toHaveLength(2);
  });

  it('findPersonaByRef：按 index/role/title/name 命中；空 ref 与找不到抛错', () => {
    const personas = [P1, P2];
    expect(findPersonaByRef(personas, '0')).toBe(P1);
    expect(findPersonaByRef(personas, '采购经理')).toBe(P1);
    expect(findPersonaByRef(personas, 'CTO')).toBe(P2);
    expect(findPersonaByRef(personas, '李四')).toBe(P2);
    expect(() => findPersonaByRef(personas, '')).toThrow(/ref is required/);
    expect(() => findPersonaByRef(personas, '不存在')).toThrow(/not found/);
  });

  it('resolvePersonaRole：无 personas 回退 raw；精确命中 role；无匹配回退首个', () => {
    expect(resolvePersonaRole('raw-input', [])).toBe('raw-input');
    expect(resolvePersonaRole('', [P1])).toBe('采购经理');
    expect(resolvePersonaRole('技术负责人', [P1, P2])).toBe('技术负责人');
    expect(resolvePersonaRole('完全陌生', [P1, P2])).toBe('采购经理');
  });

  it('countIcpContentCoverage：统计各 role 在 contentMap 的 targetRole 次数', () => {
    const content = {
      topicCluster: {
        clusters: [
          { contentMap: [{ targetRole: '采购经理' }, { targetRole: '采购经理' }, { targetRole: '技术负责人' }] },
        ],
      },
    };
    const cov = countIcpContentCoverage(content, [P1, P2]);
    expect(cov['采购经理']).toBe(2);
    expect(cov['技术负责人']).toBe(1);
  });

  it('ensureIcpContentCoverage：缺内容方向的 role 自动补 3 条并告警', () => {
    const content = { topicCluster: { clusters: [] } };
    const { content: out, warnings } = ensureIcpContentCoverage(content, [P1], ['ev-1']);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('采购经理');
    const clusters = (out.topicCluster as Record<string, unknown>).clusters as Record<string, unknown>[];
    const items = clusters[0].contentMap as Record<string, unknown>[];
    expect(items).toHaveLength(3);
    expect(items[0].targetRole).toBe('采购经理');
    expect((out.icpCoverageMeta as Record<string, unknown>).autoFilledRoles).toEqual(['采购经理']);
  });

  it('ensureIcpContentCoverage：无 personas 原样返回、无告警', () => {
    const content = { topicCluster: { clusters: [] } };
    const r = ensureIcpContentCoverage(content, []);
    expect(r.warnings).toEqual([]);
    expect(r.content).toBe(content);
  });
});
