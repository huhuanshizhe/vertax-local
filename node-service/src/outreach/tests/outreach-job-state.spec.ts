import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import {
  cleanupTempDb,
  prepareTempDb,
  type TempDbHandle,
} from '../../common/testing/index.js';
import {
  beginJobState,
  completeJobState,
  failJobState,
  readJobState,
} from '../outreach.job-state.js';
import {
  serializeCompany,
  serializeContact,
  serializeDossier,
  serializeOutreachPack,
  serializeOutreachRecord,
} from '../outreach.serialize.js';

let tmp: TempDbHandle | null = null;
const COMPANY_ID = 'co-job-state-1';

function insertCompany(over: Record<string, unknown> = {}) {
  const now = nowIso();
  getDb()
    .insert(schema.prospectCompany)
    .values({ id: COMPANY_ID, name: 'Acme GmbH', createdAt: now, updatedAt: now, ...over })
    .run();
}

beforeEach(() => {
  tmp = prepareTempDb('outreach-job-');
  insertCompany();
});

afterEach(() => {
  cleanupTempDb(tmp);
  tmp = null;
});

describe('outreach.job-state 状态机（喂临时库）', () => {
  it('beginJobState：置 running 并写 taskId/startedAt，readJobState 读回', () => {
    const st = beginJobState(COMPANY_ID, 'contactSearch', 'task-1');
    expect(st.isRunning).toBe(true);
    expect(st.isQueued).toBe(false);
    expect(st.taskId).toBe('task-1');
    expect(st.startedAt).toBeTruthy();
    expect(readJobState(COMPANY_ID, 'contactSearch')).toMatchObject({ isRunning: true, taskId: 'task-1' });
  });

  it('completeJobState：收尾、合并 patch、清 running、写 finishedAt', () => {
    beginJobState(COMPANY_ID, 'contactSearch', 'task-1');
    const done = completeJobState(COMPANY_ID, 'contactSearch', { extra: 'x', contactCount: 3 });
    expect(done.isRunning).toBe(false);
    expect(done.isQueued).toBe(false);
    expect(done.finishedAt).toBeTruthy();
    expect(done.error).toBeNull();
    expect(done.extra).toBe('x');
    expect(done.contactCount).toBe(3);
    expect(readJobState(COMPANY_ID, 'contactSearch').isRunning).toBe(false);
  });

  it('failJobState：写入 error 并收尾', () => {
    beginJobState(COMPANY_ID, 'dossier', 'task-2');
    const failed = failJobState(COMPANY_ID, 'dossier', 'boom');
    expect(failed.isRunning).toBe(false);
    expect(failed.error).toBe('boom');
    expect(readJobState(COMPANY_ID, 'dossier').error).toBe('boom');
  });

  it('未写过的 key：readJobState 返回空对象', () => {
    expect(readJobState(COMPANY_ID, 'never-wrote')).toEqual({});
  });
});

describe('serialize 纯映射', () => {
  it('serializeContact：字段透传', () => {
    const out = serializeContact({
      id: 'c-1',
      companyId: COMPANY_ID,
      name: 'Anna',
      email: 'anna@acme.example',
      phone: '+49 1',
      role: 'CTO',
    } as never);
    expect(out).toMatchObject({ id: 'c-1', name: 'Anna', email: 'anna@acme.example', role: 'CTO' });
  });

  it('serializeDossier：null→null，有行解析 content/meta', () => {
    expect(serializeDossier(null)).toBeNull();
    const out = serializeDossier({
      id: 'd-1',
      companyId: COMPANY_ID,
      version: 2,
      status: 'ready',
      content: '{"summary":"背景"}',
      meta: '{"source":"online"}',
    } as never);
    expect(out).toMatchObject({ id: 'd-1', version: 2, content: { summary: '背景' }, meta: { source: 'online' } });
  });

  it('serializeOutreachPack：null→null，有行解析 content', () => {
    expect(serializeOutreachPack(null)).toBeNull();
    const out = serializeOutreachPack({
      id: 'p-1',
      companyId: COMPANY_ID,
      status: 'ready',
      content: '{"angle":"Via linkedin"}',
    } as never);
    expect(out).toMatchObject({ id: 'p-1', status: 'ready', content: { angle: 'Via linkedin' } });
  });

  it('serializeOutreachRecord：candidate 名称/国家映射，candidate 为 null 给 null', () => {
    const rec = {
      id: 'r-1',
      toEmail: 'a@acme.example',
      toName: 'Anna',
      subject: 'Hi',
      bodyText: 'body',
      channel: 'email',
      status: 'sent',
      sentAt: '2026-01-01',
      openedAt: null,
      clickedAt: null,
      candidateId: 'cy-1',
    };
    const withCand = serializeOutreachRecord(rec as never, { companyName: 'WeldTech', countryDisplayName: 'DE' } as never);
    expect(withCand.candidateName).toBe('WeldTech');
    expect(withCand.candidateCountry).toBe('DE');
    const noCand = serializeOutreachRecord(rec as never, null);
    expect(noCand.candidateName).toBeNull();
    expect(noCand.candidateCountry).toBeNull();
  });
});

describe('serializeCompany（喂临时库，stage 分支）', () => {
  it('无联系人、未富集 → contactSearchStage/dossierStage 均 pending，isExcludedSource 随 candidateStatus', () => {
    const company = getDb().select().from(schema.prospectCompany).where(eq(schema.prospectCompany.id, COMPANY_ID)).get()!;
    const out = serializeCompany(company, 'excluded', 0, null);
    expect(out.contactSearchStage).toBe('pending');
    expect(out.dossierStage).toBe('pending');
    expect(out.isExcludedSource).toBe(true);
    expect(out.currentCandidateStatus).toBe('excluded');
    expect(out._count).toEqual({ contacts: 0 });
  });

  it('已富集完成 → contactSearchStage=completed', () => {
    getDb().update(schema.prospectCompany).set({ enrichmentStatus: 'completed' }).where(eq(schema.prospectCompany.id, COMPANY_ID)).run();
    const company = getDb().select().from(schema.prospectCompany).where(eq(schema.prospectCompany.id, COMPANY_ID)).get()!;
    const out = serializeCompany(company, 'active', 1, null);
    expect(out.contactSearchStage).toBe('completed');
  });
});
