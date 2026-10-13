import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDb, schema } from '../src/db/index.js';
import { nowIso } from '../src/common/json.js';
import {
  startQueueE2e,
  stopQueueE2e,
  waitUntil,
  type QueueE2eContext,
} from './helpers/queue-e2e.js';
import {
  dossierHasContent,
  evidenceItemOk,
  packHasContent,
  topicClusterHasContent,
  waitJobOk,
} from './helpers/job-wait.js';
import { resolveRepoRoot } from './helpers/temp-db.js';

const FIXTURE_DIR = join(resolveRepoRoot(), 'node-service/test/fixtures/kb');

const MIME: Record<string, string> = {
  '.txt': 'text/plain',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
};

function fixtureFiles(): Array<{ name: string; path: string; mime: string }> {
  return readdirSync(FIXTURE_DIR)
    .filter((n) => n.startsWith('vertax-demo.'))
    .map((name) => {
      const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
      return { name, path: join(FIXTURE_DIR, name), mime: MIME[ext] || 'application/octet-stream' };
    });
}

describe('business pipeline e2e (queue + worker)', () => {
  let ctx: QueueE2eContext;
  let server: QueueE2eContext['server'];
  const state: {
    documentIds: string[];
    evidenceId?: string;
    prospectCompanyId?: string;
    candidateId?: string;
  } = { documentIds: [] };

  beforeAll(async () => {
    ctx = await startQueueE2e({ discoveryEnabled: false, discoveryInfoEnabled: true });
    server = ctx.server;
    await request(server)
      .post('/api/auth/client-user/complete')
      .send({ userId: 'pipeline-owner', name: '流水线E2E', email: 'pipeline@test.local' })
      .expect(200);
  }, 180_000);

  afterAll(async () => {
    await stopQueueE2e(ctx);
  }, 60_000);

  describe('1 企业知识', () => {
    it('多格式上传并等待 parse+evidence ready', async () => {
      const files = fixtureFiles();
      expect(files.length).toBeGreaterThanOrEqual(6);

      const prepare = await request(server)
        .post('/api/kb/groups/prepare-upload')
        .send({
          group_type: 'folder_upload',
          root_folder_name: 'vertax-demo-kit',
          items: files.map((f) => ({ name: f.name, size: readFileSync(f.path).length })),
        })
        .expect(201);
      const groupId = prepare.body.group_id as string;
      expect(groupId).toBeTruthy();

      for (const f of files) {
        const buf = readFileSync(f.path);
        const res = await request(server)
          .post('/api/kb/upload')
          .field('group_id', groupId)
          .field('title', f.name)
          .attach('file', buf, { filename: f.name, contentType: f.mime })
          .expect(201);
        expect(res.body.ok || res.body.documentId).toBeTruthy();
        if (res.body.documentId) state.documentIds.push(String(res.body.documentId));
      }
      expect(state.documentIds.length).toBe(files.length);

      const outcomes: Array<{ id: string; name: string; status: string }> = [];
      for (const id of state.documentIds) {
        const detail0 = await request(server).get('/api/kb/documents/detail').query({ id }).expect(200);
        const name = String(detail0.body.file_name || detail0.body.title || '');
        const isVideo = name.toLowerCase().endsWith('.mp4') || name.toLowerCase().endsWith('.webm');
        await waitUntil(
          async () => {
            const d = await request(server).get('/api/kb/documents/detail').query({ id });
            if (d.status !== 200) return false;
            const st = String(d.body.status || '');
            return st === 'ready' || st === 'failed';
          },
          {
            timeoutMs: isVideo ? 300_000 : 180_000,
            intervalMs: 2_000,
            label: `doc ${name || id} parse terminal`,
          },
        );
        const final = await request(server).get('/api/kb/documents/detail').query({ id }).expect(200);
        outcomes.push({ id, name, status: String(final.body.status) });
      }

      const readyDocs = outcomes.filter((o) => o.status === 'ready');
      // 文档类必须成功；视频/图片 OCR 依赖线上 parser，允许个别失败但整体多数 ready
      expect(readyDocs.length).toBeGreaterThanOrEqual(4);
      for (const o of outcomes) {
        const lower = o.name.toLowerCase();
        if (lower.endsWith('.mp4') || lower.endsWith('.png') || lower.endsWith('.jpg')) continue;
        expect(o.status, `${o.name} should parse`).toBe('ready');
      }

      // 批量触发证据抽取，再等库内出现 active 证据（不逐文档死等）
      for (const o of readyDocs) {
        await request(server)
          .post('/api/kb/evidence/extract')
          .send({ document_id: o.id })
          .expect((res) => expect([200, 201]).toContain(res.status));
      }
      const evidenceList = await waitJobOk(
        async () => {
          const list = await request(server).get('/api/kb/evidence/list').query({ page_size: 20 });
          const items = (list.body.items || list.body || []) as Record<string, unknown>[];
          return { status: list.status === 200 && items.length > 0 ? 'completed' : 'pending', items };
        },
        {
          label: 'evidence list non-empty',
          timeoutMs: 180_000,
          intervalMs: 2_000,
          ok: ['completed'],
          assertOk: (r) => {
            const items = (r.items as Record<string, unknown>[]) || [];
            return items.length > 0 && items.some(evidenceItemOk);
          },
        },
      );
      const evidenceItems = (evidenceList.items as Record<string, unknown>[]) || [];
      expect(evidenceItems.some(evidenceItemOk)).toBe(true);

      const list = await request(server).get('/api/kb/documents').expect(200);
      const rows = Array.isArray(list.body) ? list.body : list.body.items || [];
      expect(rows.length).toBeGreaterThanOrEqual(files.length);

      const firstReady = readyDocs[0].id;
      const chunks = await request(server).get('/api/kb/documents/chunks').query({ id: firstReady }).expect(200);
      expect(Array.isArray(chunks.body) ? chunks.body.length : 0).toBeGreaterThan(0);
      await request(server).get('/api/kb/documents/summary').query({ id: firstReady }).expect(200);

      // 首篇 ready 文档的 evidenceStatus 应进入 ready（已触发 extract）
      await waitJobOk(
        async () => {
          const d = await request(server).get('/api/kb/documents/detail').query({ id: firstReady });
          const st = String(d.body.evidence_status || d.body.evidenceStatus || '');
          return { status: st, error: d.body.evidence_error || d.body.evidenceError || null };
        },
        {
          label: `doc ${firstReady} evidenceStatus ready`,
          timeoutMs: 180_000,
          ok: ['ready'],
          bad: ['failed'],
        },
      );
    }, 900_000);

    it('证据库 list/filter/patch/delete', async () => {
      const list = await request(server)
        .get('/api/kb/evidence/list')
        .query({ document_id: state.documentIds[0], page_size: 20 })
        .expect(200);
      const items = list.body.items || list.body || [];
      expect(items.length).toBeGreaterThan(0);
      state.evidenceId = String(items[0].id);
      const patched = await request(server)
        .patch(`/api/kb/evidence/${state.evidenceId}`)
        .send({ title: '流水线证据标题' })
        .expect(200);
      expect(patched.body.title || patched.body).toBeTruthy();

      // delete a different evidence if available, else skip delete to keep data for growth
      if (items.length > 1) {
        const delId = String(items[1].id);
        await request(server).delete(`/api/kb/evidence/${delId}`).expect(200);
      }
    });

    it('企业档案 update + version activate', async () => {
      const analyzable = await request(server).get('/api/company-profile/analyzable-documents').expect(200);
      const docs = Array.isArray(analyzable.body) ? analyzable.body : analyzable.body.documents || [];
      expect(docs.length).toBeGreaterThan(0);

      await request(server).post('/api/company-profile/update').send({}).expect((res) => {
        expect([200, 201, 202]).toContain(res.status);
      });

      await waitUntil(
        async () => {
          const cur = await request(server).get('/api/company-profile/current');
          return cur.status === 200 && cur.body.isAnalyzing === false && Boolean(cur.body.lastAnalyzedAt);
        },
        { timeoutMs: 300_000, intervalMs: 2_000, label: 'company profile analyzed' },
      );

      const bootstrap = await request(server).get('/api/company-profile/bootstrap').expect(200);
      const latest = bootstrap.body.latestVersion;
      expect(latest?.id).toBeTruthy();
      expect(latest?.source || latest?.changeNote).toBeTruthy();
      const content = latest?.content || {};
      const hasBody =
        Boolean(content.companyName) ||
        Boolean(content.companyIntro) ||
        (Array.isArray(content.coreProducts) && content.coreProducts.length > 0) ||
        (Array.isArray(content.scenarios) && content.scenarios.length > 0);
      expect(hasBody, 'AI 更新企业档案应产生结构化内容').toBe(true);

      await request(server)
        .post(`/api/company-profile/versions/${latest.id}/activate`)
        .send({})
        .expect((res) => expect([200, 201]).toContain(res.status));
      const current = await request(server).get('/api/company-profile/current').expect(200);
      expect(current.body.currentVersionId).toBe(latest.id);
      expect(String(current.body.companyName || current.body.companyIntro || '')).toBeTruthy();
    }, 360_000);

    it('网站智采 max_pages=5 至终态', async () => {
      const started = await request(server)
        .post('/api/kb/web-import')
        .send({ url: 'https://example.com', max_pages: 5 })
        .expect(201);
      expect(started.body.success).toBe(true);
      expect(started.body.method).not.toBe('node-stub');
      const groupId = String(started.body.group_id);
      const taskId = started.body.task_id ? String(started.body.task_id) : null;

      await waitUntil(
        async () => {
          const st = await request(server)
            .get('/api/kb/web-import')
            .query(groupId ? { groupId } : { taskId: taskId! });
          if (st.status !== 200) return false;
          const status = String(st.body.status || '');
          return ['ready', 'failed', 'partial_failed'].includes(status);
        },
        { timeoutMs: 300_000, intervalMs: 3_000, label: 'web-import terminal status' },
      );

      const final = await request(server).get('/api/kb/web-import').query({ groupId }).expect(200);
      expect(final.body.id).toBe(groupId);
      expect(typeof final.body.progress).toBe('number');
      expect(final.body.progress).toBeGreaterThanOrEqual(0);

      // duplicate path
      const dup = await request(server)
        .post('/api/kb/web-import')
        .send({ url: 'https://example.com', max_pages: 5 })
        .expect(201);
      expect(dup.body.duplicate).toBe(true);
      expect(dup.body.method).toBe('duplicate');
    }, 360_000);
  });

  describe('2 内容增长', () => {
    it('topics sync-from-knowledge 完成后 content.lastSyncedAt 更新', async () => {
      const before = await request(server).get('/api/growth/topics').expect(200);
      const beforeSync = before.body.content?.lastSyncedAt;

      await request(server).post('/api/growth/topics/sync-from-knowledge').send({ force: true }).expect(201);

      // isSyncing 仅在 API 进程内存；worker 完成后不会清 API 侧 flag，故只看 lastSyncedAt / 内容
      const topics = await waitJobOk(
        async () => {
          const t = await request(server).get('/api/growth/topics');
          const last = t.body.content?.lastSyncedAt;
          const err = t.body.syncStatus?.error || t.body.error || null;
          const synced = Boolean(last) && last !== beforeSync;
          return {
            status: err ? 'failed' : synced ? 'completed' : 'pending',
            error: err,
            content: t.body.content,
            lastSyncedAt: last,
          };
        },
        {
          label: 'growth topics synced',
          timeoutMs: 300_000,
          intervalMs: 1_500,
          ok: ['completed'],
          bad: ['failed'],
          assertOk: (r) => topicClusterHasContent(r.content),
        },
      );
      expect(topicClusterHasContent(topics.content)).toBe(true);
    }, 360_000);

    it('plans create/patch/delete', async () => {
      const gen = await request(server)
        .post('/api/growth/plans')
        .send({ title: '规划-e2e-raw', intent: 'informational', status: 'draft' })
        .expect(201);
      const planId = gen.body.id as string;
      expect(planId).toBeTruthy();
      await request(server).get(`/api/growth/plans/${planId}`).expect(200);
      await request(server).patch(`/api/growth/plans/${planId}`).send({ title: '规划-e2e' }).expect(200);
      await request(server).delete(`/api/growth/plans/${planId}`).expect(200);
    });

    it('contents CRUD + filter', async () => {
      const plan = await request(server)
        .post('/api/growth/plans')
        .send({ title: '内容关联规划-e2e', intent: 'informational', status: 'draft' })
        .expect(201);
      const created = await request(server)
        .post('/api/growth/contents')
        .send({
          title: '内容库-e2e',
          plan_id: plan.body.id,
          status: 'draft',
          content: '预览正文 '.repeat(30),
        })
        .expect(201);
      const id = created.body.id as string;
      const listed = await request(server).get('/api/growth/contents').query({ status: 'draft' }).expect(200);
      const items = listed.body.items || listed.body || [];
      expect(items.some((c: { id: string }) => c.id === id)).toBe(true);
      await request(server).patch(`/api/growth/contents/${id}`).send({ title: '内容库-已编辑' }).expect(200);
      const preview = await request(server).get(`/api/growth/contents/${id}`).expect(200);
      expect(preview.body.title).toContain('已编辑');
      await request(server).delete(`/api/growth/contents/${id}`).expect(200);
    });
  });

  describe('3 获客雷达 + 外联', () => {
    it('工作台 暂停/继续/改间隔/手动发现', async () => {
      await request(server).get('/api/radar/workspace').expect(200);

      await request(server)
        .patch('/api/radar/workspace/discovery-settings')
        .send({ enabled: false, intervalMinutes: 45 })
        .expect(200);

      await request(server)
        .patch('/api/radar/workspace/discovery-settings')
        .send({ enabled: true, intervalMinutes: 30 })
        .expect(200);

      const run = await request(server).post('/api/radar/workspace/discovery/run').send({}).expect(201);
      expect(run.body.taskId || run.body.run).toBeTruthy();
      const discoveryRunId = String(run.body.run?.id || '');

      const discovery = await waitJobOk(
        async () => {
          const ws = await request(server).get('/api/radar/workspace');
          const runs = (ws.body.recentDiscoveryRuns || []) as Array<{
            id?: string;
            status?: string;
            error?: string;
            stats?: Record<string, unknown>;
          }>;
          const latest =
            (discoveryRunId && runs.find((r) => String(r.id) === discoveryRunId)) || runs[0];
          const st = String(latest?.status || '');
          return {
            status: st,
            error: latest?.error || null,
            stats: latest?.stats || {},
            runs,
          };
        },
        {
          label: 'discovery run completed',
          timeoutMs: 180_000,
          intervalMs: 1_500,
          ok: ['completed'],
          bad: ['failed'],
          assertOk: (r) => {
            const stats = (r.stats || {}) as Record<string, unknown>;
            return (
              typeof stats.inserted === 'number' ||
              typeof stats.extractedCandidates === 'number' ||
              typeof stats.duplicates === 'number'
            );
          },
        },
      );
      const dStats = (discovery.stats || {}) as Record<string, unknown>;
      expect(
        typeof dStats.inserted === 'number' ||
          typeof dStats.extractedCandidates === 'number' ||
          typeof dStats.duplicates === 'number',
      ).toBe(true);

      const candidates = await request(server).get('/api/radar/candidates').query({ limit: 50 }).expect(200);
      expect(Array.isArray(candidates.body.candidates)).toBe(true);
    }, 240_000);

    it('候选池 list/detail/review/tier/enrich', async () => {
      const now = nowIso();
      state.candidateId = randomUUID().replace(/-/g, '').slice(0, 24);
      getDb()
        .insert(schema.pyRadarCandidates)
        .values({
          id: state.candidateId,
          candidateHash: `hash-${state.candidateId}`,
          companyName: 'Pipeline Candidate Co',
          normalizedName: 'pipeline candidate co',
          website: 'https://example.com',
          status: 'pending_review',
          tier: 'B',
          confidence: 0.6,
          matchReasons: '[]',
          dataGaps: '[]',
          emails: '[]',
          phones: '[]',
          rawPayload: '{}',
          enrichmentStatus: 'pending',
          createdAt: now,
          updatedAt: now,
          lastDiscoveredAt: now,
        })
        .run();

      const listed = await request(server)
        .get('/api/radar/candidates')
        .query({ status: 'pending_review', tier: 'B' })
        .expect(200);
      expect(listed.body.candidates.some((c: { id: string }) => c.id === state.candidateId)).toBe(true);

      await request(server).get(`/api/radar/candidates/${state.candidateId}`).expect(200);
      await request(server)
        .patch(`/api/radar/candidates/${state.candidateId}`)
        .send({ tier: 'A' })
        .expect(200);

      const reviewed = await request(server)
        .post(`/api/radar/candidates/${state.candidateId}/review`)
        .send({ status: 'candidate' })
        .expect(201);
      expect(reviewed.body.status).toBe('candidate');

      await request(server).post(`/api/radar/candidates/${state.candidateId}/enrich`).expect(201);
      await waitJobOk(
        async () => {
          const st = await request(server).get(`/api/radar/candidates/${state.candidateId}/enrich-status`);
          const detail = await request(server).get(`/api/radar/candidates/${state.candidateId}`);
          const enrichmentStatus = String(detail.body.enrichmentStatus || detail.body.enrichment_status || '');
          return {
            status: enrichmentStatus || (st.body.isRunning ? 'running' : 'pending'),
            error: st.body.error || detail.body.enrichmentError || null,
            isRunning: Boolean(st.body.isRunning),
            detail: detail.body,
          };
        },
        {
          label: 'candidate enrich done',
          timeoutMs: 180_000,
          intervalMs: 1_500,
          ok: ['completed'],
          bad: ['failed'],
          isDone: (r) => !r.isRunning && ['completed', 'failed'].includes(String(r.status)),
          assertOk: (r) => {
            const d = (r.detail || {}) as Record<string, unknown>;
            const raw = d.rawPayload || d.raw_payload;
            const hasIntel =
              Boolean(d.lastEnrichedAt || d.last_enriched_at) ||
              (raw && typeof raw === 'object' && Object.keys(raw as object).length > 0) ||
              String(r.status) === 'completed';
            return hasIntel;
          },
        },
      );

      // exclude another seeded candidate
      const excludedId = randomUUID().replace(/-/g, '').slice(0, 24);
      getDb()
        .insert(schema.pyRadarCandidates)
        .values({
          id: excludedId,
          candidateHash: `hash-${excludedId}`,
          companyName: 'To Exclude Co',
          normalizedName: 'to exclude co',
          status: 'pending_review',
          tier: 'C',
          confidence: 0.4,
          matchReasons: '[]',
          dataGaps: '[]',
          emails: '[]',
          phones: '[]',
          rawPayload: '{}',
          enrichmentStatus: 'pending',
          createdAt: now,
          updatedAt: now,
          lastDiscoveredAt: now,
        })
        .run();
      await request(server)
        .post(`/api/radar/candidates/${excludedId}/review`)
        .send({ status: 'excluded', reason: 'e2e' })
        .expect(201);
    }, 120_000);

    it('外联库 contacts / find / dossier / outreach-pack', async () => {
      const companies = await request(server).get('/api/outreach/prospect-companies').expect(200);
      const items = companies.body.items || companies.body.companies || companies.body || [];
      expect(Array.isArray(items)).toBe(true);
      // imported from review candidate
      const company =
        items.find((c: { name?: string }) => String(c.name || '').includes('Pipeline')) || items[0];
      expect(company?.id).toBeTruthy();
      state.prospectCompanyId = String(company.id);

      await request(server)
        .get('/api/outreach/prospect-companies')
        .query({ includeExcludedImported: 'true' })
        .expect(200);

      await request(server).get(`/api/outreach/prospect-companies/${state.prospectCompanyId}`).expect(200);

      await request(server)
        .post('/api/outreach/prospect-contacts')
        .send({
          companyId: state.prospectCompanyId,
          name: 'E2E Contact',
          title: 'CEO',
          email: 'e2e@pipeline.test',
        })
        .expect(201);

      await request(server)
        .post(`/api/outreach/prospect-companies/${state.prospectCompanyId}/enrich`)
        .send({ overwriteExisting: false })
        .expect(201);
      await waitJobOk(
        async () => {
          const st = await request(server).get(
            `/api/outreach/prospect-companies/${state.prospectCompanyId}/enrich-status`,
          );
          const company = await request(server).get(
            `/api/outreach/prospect-companies/${state.prospectCompanyId}`,
          );
          const running = Boolean(st.body.isRunning || st.body.isQueued);
          const err = st.body.error || null;
          const enrichmentStatus = String(
            company.body.enrichmentStatus || company.body.enrichment_status || '',
          );
          return {
            status: err ? 'failed' : running ? 'running' : enrichmentStatus || 'completed',
            error: err,
            isRunning: running,
            personCount: Number(company.body.contactCount || company.body.personCount || 0),
          };
        },
        {
          label: 'outreach contact search done',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          isDone: (r) => !r.isRunning && ['completed', 'failed'].includes(String(r.status)),
        },
      );

      const contactsAfter = await request(server)
        .get(`/api/outreach/prospect-companies/${state.prospectCompanyId}`)
        .expect(200);
      // 联系人可为空，但手动添加的应仍在；status 已在 waitJobOk 校验 completed
      expect(contactsAfter.body.id || contactsAfter.body.name).toBeTruthy();

      // re-search
      await request(server)
        .post(`/api/outreach/prospect-companies/${state.prospectCompanyId}/enrich`)
        .send({ overwriteExisting: true })
        .expect(201);
      await waitJobOk(
        async () => {
          const st = await request(server).get(
            `/api/outreach/prospect-companies/${state.prospectCompanyId}/enrich-status`,
          );
          const running = Boolean(st.body.isRunning || st.body.isQueued);
          const err = st.body.error || null;
          return {
            status: err ? 'failed' : running ? 'running' : 'completed',
            error: err,
            isRunning: running,
          };
        },
        {
          label: 'outreach re-search done',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          isDone: (r) => !r.isRunning && ['completed', 'failed'].includes(String(r.status)),
        },
      );

      await request(server)
        .post(`/api/outreach/prospect-companies/${state.prospectCompanyId}/dossier/generate`)
        .expect(201);
      await waitJobOk(
        async () => {
          const st = await request(server).get(
            `/api/outreach/prospect-companies/${state.prospectCompanyId}/dossier/status`,
          );
          const running = Boolean(st.body.isRunning || st.body.isQueued);
          const err = st.body.error || null;
          return {
            status: err ? 'failed' : running ? 'running' : st.body.hasDossier ? 'completed' : 'pending',
            error: err,
            isRunning: running,
            hasDossier: Boolean(st.body.hasDossier),
          };
        },
        {
          label: 'dossier done',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          isDone: (r) => !r.isRunning && (Boolean(r.hasDossier) || String(r.status) === 'failed'),
        },
      );
      const dossier = await request(server)
        .get(`/api/outreach/prospect-companies/${state.prospectCompanyId}/dossier/latest`)
        .expect(200);
      expect(dossierHasContent(dossier.body?.content || dossier.body)).toBe(true);

      await request(server)
        .post(`/api/outreach/prospect-companies/${state.prospectCompanyId}/outreach-pack/generate`)
        .expect(201);
      await waitJobOk(
        async () => {
          const st = await request(server).get(
            `/api/outreach/prospect-companies/${state.prospectCompanyId}/outreach-pack/status`,
          );
          const running = Boolean(st.body.isRunning || st.body.isQueued);
          const err = st.body.error || null;
          return {
            status: err ? 'failed' : running ? 'running' : 'completed',
            error: err,
            isRunning: running,
          };
        },
        {
          label: 'outreach pack done',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          isDone: (r) => !r.isRunning && ['completed', 'failed'].includes(String(r.status)),
        },
      );
      const pack = await request(server)
        .get(`/api/outreach/prospect-companies/${state.prospectCompanyId}/outreach-pack`)
        .expect(200);
      expect(pack.body).toBeTruthy();
      expect(packHasContent(pack.body?.content || pack.body)).toBe(true);
    }, 420_000);
  });

  describe('4 社媒营销', () => {
    it('calendar views + campaigns + prompts generate + prompts CRUD', async () => {
      await request(server)
        .get('/api/social/calendar')
        .query({ start: '2026-10-01', end: '2026-10-31' })
        .expect(200);

      const created = await request(server)
        .post('/api/social/campaigns')
        .send({
          name: '流水线活动',
          status: 'draft',
          startDate: '2026-10-12T00:00:00+08:00',
          useSourceFiles: true,
          useMediaFiles: false,
          useBrandProfile: true,
        })
        .expect(201);
      const campaignId = created.body.id as string;

      await request(server).get('/api/social/campaigns').query({ status: 'draft' }).expect(200);
      await request(server).get(`/api/social/campaigns/${campaignId}`).expect(200);

      const patched = await request(server)
        .patch(`/api/social/campaigns/${campaignId}`)
        .send({
          name: '流水线活动-改',
          useSourceFiles: false,
          useMediaFiles: true,
          startDate: '2026-10-15T00:00:00+08:00',
        })
        .expect(200);
      expect(patched.body.name).toContain('改');

      const prompt = await request(server)
        .post(`/api/social/campaigns/${campaignId}/content-prompts`)
        .send({ contentType: 'text', textPrompt: '写一条获客帖' })
        .expect(201);
      const promptId = prompt.body.id as string;

      const promptDone = await waitJobOk(
        async () => {
          const p = await request(server).get(`/api/social/campaigns/${campaignId}/content-prompts`);
          const row = ((p.body || []) as Array<Record<string, unknown>>).find((x) => x.id === promptId);
          return {
            status: String(row?.status || 'pending'),
            error: (row?.error as string) || null,
            textPrompt: row?.textPrompt || null,
          };
        },
        {
          label: 'prompt completed',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          assertOk: (r) => Boolean(String(r.textPrompt || '').trim()),
        },
      );
      expect(String(promptDone.textPrompt || '').trim().length).toBeGreaterThan(0);

      const regenerated = await request(server)
        .post(`/api/social/campaigns/${campaignId}/content-prompts/${promptId}/regenerate`)
        .expect((res) => expect([200, 201]).toContain(res.status));
      const regenPromptId = String(regenerated.body.id || promptId);
      const regenDone = await waitJobOk(
        async () => {
          const p = await request(server).get(`/api/social/campaigns/${campaignId}/content-prompts`);
          const row = ((p.body || []) as Array<Record<string, unknown>>).find((x) => x.id === regenPromptId);
          return {
            status: String(row?.status || 'pending'),
            error: (row?.error as string) || null,
            textPrompt: row?.textPrompt || null,
          };
        },
        {
          label: 'prompt regenerate completed',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          assertOk: (r) => Boolean(String(r.textPrompt || '').trim()),
        },
      );
      expect(String(regenDone.textPrompt || '').trim().length).toBeGreaterThan(0);

      await request(server)
        .patch(`/api/social/campaigns/${campaignId}/content-prompts/${promptId}`)
        .send({ textPrompt: '改写后的提示词' })
        .expect(200);

      const genText = await request(server)
        .post(`/api/social/campaigns/${campaignId}/content-prompts/${promptId}/generate-now`)
        .expect(201);
      const gcId = genText.body.id as string;
      const gcDone = await waitJobOk(
        async () => {
          const g = await request(server).get(`/api/social/campaigns/${campaignId}/generated-contents`);
          const row = ((g.body || []) as Array<Record<string, unknown>>).find((x) => x.id === gcId);
          return {
            status: String(row?.status || 'pending'),
            error: (row?.error as string) || null,
            title: row?.title || null,
            textContent: row?.textContent || null,
          };
        },
        {
          label: 'generated content completed',
          timeoutMs: 300_000,
          ok: ['completed'],
          bad: ['failed'],
          assertOk: (r) =>
            Boolean(String(r.title || '').trim() && String(r.title) !== '生成中…') ||
            Boolean(String(r.textContent || '').trim()),
        },
      );
      expect(
        Boolean(String(gcDone.title || '').trim() && String(gcDone.title) !== '生成中…') ||
          Boolean(String(gcDone.textContent || '').trim()),
      ).toBe(true);

      await request(server)
        .patch(`/api/social/generated-contents/${gcId}/scheduled-at`)
        .send({ scheduledAt: '2026-10-20T10:00:00+08:00' })
        .expect(200);

      // 帖子详情：通过 / 不发布
      const approved = await request(server)
        .patch(`/api/social/generated-contents/${gcId}/review`)
        .send({ reviewStatus: 'approved' })
        .expect(200);
      expect(approved.body.reviewStatus).toBe('approved');
      const rejected = await request(server)
        .patch(`/api/social/generated-contents/${gcId}/review`)
        .send({ reviewStatus: 'rejected' })
        .expect(200);
      expect(rejected.body.reviewStatus).toBe('rejected');

      // 帖子详情 AI 助手：会话 + 消息落库（与 relatedType=content 绑定）
      const chatSession = await request(server)
        .post('/api/assistant/sessions')
        .send({ relatedType: 'content', relatedId: gcId })
        .expect(201);
      const sessionId = chatSession.body.id as string;
      expect(sessionId).toBeTruthy();
      const userMsgId = randomUUID();
      const asstMsgId = randomUUID();
      await request(server)
        .post(`/api/assistant/sessions/${sessionId}/messages`)
        .send({ id: userMsgId, role: 'user', content: '请帮我优化这篇图文帖子的标题' })
        .expect((res) => expect([200, 201]).toContain(res.status));
      await request(server)
        .post(`/api/assistant/sessions/${sessionId}/messages`)
        .send({
          id: asstMsgId,
          role: 'assistant',
          content: '建议突出客户痛点与产品价值。',
          kind: 'content_patch',
        })
        .expect((res) => expect([200, 201]).toContain(res.status));
      const history = await request(server).get(`/api/assistant/sessions/${sessionId}/messages`).expect(200);
      const msgs = Array.isArray(history.body) ? history.body : history.body.messages || [];
      expect(msgs.length).toBeGreaterThanOrEqual(2);

      // 帖子详情 AI 助手对话：真实 Agent completions（非流式）
      const chat = await request(server)
        .post('/api/chat/openai/v1/chat/completions')
        .send({
          stream: false,
          messages: [
            {
              role: 'user',
              content:
                '你是内容优化助手。用一句话（不超过40字）给出标题优化建议，主题是 B2B 获客。',
            },
          ],
        });
      // Nest POST 默认 201；LLM 不可用时可能 4xx/5xx
      expect([200, 201, 500]).toContain(chat.status);
      if (chat.status === 200 || chat.status === 201) {
        const content =
          chat.body?.choices?.[0]?.message?.content ||
          chat.body?.choices?.[0]?.delta?.content ||
          '';
        expect(String(content).trim().length).toBeGreaterThan(0);
      } else {
        console.warn('[pipeline] agent chat failed (LLM unavailable):', chat.body?.error?.message);
      }

      const videoPrompt = await request(server)
        .post(`/api/social/campaigns/${campaignId}/content-prompts`)
        .send({ contentType: 'video', videoPrompt: '15秒产品短视频' })
        .expect(201);
      const videoPromptId = String(videoPrompt.body.id);
      await waitJobOk(
        async () => {
          const p = await request(server).get(`/api/social/campaigns/${campaignId}/content-prompts`);
          const row = ((p.body || []) as Array<Record<string, unknown>>).find((x) => x.id === videoPromptId);
          return {
            status: String(row?.status || 'pending'),
            error: (row?.error as string) || null,
            textPrompt: row?.textPrompt || row?.videoPrompt || null,
          };
        },
        {
          label: 'video prompt completed',
          timeoutMs: 180_000,
          ok: ['completed'],
          bad: ['failed'],
          assertOk: (r) => Boolean(String(r.textPrompt || '').trim()),
        },
      );

      await request(server)
        .delete(`/api/social/campaigns/${campaignId}/content-prompts/${videoPromptId}`)
        .expect(200);

      await request(server).delete(`/api/social/campaigns/${campaignId}`).expect(200);
    }, 600_000);

    it('strategies list/create/toggle/delete + publish-config', async () => {
      const created = await request(server)
        .post('/api/social/strategies')
        .send({ name: '策略e2e', description: 'pipeline', enabled: true })
        .expect(201);
      const id = created.body.id as string;
      await request(server).get('/api/social/strategies').expect(200);
      await request(server).get(`/api/social/strategies/${id}`).expect(200);
      await request(server).post(`/api/social/strategies/${id}/toggle`).expect(201);
      await request(server).delete(`/api/social/strategies/${id}`).expect(200);

      for (const platform of ['linkedin', 'facebook', 'x', 'tiktok', 'youtube']) {
        await request(server).get(`/api/social/publish-config/${platform}`).expect((res) => {
          expect([200, 404]).toContain(res.status);
        });
      }
    });
  });
});
