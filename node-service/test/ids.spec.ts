import { describe, expect, it } from 'vitest';
import { candidateIdLookupKeys, normalizeCandidateId, toUuid36 } from '../src/common/ids.js';

describe('candidate id helpers', () => {
  it('normalizes dashed and undashed UUIDs to 32-hex', () => {
    expect(normalizeCandidateId('67dad10e-35d6-4737-b45c-b9f1ccfdb2b3')).toBe(
      '67dad10e35d64737b45cb9f1ccfdb2b3',
    );
    expect(normalizeCandidateId('67DAD10E35D64737B45CB9F1CCFDB2B3')).toBe(
      '67dad10e35d64737b45cb9f1ccfdb2b3',
    );
  });

  it('lookup keys prefer Python/PG dashed form, then legacy 32-hex', () => {
    expect(candidateIdLookupKeys('67dad10e-35d6-4737-b45c-b9f1ccfdb2b3')).toEqual([
      '67dad10e-35d6-4737-b45c-b9f1ccfdb2b3',
      '67dad10e35d64737b45cb9f1ccfdb2b3',
    ]);
    expect(candidateIdLookupKeys('67dad10e35d64737b45cb9f1ccfdb2b3')).toEqual([
      '67dad10e-35d6-4737-b45c-b9f1ccfdb2b3',
      '67dad10e35d64737b45cb9f1ccfdb2b3',
    ]);
  });

  it('newId32 matches Python str(uuid4) dashed form', async () => {
    const { newId32 } = await import('../src/common/ids.js');
    expect(newId32()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('toUuid36 rebuilds dashes', () => {
    expect(toUuid36('67dad10e35d64737b45cb9f1ccfdb2b3')).toBe(
      '67dad10e-35d6-4737-b45c-b9f1ccfdb2b3',
    );
  });
});
