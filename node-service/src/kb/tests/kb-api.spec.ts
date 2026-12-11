import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../common/testing/index.js';

/**
 * KB 模块 HTTP 集成：进程内 supertest 打 createApp()，临时 SQLite 隔离。
 * 对应约定：改 KB API 时本地最小证据 = 本文件。
 */
describe('KB API (in-process supertest)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp({ prefix: 'vertax-kb-api-' });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('GET /api/kb/health 返回服务面', async () => {
    const res = await ctx.api.get('/api/kb/health').expect(200);
    expect(res.body).toBeTruthy();
  });

  it('GET /api/kb/documents 空库返回列表结构', async () => {
    const res = await ctx.api.get('/api/kb/documents').expect(200);
    expect(Array.isArray(res.body) || res.body.items || res.body.documents).toBeTruthy();
  });

  it('GET /api/kb/groups 空库返回分组结构', async () => {
    const res = await ctx.api.get('/api/kb/groups').expect(200);
    expect(res.body).toBeTruthy();
  });
});
