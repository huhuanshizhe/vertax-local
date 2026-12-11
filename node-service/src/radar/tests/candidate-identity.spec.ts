import { describe, expect, it } from 'vitest';
import {
  normalizeText,
  detectLanguageBucket,
  extractRootDomain,
  buildCandidateHash,
  getCandidateEffectiveCountryIso,
  normalizeCountry,
  normalizeCity,
} from '../candidate-identity.js';

describe('candidate-identity 纯函数', () => {
  it('normalizeText：去公司后缀、小写、压缩空白与标点', () => {
    expect(normalizeText('Acme GmbH')).toBe('acme');
    expect(normalizeText('  Beta   Systems ')).toBe('beta systems');
    expect(normalizeText(null)).toBe('');
  });

  it('detectLanguageBucket：区分 zh / en / mixed / unknown', () => {
    expect(detectLanguageBucket('你好公司')).toBe('zh');
    expect(detectLanguageBucket('Acme Corp')).toBe('en');
    expect(detectLanguageBucket('机器人 Robot')).toBe('mixed');
    expect(detectLanguageBucket('')).toBe('unknown');
  });

  it('extractRootDomain：去协议与 www，非法返回 null', () => {
    expect(extractRootDomain('https://www.acme.com/path')).toBe('acme.com');
    expect(extractRootDomain('beta.io')).toBe('beta.io');
    expect(extractRootDomain('')).toBeNull();
  });

  it('buildCandidateHash：同输入稳定，改国家码变化', () => {
    const a = buildCandidateHash('acme', 'DE');
    const b = buildCandidateHash('acme', 'DE');
    const c = buildCandidateHash('acme', 'FR');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('getCandidateEffectiveCountryIso：优先 countryIso，否则从 country 解析', () => {
    expect(getCandidateEffectiveCountryIso({ countryIso: 'DE' })).toBe('DE');
    expect(getCandidateEffectiveCountryIso({ country: 'Germany' })).toBeTruthy();
  });

  it('normalizeCountry / normalizeCity：空值与未知回退', () => {
    expect(normalizeCountry('')).toEqual([null, null]);
    expect(normalizeCountry('Atlantis')).toEqual([null, 'Atlantis']);
    expect(normalizeCity('')).toBeNull();
    expect(normalizeCity('Somewhere')).toBe('Somewhere');
  });
});
