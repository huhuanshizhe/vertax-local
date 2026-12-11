import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { newIdHex } from '../../common/ids.js';
import { nowIso, toJson } from '../../common/json.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedOwnerUser,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';
import {
  countDedupedContacts,
  createProspectContact,
  ensureCandidateImportedToProspectCompany,
  getLatestDossier,
  getOutreachPack,
  getProspectContact,
  getSourceCandidate,
  insertOutreachRecord,
  listCompaniesPendingContactSearch,
  listCompaniesPendingDossier,
  listOutreachRecords,
  listProspectContacts,
  softDeleteProspectContact,
  updateProspectContact,
  upsertDossierContent,
  upsertOutreachPack,
} from '../outreach.repository.js';

/**
 * outreach.repository 纯 DB 单元测试：contact CRUD、去重计数、源候选查找。
 * 喂临时库，不连外网/队列。
 */
describe('outreach.repository contact 与候选查找', () => {
  let tmp: TempDbHandle;
  let companyId: string;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-outreach-repo-');
    seedTaskSettings({});
    const now = nowIso();
    companyId = newIdHex();
    getDb()
      .insert(schema.prospectCompany)
      .values({
        id: companyId,
        name: 'Beta GmbH',
        enrichmentStatus: 'completed',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(() => cleanupTempDb(tmp));

  it('createProspectContact：落库并回读字段，status 默认 new', () => {
    const c = createProspectContact({
      companyId,
      name: 'John Schmidt',
      email: 'john@beta.example',
      role: 'Buyer',
      linkedInUrl: 'https://linkedin.com/in/john',
    });
    expect(c.id).toBeTruthy();
    expect(c.name).toBe('John Schmidt');
    expect(c.email).toBe('john@beta.example');
    expect(c.role).toBe('Buyer');
    expect(c.status).toBe('new');

    const back = getProspectContact(c.id);
    expect(back!.id).toBe(c.id);
    expect(back!.linkedInUrl).toBe('https://linkedin.com/in/john');
  });

  it('updateProspectContact：不存在返回 null；存在按字段 patch 并回读', () => {
    expect(updateProspectContact('missing-id', { name: 'X' })).toBeNull();

    const c = createProspectContact({ companyId, name: 'Jane', email: 'jane@beta.example' });
    const u = updateProspectContact(c.id, { email: 'jane.new@beta.example', role: 'Manager', phone: '+49-1' });
    expect(u!.email).toBe('jane.new@beta.example');
    expect(u!.role).toBe('Manager');
    expect(u!.phone).toBe('+49-1');
    // 未提供的字段保持不变
    expect(u!.name).toBe('Jane');
  });

  it('softDeleteProspectContact：删除后 get/list 均不再返回', () => {
    const c = createProspectContact({ companyId, name: 'Ghost' });
    expect(listProspectContacts(companyId)).toHaveLength(1);

    softDeleteProspectContact(c.id);
    expect(getProspectContact(c.id) == null).toBe(true);
    expect(listProspectContacts(companyId)).toHaveLength(0);
  });

  it('countDedupedContacts：按 email|name|phone 去重计数，重复项合并', () => {
    createProspectContact({ companyId, name: 'A', email: 'a@x.com', phone: '1' });
    createProspectContact({ companyId, name: 'A', email: 'a@x.com', phone: '1' });
    createProspectContact({ companyId, name: 'B', email: 'b@x.com', phone: '2' });

    expect(countDedupedContacts(companyId)).toBe(2);
  });

  it('getSourceCandidate：按 sourceCandidateId 命中候选行；无则返回 null', () => {
    const now = nowIso();
    const candidateId = newIdHex();
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id: candidateId,
        candidateHash: 'hash-1',
        companyName: 'Source Co',
        normalizedName: 'source co',
        status: 'completed',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const linked = getDb()
      .insert(schema.prospectCompany)
      .values({
        id: newIdHex(),
        name: 'Source Co',
        sourceCandidateId: candidateId,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    const found = getSourceCandidate(linked!);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(candidateId);

    const orphan = getDb()
      .insert(schema.prospectCompany)
      .values({ id: newIdHex(), name: 'Orphan', createdAt: now, updatedAt: now })
      .returning()
      .get();
    expect(getSourceCandidate(orphan!)).toBeNull();
  });

  it('upsertDossierContent：新建落库，二次 upsert 更新同一行不产生重复', () => {
    const d1 = upsertDossierContent(companyId, 'u1', { summary: '初稿' }, { src: 'a' });
    expect(d1.companyId).toBe(companyId);
    expect(getLatestDossier(companyId)!.id).toBe(d1.id);

    const d2 = upsertDossierContent(companyId, 'u1', { summary: '更新稿' }, { src: 'b' });
    expect(d2.id).toBe(d1.id);
    expect(JSON.parse(d2.content).summary).toBe('更新稿');

    const all = getDb()
      .select()
      .from(schema.prospectDossiers)
      .where(eq(schema.prospectDossiers.companyId, companyId))
      .all();
    expect(all).toHaveLength(1);
  });

  it('upsertOutreachPack：新建落库，二次 upsert 更新同一行并改状态', () => {
    const p1 = upsertOutreachPack(companyId, 'u1', { emails: [{ subject: 's1' }] }, {});
    expect(getOutreachPack(companyId)!.id).toBe(p1.id);

    const p2 = upsertOutreachPack(companyId, 'u1', { emails: [{ subject: 's2' }] }, {}, 'ready');
    expect(p2.id).toBe(p1.id);
    expect(p2.status).toBe('ready');
    expect(JSON.parse(p2.content).emails).toEqual([{ subject: 's2' }]);
  });

  it('insertOutreachRecord：落库并映射 body→bodyText，默认 pending/email', () => {
    const r = insertOutreachRecord(
      { toEmail: 'a@x.com', toName: 'Alice', subject: 'Hi', body: '正文内容' },
      'u1',
    );
    expect(r.toEmail).toBe('a@x.com');
    expect(r.toName).toBe('Alice');
    expect(r.subject).toBe('Hi');
    expect(r.bodyText).toBe('正文内容');
    expect(r.status).toBe('pending');
    expect(r.channel).toBe('email');
  });

  it('listOutreachRecords：filterName 过滤 + stats 计数/比率', () => {
    const now = Date.now();
    const day = 86_400_000;
    const mk = (over: Record<string, unknown>) =>
      getDb()
        .insert(schema.outreachRecords)
        .values({
          id: newIdHex(),
          toEmail: 'x@x.com',
          subject: 's',
          status: 'sent',
          channel: 'email',
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
          ...over,
        })
        .run();

    // 8 天前发出、未打开 → noResponse
    mk({ sentAt: new Date(now - 8 * day).toISOString(), openedAt: null, status: 'sent' });
    // 2 天前已回复
    mk({
      sentAt: new Date(now - 2 * day).toISOString(),
      openedAt: new Date(now - 2 * day).toISOString(),
      repliedAt: new Date(now - 2 * day).toISOString(),
      status: 'replied',
    });
    // 2 天前发出、已打开、未回复
    mk({
      sentAt: new Date(now - 2 * day).toISOString(),
      openedAt: new Date(now - 2 * day).toISOString(),
      status: 'sent',
    });

    const replied = listOutreachRecords({ limit: 10, offset: 0, filterName: 'replied' });
    expect(replied.records).toHaveLength(1);
    expect(replied.records[0]!.status).toBe('replied');

    const noResp = listOutreachRecords({ limit: 10, offset: 0, filterName: 'noResponse' });
    expect(noResp.records).toHaveLength(1);
    expect(noResp.records[0]!.sentAt).toBeTruthy();

    const all = listOutreachRecords({ limit: 10, offset: 0, filterName: 'pending' });
    expect(all.total).toBe(2); // 两条非 replied/bounced 且有 sentAt
    expect(all.stats.total).toBe(3);
    expect(all.stats.sent).toBe(3);
    expect(all.stats.opened).toBe(2);
    expect(all.stats.replied).toBe(1);
    expect(all.stats.noResponse).toBe(1);
    expect(all.stats.openRate).toBe(Math.round((2 / 3) * 100));
    expect(all.stats.replyRate).toBe(Math.round((1 / 3) * 100));
  });

  it('listCompaniesPendingContactSearch：仅返回无联系人且待/在找的公司', () => {
    const now = nowIso();
    // A：无联系人、enrichmentStatus=null → 命中
    const a = newIdHex();
    getDb().insert(schema.prospectCompany).values({ id: a, name: 'A', enrichmentStatus: null, createdAt: now, updatedAt: now }).run();
    // B：completed 无联系人 → 不命中
    const b = newIdHex();
    getDb().insert(schema.prospectCompany).values({ id: b, name: 'B', enrichmentStatus: 'completed', createdAt: now, updatedAt: now }).run();
    // C：pending 但已有联系人 → 不命中
    const c = newIdHex();
    getDb().insert(schema.prospectCompany).values({ id: c, name: 'C', enrichmentStatus: 'pending', createdAt: now, updatedAt: now }).run();
    createProspectContact({ companyId: c, name: 'ct' });

    const ids = listCompaniesPendingContactSearch(10);
    expect(ids).toContain(a);
    expect(ids).not.toContain(b);
    expect(ids).not.toContain(c);
  });

  it('listCompaniesPendingDossier：返回无背调且有上下文的公司，已有背调排除', () => {
    const now = nowIso();
    // D：有联系人、无 dossier → 命中
    const d = newIdHex();
    getDb().insert(schema.prospectCompany).values({ id: d, name: 'D', createdAt: now, updatedAt: now }).run();
    createProspectContact({ companyId: d, name: 'ct' });
    // E：无联系人、completed、无 dossier → 命中
    const e = newIdHex();
    getDb().insert(schema.prospectCompany).values({ id: e, name: 'E', enrichmentStatus: 'completed', createdAt: now, updatedAt: now }).run();
    // F：已有 dossier → 排除
    const f = newIdHex();
    getDb().insert(schema.prospectCompany).values({ id: f, name: 'F', createdAt: now, updatedAt: now }).run();
    upsertDossierContent(f, 'u', { summary: 'x' }, {});

    const ids = listCompaniesPendingDossier(10);
    expect(ids).toContain(d);
    expect(ids).toContain(e);
    expect(ids).not.toContain(f);
  });

  it('ensureCandidateImportedToProspectCompany：新候选新建 company 并回写 importedTo', () => {
    seedOwnerUser();
    const now = nowIso();
    const candId = newIdHex();
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id: candId,
        candidateHash: 'h-new',
        companyName: 'NewCo GmbH',
        normalizedName: 'newco gmbh',
        website: 'https://newco.example',
        emails: toJson(['info@newco.example']),
        phones: toJson([]),
        status: 'completed',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const cand = getDb()
      .select()
      .from(schema.pyRadarCandidates)
      .where(eq(schema.pyRadarCandidates.id, candId))
      .get()!;

    const company = ensureCandidateImportedToProspectCompany(cand);
    expect(company.name).toBe('NewCo GmbH');
    expect(company.email).toBe('info@newco.example');

    const back = getDb()
      .select()
      .from(schema.pyRadarCandidates)
      .where(eq(schema.pyRadarCandidates.id, candId))
      .get()!;
    expect(back.importedToType).toBe('ProspectCompany');
    expect(back.importedToId).toBe(company.id);
  });

  it('ensureCandidateImportedToProspectCompany：已导入指向存在 company 时直接复用', () => {
    seedOwnerUser();
    const now = nowIso();
    const existingId = newIdHex();
    getDb()
      .insert(schema.prospectCompany)
      .values({ id: existingId, name: 'Exist Co', createdAt: now, updatedAt: now })
      .run();
    const candId = newIdHex();
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id: candId,
        candidateHash: 'h-exist',
        companyName: 'Exist Co',
        normalizedName: 'exist co',
        importedToType: 'ProspectCompany',
        importedToId: existingId,
        status: 'completed',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const cand = getDb()
      .select()
      .from(schema.pyRadarCandidates)
      .where(eq(schema.pyRadarCandidates.id, candId))
      .get()!;

    const company = ensureCandidateImportedToProspectCompany(cand);
    expect(company.id).toBe(existingId);
  });
});
