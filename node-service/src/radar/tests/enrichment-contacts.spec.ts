import { describe, expect, it } from 'vitest';
import {
  extractEmails,
  extractPhones,
  normalizeContactEmails,
  sanitizePhoneCandidates,
  type CandidateRow,
} from '../enrichment-contacts.js';

const deCandidate = {
  companyName: 'WeldTech GmbH',
  website: 'https://weldtech.example',
  country: 'DE',
  countryIso: 'DE',
} as unknown as CandidateRow;

describe('enrichment-contacts 纯函数', () => {
  it('extractEmails：提取、小写、去重排序', () => {
    const text = 'Contact Alice@weldtech.example and alice@weldtech.example or sales@beta-auto.example';
    const emails = extractEmails(text);
    expect(emails).toContain('alice@weldtech.example');
    expect(emails).toContain('sales@beta-auto.example');
    expect(new Set(emails).size).toBe(emails.length);
  });

  it('extractPhones：提取号码并去重排序', () => {
    const text = 'Call +49 30 123456 or +49 30 123456 again';
    const phones = extractPhones(text);
    expect(phones.length).toBeGreaterThan(0);
    expect(new Set(phones).size).toBe(phones.length);
  });

  it('normalizeContactEmails：trim/小写/去空/去重排序', () => {
    const out = normalizeContactEmails(['  Alice@Example.com ', '', 'alice@example.com', 'BOB@x.io']);
    expect(out).toEqual(['alice@example.com', 'bob@x.io']);
  });

  it('sanitizePhoneCandidates：过滤明显无效短号，保留合法号', () => {
    const out = sanitizePhoneCandidates(deCandidate, ['12345', '+49 30 123456', '20240101']);
    expect(out).toContain('+49 30 123456');
    expect(out).not.toContain('12345');
    expect(out).not.toContain('20240101');
  });
});
