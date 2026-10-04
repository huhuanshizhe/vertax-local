import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../src/db/index.js';
import { nowIso } from '../src/common/json.js';
import { JobsService } from '../src/queue/jobs.service.js';
import { OutreachService } from '../src/outreach/outreach.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedOwnerUser,
  seedTaskSettings,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('OutreachService', () => {
  let tmp: TempDbHandle;
  let svc: OutreachService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-out-');
    seedOwnerUser();
    seedTaskSettings();
    svc = new OutreachService(new JobsService());
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('listCompanies filter and includeExcludedImported; getCompany detail', () => {
    const now = nowIso();
    const excludedCand = 'cand-excluded-1';
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id: excludedCand,
        candidateHash: 'hash-ex',
        companyName: 'Excluded Source',
        normalizedName: 'excluded source',
        status: 'excluded',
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

    const normalId = 'prospect-normal-1';
    const fromExcludedId = 'prospect-from-ex-1';
    getDb()
      .insert(schema.prospectCompany)
      .values([
        {
          id: normalId,
          name: 'Normal Prospect',
          status: 'new',
          tier: 'A',
          tags: '[]',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: fromExcludedId,
          name: 'From Excluded Candidate',
          status: 'new',
          tier: 'B',
          tags: '[]',
          sourceCandidateId: excludedCand,
          createdAt: now,
          updatedAt: now,
        },
      ])
      .run();

    const hidden = svc.listCompanies({
      limit: 50,
      offset: 0,
      includeExcludedImported: false,
    });
    expect(hidden.companies.some((c: { id: string }) => c.id === normalId)).toBe(true);
    expect(hidden.companies.some((c: { id: string }) => c.id === fromExcludedId)).toBe(false);

    const shown = svc.listCompanies({
      limit: 50,
      offset: 0,
      includeExcludedImported: true,
    });
    expect(shown.companies.some((c: { id: string }) => c.id === fromExcludedId)).toBe(true);

    const tierA = svc.listCompanies({
      tier: 'A',
      limit: 50,
      offset: 0,
      includeExcludedImported: false,
    });
    expect(tierA.companies.every((c: { tier?: string }) => c.tier === 'A')).toBe(true);

    const detail = svc.getCompany(normalId);
    expect(detail.id).toBe(normalId);
    expect(detail.name).toBe('Normal Prospect');
  });

  it('createContact / listContacts / updateContact / deleteContact', () => {
    const now = nowIso();
    const companyId = 'prospect-contact-co';
    getDb()
      .insert(schema.prospectCompany)
      .values({
        id: companyId,
        name: 'Contact Co',
        status: 'new',
        tags: '[]',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = svc.createContact({
      companyId,
      name: '张三',
      email: 'zhang@example.com',
      role: 'CTO',
    });
    expect(created.name).toBe('张三');

    let contacts = svc.listContacts(companyId);
    expect(contacts.some((c: { id: string }) => c.id === created.id)).toBe(true);

    const updated = svc.updateContact(created.id, { role: 'CEO' });
    expect(updated.role).toBe('CEO');

    svc.deleteContact(created.id);
    contacts = svc.listContacts(companyId);
    expect(contacts.some((c: { id: string }) => c.id === created.id)).toBe(false);
  });
});
