import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module.js';
import { closeDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveSqlitePath, toSqliteDatabaseUrl } from '../src/db/sqlite-path.js';

describe('Auth API e2e', () => {
  let app: INestApplication;
  let tmpDir = '';

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'vertax-node-e2e-'));
    process.env.DATABASE_URL = toSqliteDatabaseUrl(join(tmpDir, 'vertax.db'));
    process.env.VERTAX_DATA_DIR = tmpDir;
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'true';
    closeDb();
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

  it('GET /api/auth/client-user when empty', async () => {
    const res = await request(app.getHttpServer()).get('/api/auth/client-user').expect(200);
    expect(res.body).toHaveProperty('authenticated');
    expect(res.body.authenticated).toBe(false);
  });
});
