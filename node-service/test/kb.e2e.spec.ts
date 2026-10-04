import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module.js';
import { closeDb, getDb, schema } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveSqlitePath, toSqliteDatabaseUrl } from '../src/db/sqlite-path.js';
import { nowIso } from '../src/common/json.js';

describe('KB module e2e', () => {
  let app: INestApplication;
  let tmpDir: string;
  let server: ReturnType<INestApplication['getHttpServer']>;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'vertax-kb-e2e-'));
    process.env.DATABASE_URL = toSqliteDatabaseUrl(join(tmpDir, 'vertax.db'));
    process.env.VERTAX_DATA_DIR = tmpDir;
    process.env.VERTAX_DISABLE_QUEUE = '1';
    runMigrations(resolveSqlitePath());

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer();

    const now = nowIso();
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id: 'kbdoc-e2e-1',
        title: 'e2e-doc',
        fileName: 'e2e.pdf',
        mimeType: 'application/pdf',
        fileSize: 128,
        uploadStatus: 'ready',
        parseStatus: 'done',
        summarizeStatus: 'done',
        mergeStatus: 'done',
        status: 'ready',
        progress: 1,
        sourceType: 'file',
        isDuplicateUpload: false,
        chunkCount: 1,
        evidenceStatus: 'ready',
        evidenceCount: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();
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

  it('header-status returns EngineHeader contract (steps + counts)', async () => {
    const res = await request(server).get('/api/kb/header-status').expect(200);
    expect(Array.isArray(res.body.steps)).toBe(true);
    expect(res.body.steps).toHaveLength(4);
    expect(res.body.steps[0]).toMatchObject({
      key: 'upload',
      label: '上传资料',
      href: '/customer/knowledge/assets',
    });
    expect(['DONE', 'IN_PROGRESS', 'BLOCKED']).toContain(res.body.steps[0].status);
    expect(res.body.counts).toMatchObject({
      assetsTotal: expect.any(Number),
      assetsParsed: expect.any(Number),
      evidenceCount: expect.any(Number),
    });
    expect(typeof res.body.currentStep).toBe('number');
    expect(res.body.rawCounts).toBeTruthy();
  });

  it('documents/groups/evidence list', async () => {
    const docs = await request(server).get('/api/kb/documents').expect(200);
    expect(Array.isArray(docs.body)).toBe(true);
    expect(docs.body.some((d: { id: string }) => d.id === 'kbdoc-e2e-1')).toBe(true);

    await request(server).get('/api/kb/groups').expect(200);
    await request(server).get('/api/kb/evidence/list').expect(200);
    await request(server).get('/api/company-profile/current').expect(200);
  });

  it('company-profile bootstrap + SSE updateStatus shape', async () => {
    const bootstrap = await request(server).get('/api/company-profile/bootstrap').expect(200);
    expect(bootstrap.body).toHaveProperty('currentProfile');
    expect(bootstrap.body.updateStatus).toMatchObject({
      isAnalyzing: expect.any(Boolean),
    });

    const stream = await request(server)
      .get('/api/company-profile/update-status/stream')
      .query({ profileKey: 'default' })
      .expect(200);
    const text = String(stream.text || '');
    expect(text).toContain('data:');
    const line = text.split('\n').find((l) => l.startsWith('data:'));
    expect(line).toBeTruthy();
    const payload = JSON.parse(line!.replace(/^data:\s*/, ''));
    expect(payload.type).toBe('snapshot');
    expect(payload.updateStatus).toMatchObject({ isAnalyzing: expect.any(Boolean) });
  });
});

