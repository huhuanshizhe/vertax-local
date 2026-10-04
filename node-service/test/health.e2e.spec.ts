import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module.js';
import { closeDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveSqlitePath, toSqliteDatabaseUrl } from '../src/db/sqlite-path.js';

describe('Nest API health + auth surface', () => {
  let app: INestApplication;
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'vertax-node-e2e-'));
    process.env.DATABASE_URL = toSqliteDatabaseUrl(join(tmpDir, 'vertax.db'));
    process.env.VERTAX_DATA_DIR = tmpDir;
    process.env.VERTAX_DISABLE_QUEUE = '1';
    process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6380/0';
    runMigrations(resolveSqlitePath());

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 60_000);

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

  it('GET /health', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.ok === true || res.body.status === 'ok' || res.body.service).toBeTruthy();
  });

  it('GET /api/check-license', async () => {
    const res = await request(app.getHttpServer()).get('/api/check-license').expect(200);
    expect(res.body).toHaveProperty('status');
  });

  it('GET /api/auth/client-user', async () => {
    const res = await request(app.getHttpServer()).get('/api/auth/client-user').expect(200);
    expect(res.body).toHaveProperty('authenticated');
  });
});
