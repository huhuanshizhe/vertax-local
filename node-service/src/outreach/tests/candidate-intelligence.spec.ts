import { describe, expect, it } from 'vitest';
import {
  readCandidateIntelligencePayload,
  resolveOpportunitySearchNameForCandidate,
} from '../candidate-intelligence.js';

describe('resolveOpportunitySearchNameForCandidate 优先级', () => {
  it('优先返回 companyNameEn', () => {
    const name = resolveOpportunitySearchNameForCandidate({
      companyNameEn: 'WeldTech GmbH',
      companyName: '焊技公司',
    } as never);
    expect(name).toBe('WeldTech GmbH');
  });

  it('无英文名时回退到 companyName', () => {
    const name = resolveOpportunitySearchNameForCandidate({
      companyNameEn: '',
      companyName: '焊技公司',
      companyNameZh: '焊技中文',
    } as never);
    expect(name).toBe('焊技公司');
  });

  it('全空时回退空串', () => {
    const name = resolveOpportunitySearchNameForCandidate({
      companyName: '   ',
    } as never);
    expect(name).toBe('');
  });
});

describe('readCandidateIntelligencePayload 解析', () => {
  it('从 rawPayload 抽取 intelligence/opportunities/activityScore/sourceErrors', () => {
    const out = readCandidateIntelligencePayload({
      rawPayload: JSON.stringify({
        intelligence: { summary: '背景' },
        opportunities: [{ title: '订单' }],
        activityScore: { overallScore: 0.7 },
        intelligenceMeta: { sourceErrors: { exa: 'quota' } },
      }),
    } as never);
    expect(out.intelligence).toEqual({ summary: '背景' });
    expect(out.opportunities).toHaveLength(1);
    expect(out.activityScore).toEqual({ overallScore: 0.7 });
    expect(out.sourceErrors).toEqual({ exa: 'quota' });
  });

  it('空 rawPayload / 字段缺失时全部回退空结构', () => {
    const out = readCandidateIntelligencePayload({ rawPayload: '' } as never);
    expect(out.intelligence).toEqual({});
    expect(out.opportunities).toEqual([]);
    expect(out.activityScore).toEqual({});
    expect(out.sourceErrors).toEqual({});
  });

  it('opportunities 非数组时回退 []', () => {
    const out = readCandidateIntelligencePayload({
      rawPayload: JSON.stringify({ opportunities: 'not-an-array' }),
    } as never);
    expect(out.opportunities).toEqual([]);
  });
});
