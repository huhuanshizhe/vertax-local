import { describe, expect, it } from 'vitest';
import { serializeCandidate, serializeCandidateDetail } from '../radar.serialize.js';

type CandidateRow = Parameters<typeof serializeCandidate>[0];

const baseRow = {
  id: 'cand-1',
  companyName: 'WeldTech GmbH',
  companyNameZh: null,
  companyNameEn: null,
  status: 'pending_enrichment',
  website: 'https://weldtech.example',
  country: 'Germany',
  countryIso: 'DE',
  countryDisplayName: null,
  city: 'Berlin',
  cityNormalized: null,
  matchReasons: '["needs welding cell","EV line"]',
  dataGaps: '[]',
  emails: '["info@weldtech.example"]',
  phones: '[]',
  rawPayload:
    '{"intelligence":{"funding":{"summary":"Series A 2023"},"news":{"summary":"New cell launch"},"competitors":{"summary":"Rival X"}},"opportunities":[{"title":"contract"}]}',
  tier: 'A',
} as unknown as CandidateRow;

describe('radar.serialize 数据映射', () => {
  it('serializeCandidate：解析 JSON 列，空名回退公司名', () => {
    const out = serializeCandidate(baseRow);
    expect(out.id).toBe('cand-1');
    expect(out.matchReasons).toEqual(['needs welding cell', 'EV line']);
    expect(out.emails).toEqual(['info@weldtech.example']);
    expect(out.companyNameZh).toBe('WeldTech GmbH');
    expect(typeof out.tier).toBe('string');
  });

  it('serializeCandidateDetail：提取情报摘要与机会', () => {
    const out = serializeCandidateDetail(baseRow);
    expect(out.intelligence.fundingSummary).toBe('Series A 2023');
    expect(out.intelligence.newsSummary).toBe('New cell launch');
    expect(out.intelligence.competitorsSummary).toBe('Rival X');
    expect(Array.isArray(out.opportunities)).toBe(true);
    expect(out.opportunities).toHaveLength(1);
  });
});
