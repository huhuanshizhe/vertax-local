import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveSqlitePath, toSqliteDatabaseUrl } from '../src/db/sqlite-path.js';

vi.mock('../src/social/campaign-ai.js', () => ({
  generateCampaignName: vi.fn(async (body: Record<string, unknown>) => {
    const desc = String(body.description || '').trim();
    return {
      name: desc ? `${desc.slice(0, 12)}·活动` : 'E2E活动名称',
      alternatives: ['备选活动A', '备选活动B', '备选活动C'],
    };
  }),
  generateCampaignTheme: vi.fn(async (body: Record<string, unknown>) => {
    const desc = String(body.description || '').trim();
    return { theme: desc ? `围绕「${desc.slice(0, 20)}」的内容主题` : 'E2E活动主题' };
  }),
  generateCampaignAudience: vi.fn(async (body: Record<string, unknown>) => {
    const strategy = body.strategy as { targetAudience?: string } | undefined;
    return {
      audience: strategy?.targetAudience?.trim() || 'E2E目标受众：中小企业采购决策者',
    };
  }),
}));

describe('social campaign AI generate e2e', () => {
  let app: INestApplication;
  let tmpDir: string;
  let server: ReturnType<INestApplication['getHttpServer']>;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'vertax-campaign-ai-e2e-'));
    process.env.DATABASE_URL = toSqliteDatabaseUrl(join(tmpDir, 'vertax.db'));
    process.env.VERTAX_DATA_DIR = tmpDir;
    process.env.VERTAX_DISABLE_QUEUE = '1';
    runMigrations(resolveSqlitePath());

    const { AppModule } = await import('../src/app.module.js');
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

  const payload = {
    strategy: {
      name: '生活方式内容',
      description: '生活方式向内容策略',
      contentDirection: '场景化种草',
      targetAudience: '海外生活方式爱好者',
    },
    description: '1111',
    platforms: ['linkedin', 'x', 'facebook', 'instagram'],
  };

  it('POST /campaigns/ai-generate-name returns name + alternatives', async () => {
    const res = await request(server)
      .post('/api/social/campaigns/ai-generate-name')
      .send(payload)
      .expect(201);
    expect(String(res.body.name || '').length).toBeGreaterThan(0);
    expect(Array.isArray(res.body.alternatives)).toBe(true);
    expect(res.body.alternatives.length).toBeGreaterThan(0);
  });

  it('POST /campaigns/ai-generate-theme returns theme', async () => {
    const res = await request(server)
      .post('/api/social/campaigns/ai-generate-theme')
      .send(payload)
      .expect(201);
    expect(String(res.body.theme || '').length).toBeGreaterThan(0);
  });

  it('POST /campaigns/ai-generate-audience returns audience', async () => {
    const res = await request(server)
      .post('/api/social/campaigns/ai-generate-audience')
      .send(payload)
      .expect(201);
    expect(String(res.body.audience || '').length).toBeGreaterThan(0);
    expect(res.body.audience).toContain('海外生活方式爱好者');
  });

  it('three endpoints can be called in parallel (step2 batch)', async () => {
    const [nameRes, themeRes, audienceRes] = await Promise.all([
      request(server).post('/api/social/campaigns/ai-generate-name').send(payload),
      request(server).post('/api/social/campaigns/ai-generate-theme').send(payload),
      request(server).post('/api/social/campaigns/ai-generate-audience').send(payload),
    ]);
    expect(nameRes.status).toBe(201);
    expect(themeRes.status).toBe(201);
    expect(audienceRes.status).toBe(201);
    expect(nameRes.body.name).toBeTruthy();
    expect(themeRes.body.theme).toBeTruthy();
    expect(audienceRes.body.audience).toBeTruthy();
  });
});
