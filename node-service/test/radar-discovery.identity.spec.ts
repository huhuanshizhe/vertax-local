import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../src/db/index.js';
import { nowIso } from '../src/common/json.js';
import { newId32 } from '../src/common/ids.js';
import {
  buildCandidateHash,
  buildCandidateIdentity,
  normalizeText,
} from '../src/radar/candidate-identity.js';
import * as repo from '../src/radar/radar.repository.js';
import {
  cleanupTempDb,
  prepareTempDb,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('radar discovery identity', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-discovery-');
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('buildCandidateHash is stable for normalized identity + country', () => {
    const key = normalizeText('Acme Corp LLC');
    const h1 = buildCandidateHash(key, 'US');
    const h2 = buildCandidateHash(key, 'US');
    const h3 = buildCandidateHash(key, 'DE');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });

  it('buildCandidateIdentity resolves country iso from display name', () => {
    const identity = buildCandidateIdentity('Test Buyer GmbH', 'https://buyer.example.com', 'Germany', 'Berlin');
    expect(identity.countryIso).toBe('DE');
    expect(identity.rootDomain).toBe('buyer.example.com');
    expect(identity.nameIdentityKey).toContain('test buyer');
  });

  it('upsertCandidateFromDiscovery dedupes by hash and updates existing row', () => {
    const payload = {
      name: 'Pacific Med Devices Inc',
      website: 'https://pacificmed.example',
      country: 'United States',
      city: 'San Diego',
      industry: 'Medical devices',
      description: 'Regional distributor',
      tier: 'B',
      matchReasons: ['product fit'],
      source: 'exa',
    };

    const first = repo.upsertCandidateFromDiscovery(payload);
    expect(first.created).toBe(true);

    const identity = buildCandidateIdentity(payload.name, payload.website, payload.country, payload.city);
    const beforeCount = getDb().select().from(schema.pyRadarCandidates).all().length;

    const second = repo.upsertCandidateFromDiscovery({
      ...payload,
      description: 'Updated description',
      tier: 'A',
    });
    expect(second.created).toBe(false);
    expect(second.candidate.id).toBe(first.candidate.id);
    expect(second.candidate.description).toBe('Updated description');
    expect(second.candidate.tier).toBe('A');
    expect(second.candidate.candidateHash).toBe(identity.candidateHash);

    const afterCount = getDb().select().from(schema.pyRadarCandidates).all().length;
    expect(afterCount).toBe(beforeCount);
  });

  it('findExistingCandidateForDiscovery matches root domain when country differs', () => {
    const now = nowIso();
    const id = newId32();
    const identity = buildCandidateIdentity('Shared Domain Co', 'https://shared.co', 'US', null);
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id,
        candidateHash: identity.candidateHash,
        companyName: 'Shared Domain Co',
        companyNameEn: 'Shared Domain Co',
        normalizedName: identity.normalizedName,
        nameIdentityKey: identity.nameIdentityKey,
        rootDomain: 'shared.co',
        countryIso: 'US',
        status: 'pending_enrichment',
        matchReasons: '[]',
        dataGaps: '[]',
        emails: '[]',
        phones: '[]',
        rawPayload: '{}',
        enrichmentStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const found = repo.findExistingCandidateForDiscovery({
      candidateHash: buildCandidateHash(identity.nameIdentityKey, 'CA'),
      normalizedName: identity.normalizedName,
      nameIdentityKey: identity.nameIdentityKey,
      companyNameZh: null,
      companyNameEn: 'Shared Domain Co',
      countryIso: 'CA',
      rootDomain: 'shared.co',
    });
    expect(found?.id).toBe(id);
  });
});
