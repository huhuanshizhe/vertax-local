import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module.js';
import { closeDb, getDb, getSqlite, schema } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveSqlitePath, toSqliteDatabaseUrl } from '../src/db/sqlite-path.js';
import { nowIso } from '../src/common/json.js';

/**
 * Broad Nest API surface against a fresh migrated SQLite DB.
 * Queue disabled via setup-e2e.ts.
 */
describe('Nest modules e2e', () => {
  let app: INestApplication;
  let tmpDir: string;
  let server: ReturnType<INestApplication['getHttpServer']>;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'vertax-modules-e2e-'));
    process.env.DATABASE_URL = toSqliteDatabaseUrl(join(tmpDir, 'vertax.db'));
    process.env.VERTAX_DATA_DIR = tmpDir;
    process.env.VERTAX_DISABLE_QUEUE = '1';
    process.env.TASK_SETTINGS_ACCESS_CODE = 'e2e-unlock';
    runMigrations(resolveSqlitePath());

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer();
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    closeDb();
    delete process.env.DATABASE_URL;
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('system paths', async () => {
    const res = await request(server).get('/paths').expect(200);
    expect(res.body).toBeTruthy();
  });

  it('auth client-user roundtrip', async () => {
    await request(server).post('/api/auth/client-user/logout').expect(200);
    const complete = await request(server)
      .post('/api/auth/client-user/complete')
      .send({ userId: 'e2e-user', name: 'E2E', email: 'e2e@test.local' })
      .expect(200);
    expect(complete.body.authenticated).toBe(true);
    const me = await request(server).get('/api/auth/client-user').expect(200);
    expect(me.body.authenticated).toBe(true);
  });

  it('license get', async () => {
    const res = await request(server).get('/api/check-license').expect(200);
    expect(res.body).toHaveProperty('status');
  });

  it('task-settings unlock + get', async () => {
    const unlock = await request(server)
      .post('/api/task-settings/unlock')
      .send({ code: 'e2e-unlock' })
      .expect(201);
    expect(unlock.body.token).toBeTruthy();
    const res = await request(server)
      .get('/api/task-settings')
      .set('x-task-settings-token', unlock.body.token)
      .expect(200);
    expect(res.body).toHaveProperty('discovery_enabled');
  });

  it('app-settings list', async () => {
    await request(server).get('/api/app-settings').expect(200);
  });

  it('decision-center core + briefing', async () => {
    const core = await request(server).get('/api/decision-center/core').expect(200);
    expect(core.body).toHaveProperty('metrics');
    expect(Array.isArray(core.body.metrics)).toBe(true);
    await request(server).get('/api/decision-center/briefing').expect(200);
  });

  it('assistant sessions + messages', async () => {
    const created = await request(server)
      .post('/api/assistant/sessions')
      .send({ relatedType: 'decision_center' })
      .expect(201);
    expect(created.body.id).toBeTruthy();
    expect(created.body.createdAt).toBeTruthy();

    const list = await request(server).get('/api/assistant/sessions').expect(200);
    expect(Array.isArray(list.body) || Array.isArray(list.body?.items)).toBe(true);

    const msgId = 'msg-e2e-1';
    await request(server)
      .post(`/api/assistant/sessions/${created.body.id}/messages`)
      .send({ id: msgId, role: 'user', content: 'hello e2e' })
      .expect(201);

    const msgs = await request(server)
      .get(`/api/assistant/sessions/${created.body.id}/messages`)
      .expect(200);
    const rows = Array.isArray(msgs.body) ? msgs.body : msgs.body?.items;
    expect(rows?.some((m: { id: string }) => m.id === msgId)).toBe(true);
  });

  it('radar workspace + candidates (PG dashed UUID + Nest 32-hex)', async () => {
    const ws = await request(server).get('/api/radar/workspace').expect(200);
    expect(ws.body).toBeTruthy();

    const now = nowIso();
    // Migrated Postgres rows keep hyphenated UUIDs; Nest newId32() writes 32-hex.
    const dashedId = '67dad10e-35d6-4737-b45c-b9f1ccfdb2b3';
    const hexId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    getDb()
      .insert(schema.pyRadarCandidates)
      .values([
        {
          id: dashedId,
          candidateHash: 'hash-dashed-e2e',
          companyName: 'E2E Dashed UUID Vet',
          normalizedName: 'e2e dashed uuid vet',
          status: 'new',
          tier: 'B',
          confidence: 0.45,
          country: 'Malaysia',
          industry: 'Veterinary care',
          matchReasons: '[]',
          dataGaps: '[]',
          emails: '[]',
          phones: '[]',
          rawPayload: '{}',
          enrichmentStatus: 'pending',
          createdAt: now,
          updatedAt: now,
          lastDiscoveredAt: now,
        },
        {
          id: hexId,
          candidateHash: 'hash-hex-e2e',
          companyName: 'E2E Hex UUID Clinic',
          normalizedName: 'e2e hex uuid clinic',
          status: 'new',
          tier: 'A',
          confidence: 0.8,
          matchReasons: '[]',
          dataGaps: '[]',
          emails: '[]',
          phones: '[]',
          rawPayload: '{}',
          enrichmentStatus: 'pending',
          createdAt: now,
          updatedAt: now,
          lastDiscoveredAt: now,
        },
      ])
      .run();

    const list = await request(server).get('/api/radar/candidates?limit=20').expect(200);
    expect(Array.isArray(list.body.candidates)).toBe(true);
    const ids = list.body.candidates.map((c: { id: string }) => c.id);
    expect(ids).toContain(dashedId);
    expect(ids).toContain(hexId);

    const detailDashed = await request(server).get(`/api/radar/candidates/${dashedId}`).expect(200);
    expect(detailDashed.body.id).toBe(dashedId);
    expect(detailDashed.body.companyName).toBe('E2E Dashed UUID Vet');
    expect(detailDashed.body).toHaveProperty('intelligence');

    // Same row must resolve when client strips hyphens (Nest normalize path).
    await request(server)
      .get(`/api/radar/candidates/${dashedId.replace(/-/g, '')}`)
      .expect(200);

    await request(server).get(`/api/radar/candidates/${dashedId}/enrich-status`).expect(200);

    const detailHex = await request(server).get(`/api/radar/candidates/${hexId}`).expect(200);
    expect(detailHex.body.id).toBe(hexId);

    await request(server)
      .post('/api/radar/candidates/batch-delete')
      .send({ ids: [dashedId, hexId] })
      .expect(201)
      .then((res) => {
        expect(res.body.deletedCount).toBe(2);
      });
  });

  it('outreach prospect-companies list → detail', async () => {
    // Auth roundtrip above seeds client_login_user for requireOwner.
    const now = nowIso();
    const companyId = 'bbbbbbbb-1111-2222-3333-cccccccccccc';
    getDb()
      .insert(schema.prospectCompany)
      .values({
        id: companyId,
        name: 'E2E Outreach Co',
        status: 'new',
        tags: '[]',
        country: 'Malaysia',
        industry: 'Veterinary',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const list = await request(server).get('/api/outreach/prospect-companies?limit=10').expect(200);
    expect(Array.isArray(list.body.companies)).toBe(true);
    expect(list.body.companies.some((c: { id: string }) => c.id === companyId)).toBe(true);

    const detail = await request(server).get(`/api/outreach/prospect-companies/${companyId}`).expect(200);
    expect(detail.body.id).toBe(companyId);
    expect(detail.body.name).toBe('E2E Outreach Co');

    await request(server).get(`/api/outreach/prospect-companies/${companyId}/contacts`).expect(200);
    await request(server).get(`/api/outreach/prospect-companies/${companyId}/enrich-status`).expect(200);
    await request(server).get('/api/outreach/records').expect(200);
  });

  it('kb documents/groups/evidence list → detail (id query compat)', async () => {
    await request(server).get('/api/kb/health').expect(200);
    const header = await request(server).get('/api/kb/header-status').expect(200);
    expect(Array.isArray(header.body.steps)).toBe(true);
    expect(header.body.steps).toHaveLength(4);

    const now = nowIso();
    const groupId = 'grp-e2e-list-detail-001';
    const docId = 'doc-e2e-list-detail-001';
    const evidenceId = 'ev-e2e-list-detail-001';
    getDb()
      .insert(schema.kbGroups)
      .values({
        id: groupId,
        groupType: 'upload',
        groupHash: 'hash-e2e-group',
        title: 'E2E KB Group',
        sourceCount: 1,
        readyCount: 0,
        failedCount: 0,
        processingCount: 1,
        status: 'processing',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id: docId,
        groupId,
        title: 'E2E KB Document',
        uploadStatus: 'ready',
        parseStatus: 'pending',
        summarizeStatus: 'pending',
        mergeStatus: 'pending',
        status: 'processing',
        progress: 0,
        sourceType: 'file',
        isDuplicateUpload: false,
        chunkCount: 0,
        evidenceStatus: 'untracked',
        evidenceCount: 0,
        contentText: 'e2e content',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    getDb()
      .insert(schema.evidence)
      .values({
        id: evidenceId,
        title: 'E2E Evidence',
        content: 'evidence body',
        type: 'fact',
        sourceLocator: JSON.stringify({ kbDocumentId: docId }),
        tags: '[]',
        status: 'active',
        metadata: '{}',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const docs = await request(server).get('/api/kb/documents').expect(200);
    const docList = Array.isArray(docs.body) ? docs.body : docs.body.items || docs.body.documents;
    expect(docList.some((d: { id: string }) => d.id === docId)).toBe(true);

    // Frontend / Python legacy query key is `id` (not document_id).
    const docDetail = await request(server).get('/api/kb/documents/detail').query({ id: docId }).expect(200);
    expect(docDetail.body.id).toBe(docId);
    await request(server).get('/api/kb/documents/summary').query({ id: docId }).expect(200);
    await request(server).get('/api/kb/documents/chunks').query({ id: docId }).expect(200);

    const groups = await request(server).get('/api/kb/groups').expect(200);
    const groupList = Array.isArray(groups.body) ? groups.body : groups.body.items || groups.body.groups;
    expect(groupList.some((g: { id: string }) => g.id === groupId)).toBe(true);
    const groupDetail = await request(server).get('/api/kb/groups/detail').query({ id: groupId }).expect(200);
    expect(groupDetail.body.group.id).toBe(groupId);

    const evidenceList = await request(server).get('/api/kb/evidence/list?limit=20').expect(200);
    expect(evidenceList.body.items.some((e: { id: string }) => e.id === evidenceId)).toBe(true);
    const evidenceDetail = await request(server).get(`/api/kb/evidence/${evidenceId}`).expect(200);
    expect(evidenceDetail.body.id).toBe(evidenceId);
  });

  it('company-profile current + bootstrap', async () => {
    await request(server).get('/api/company-profile/current').expect(200);
    await request(server).get('/api/company-profile/bootstrap').expect(200);
    await request(server).get('/api/company-profile/target-regions').expect(200);
  });

  it('growth plans/contents list → detail', async () => {
    await request(server).get('/api/growth/topics').expect(200);
    await request(server).get('/api/growth/topics/sync-status').expect(200);
    await request(server).get('/api/growth/contents/stats').expect(200);

    const plan = await request(server)
      .post('/api/growth/plans')
      .send({ title: 'E2E Plan', intent: 'informational', target_keywords: ['vet'] })
      .expect(201);
    expect(plan.body.id).toBeTruthy();

    const plans = await request(server).get('/api/growth/plans').expect(200);
    expect(plans.body.items.some((p: { id: string }) => p.id === plan.body.id)).toBe(true);
    const planDetail = await request(server).get(`/api/growth/plans/${plan.body.id}`).expect(200);
    expect(planDetail.body.id).toBe(plan.body.id);

    const content = await request(server)
      .post('/api/growth/contents')
      .send({ title: 'E2E Content', plan_id: plan.body.id, content: 'hello', status: 'draft' })
      .expect(201);
    expect(content.body.id).toBeTruthy();

    const contents = await request(server).get('/api/growth/contents').expect(200);
    expect(contents.body.items.some((c: { id: string }) => c.id === content.body.id)).toBe(true);
    const contentDetail = await request(server).get(`/api/growth/contents/${content.body.id}`).expect(200);
    expect(contentDetail.body.id).toBe(content.body.id);
  });

  it('social strategies/campaigns list → detail', async () => {
    const strategy = await request(server)
      .post('/api/social/strategies')
      .send({ name: 'E2E Strategy', description: 'list-detail' })
      .expect(201);
    expect(strategy.body.id).toBeTruthy();

    const strategies = await request(server).get('/api/social/strategies').expect(200);
    const strategyList = Array.isArray(strategies.body) ? strategies.body : strategies.body.items;
    expect(strategyList.some((s: { id: string }) => s.id === strategy.body.id)).toBe(true);
    const strategyDetail = await request(server)
      .get(`/api/social/strategies/${strategy.body.id}`)
      .expect(200);
    expect(strategyDetail.body.id).toBe(strategy.body.id);

    const campaign = await request(server)
      .post('/api/social/campaigns')
      .send({ name: 'e2e-campaign', status: 'draft', platforms: ['linkedin'] })
      .expect(201);
    expect(campaign.body.id).toBeTruthy();

    const campaigns = await request(server).get('/api/social/campaigns').expect(200);
    const campaignList = Array.isArray(campaigns.body) ? campaigns.body : campaigns.body.items;
    expect(campaignList.some((c: { id: string }) => c.id === campaign.body.id)).toBe(true);
    await request(server).get(`/api/social/campaigns/${campaign.body.id}`).expect(200);
    await request(server).get('/api/social/accounts').expect(200);

    const cal = await request(server)
      .get('/api/social/calendar')
      .query({ start: '2026-10-01T00:00:00.000Z', end: '2026-10-31T23:59:59.999Z' })
      .expect(200);
    expect(cal.body).toHaveProperty('campaigns');
    expect(cal.body).toHaveProperty('generatedContents');

    await request(server).delete(`/api/social/campaigns/${campaign.body.id}`).expect(200);
    await request(server).delete(`/api/social/strategies/${strategy.body.id}`).expect(200);
  });

  it('social asset file stream (Python publicUrl path)', async () => {
    const now = nowIso();
    const assetId = 'e2eassetfile00000000000000000001';
    const storageKey = 'upload/2026-10-03/e2e-preview.png';
    const abs = join(tmpDir, ...storageKey.split('/'));
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]));

    // Baseline drizzle Asset is a stub; align to Python shape for this test DB.
    const sqlite = getSqlite();
    const cols = (sqlite.prepare(`PRAGMA table_info('Asset')`).all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    if (!cols.includes('storageKey')) {
      sqlite.exec(`DROP TABLE IF EXISTS "Asset"`);
      sqlite.exec(`
        CREATE TABLE "Asset" (
          id TEXT PRIMARY KEY NOT NULL,
          "uploadedById" TEXT NOT NULL,
          "folderId" TEXT,
          title TEXT NOT NULL,
          description TEXT,
          "storageKey" TEXT NOT NULL,
          "mimeType" TEXT NOT NULL,
          "fileSize" INTEGER NOT NULL,
          extension TEXT NOT NULL,
          "fileCategory" TEXT NOT NULL,
          purpose TEXT NOT NULL,
          tags TEXT NOT NULL,
          "originalName" TEXT NOT NULL,
          metadata TEXT NOT NULL,
          status TEXT NOT NULL,
          "createdAt" TEXT NOT NULL,
          "updatedAt" TEXT NOT NULL,
          "deletedAt" TEXT
        )
      `);
    }

    getDb()
      .insert(schema.asset)
      .values({
        id: assetId,
        uploadedById: 'e2e-user',
        title: 'e2e preview',
        storageKey,
        mimeType: 'image/png',
        fileSize: 10,
        extension: 'png',
        fileCategory: 'image',
        purpose: '["marketing"]',
        tags: '[]',
        originalName: 'e2e-preview.png',
        metadata: '{}',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const named = await request(server)
      .get(`/api/social/assets/${assetId}/e2e-preview.png`)
      .buffer(true)
      .parse((res, cb) => {
        const data: Buffer[] = [];
        res.on('data', (chunk) => data.push(Buffer.from(chunk)));
        res.on('end', () => cb(null, Buffer.concat(data)));
      })
      .expect(200);
    expect(String(named.headers['content-type'] || '')).toMatch(/image\/png/);
    expect(Buffer.isBuffer(named.body)).toBe(true);
    expect((named.body as Buffer).length).toBeGreaterThan(0);

    const pathInfo = await request(server).get(`/api/social/assets/${assetId}/file-path`).expect(200);
    expect(pathInfo.body.filePath).toContain('e2e-preview.png');
  });

  it('app-settings list → one key', async () => {
    const list = await request(server).get('/api/app-settings').expect(200);
    const keys = list.body && typeof list.body === 'object' ? Object.keys(list.body) : [];
    if (keys.length) {
      await request(server).get(`/api/app-settings/${keys[0]}`).expect(200);
    }
  });

  it('agent models', async () => {
    const res = await request(server).get('/api/chat/openai/v1/models').expect(200);
    expect(res.body).toBeTruthy();
  });
});
