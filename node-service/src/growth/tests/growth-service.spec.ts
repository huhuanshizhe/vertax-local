import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import { JobsService } from '../../queue/jobs.service.js';
import { JOB_NAMES } from '../../queue/queue.constants.js';
import { GrowthService } from '../growth.service.js';
import { registerGrowthJobs } from '../growth.jobs.js';
import {
  cleanupTempDb,
  expectThrowDetail,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('GrowthService 同步 DB 方法（plan/content/topics）', () => {
  let tmp: TempDbHandle;
  let svc: GrowthService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-growth-');
    seedTaskSettings({});
    const jobs = { enqueue: vi.fn(async () => ({ id: 'j-1' })) } as unknown as JobsService;
    svc = new GrowthService(jobs);
  });
  afterEach(() => cleanupTempDb(tmp));

  it('getTopics：ensureTopicCluster 自动建默认内容，source_meta 为 null', () => {
    const t = svc.getTopics();
    expect(t.content).toBeDefined();
    expect(t.source_meta).toBeNull();
    expect(t.syncStatus.isSyncing).toBe(false);
  });

  it('getSyncStatus：默认返回未同步结构', () => {
    const s = svc.getSyncStatus();
    expect(s.isSyncing).toBe(false);
    expect(s.startedAt).toBeNull();
    expect(s.error).toBeNull();
  });

  it('saveTopics：空 content 抛 badRequest；正常写入读回 content/source_meta', () => {
    expectThrowDetail(() => svc.saveTopics({}), 'content 不能为空');
    const saved = svc.saveTopics({
      content: { clusters: [{ topic: '焊接臂' }] },
      source_meta: { source: 'manual' },
    });
    expect(saved.content).toEqual({ clusters: [{ topic: '焊接臂' }] });
    expect(saved.source_meta).toEqual({ source: 'manual' });
  });

  it('createPlan：空标题抛 badRequest；正常创建并 getPlan 读回', () => {
    expectThrowDetail(() => svc.createPlan({}), '标题不能为空');
    const plan = svc.createPlan({
      title: '欧洲市场内容规划',
      target_keywords: ['welding cell'],
      intent: 'commercial',
      status: 'draft',
    });
    expect(plan.title).toBe('欧洲市场内容规划');
    expect(plan.target_keywords).toEqual(['welding cell']);
    expect(plan.status).toBe('draft');
    expect(svc.getPlan(plan.id).title).toBe('欧洲市场内容规划');
  });

  it('getPlan：不存在抛 notFound', () => {
    expectThrowDetail(() => svc.getPlan('no-plan'), '内容规划不存在');
  });

  it('patchPlan：更新 title/status；不存在抛 notFound', () => {
    const plan = svc.createPlan({ title: '原标题' });
    const patched = svc.patchPlan(plan.id, { title: '新标题', status: 'ready' });
    expect(patched.title).toBe('新标题');
    expect(patched.status).toBe('ready');
    expectThrowDetail(() => svc.patchPlan('no-plan', { title: 'x' }), '内容规划不存在');
  });

  it('deletePlan 软删：listPlans 排除，getPlan 抛 notFound', () => {
    const plan = svc.createPlan({ title: '待删规划' });
    svc.deletePlan(plan.id);
    expect(svc.listPlans({}).items.map((p) => p.id)).not.toContain(plan.id);
    expectThrowDetail(() => svc.getPlan(plan.id), '内容规划不存在');
  });

  it('listPlans：按 status 过滤，content_count 统计关联内容', () => {
    const plan = svc.createPlan({ title: 'A 规划', status: 'draft' });
    svc.createContent({ title: '内容1', plan_id: plan.id, status: 'draft' });
    svc.createContent({ title: '内容2', plan_id: plan.id, status: 'ready' });
    const all = svc.listPlans({});
    expect(all.total).toBeGreaterThanOrEqual(1);
    const found = all.items.find((p) => p.id === plan.id)!;
    expect(found.content_count).toBe(2);
    const readyOnly = svc.listPlans({ status: 'ready' });
    expect(readyOnly.items.every((p) => p.status === 'ready')).toBe(true);
  });

  it('createContent：空标题抛 badRequest；正常创建并 getContent 读回', () => {
    expectThrowDetail(() => svc.createContent({}), '标题不能为空');
    const c = svc.createContent({
      title: '焊接臂选型指南',
      content: '正文',
      keywords: ['welding'],
      status: 'draft',
      generated_by: 'manual',
    });
    expect(c.title).toBe('焊接臂选型指南');
    expect(c.keywords).toEqual(['welding']);
    expect(svc.getContent(c.id).title).toBe('焊接臂选型指南');
  });

  it('getContent：不存在抛 notFound', () => {
    expectThrowDetail(() => svc.getContent('no-content'), '内容不存在');
  });

  it('patchContent：更新 title/status；deleteContent 软删；bulkDeleteContents 返回计数', () => {
    const c = svc.createContent({ title: '原内容' });
    const patched = svc.patchContent(c.id, { title: '改后', status: 'ready' });
    expect(patched.title).toBe('改后');
    expect(patched.status).toBe('ready');
    expectThrowDetail(() => svc.patchContent('no-content', { title: 'x' }), '内容不存在');

    const c2 = svc.createContent({ title: '批量删1' });
    const c3 = svc.createContent({ title: '批量删2' });
    const res = svc.bulkDeleteContents({ ids: [c2.id, c3.id] });
    expect(res.deleted).toBe(2);
    expectThrowDetail(() => svc.getContent(c2.id), '内容不存在');
  });

  it('listContents：按 status / plan_id 过滤', () => {
    const plan = svc.createPlan({ title: '过滤规划' });
    svc.createContent({ title: 'p1', plan_id: plan.id, status: 'ready' });
    svc.createContent({ title: 'p2', plan_id: plan.id, status: 'draft' });
    svc.createContent({ title: '独立', status: 'ready' });
    const byStatus = svc.listContents({ status: 'ready' });
    expect(byStatus.items.every((c) => c.status === 'ready')).toBe(true);
    const byPlan = svc.listContents({ plan_id: plan.id });
    expect(byPlan.total).toBe(2);
  });

  it('contentStats：按 draft/ready/published/ai 分桶计数', () => {
    svc.createContent({ title: 'd1', status: 'draft' });
    svc.createContent({ title: 'r1', status: 'ready' });
    svc.createContent({ title: 'r2', status: 'ready', generated_by: 'ai' });
    const stats = svc.contentStats();
    expect(stats.draft).toBe(1);
    expect(stats.ready).toBe(2);
    expect(stats.published).toBe(0);
    expect(stats.ai).toBe(1);
    expect(stats.total).toBe(3);
  });

  it('seoScore：基于内容元数据返回评分对象', () => {
    const c = svc.createContent({
      title: '评分内容',
      meta_title: 'Welding Cell Guide',
      meta_description: 'A practical guide to welding cells for EV assembly lines.',
      content: 'welding cell '.repeat(20),
      keywords: ['welding'],
    });
    const score = svc.seoScore(c.id);
    expect(score).toBeTypeOf('object');
  });
});

describe('registerGrowthJobs 处理器注册与转发', () => {
  it('注册 GROWTH_SYNC_TOPICS，解析 profileKey/focusSegment/evidenceIds 并转发', async () => {
    const handlers: Record<string, (job: unknown) => unknown> = {};
    const processor = {
      register: vi.fn((name: string, fn: (job: unknown) => unknown) => {
        handlers[name] = fn;
      }),
    };
    const handleSyncJob = vi.fn(async () => ({ ok: true }));
    registerGrowthJobs(processor as never, { handleSyncJob } as never);

    expect(processor.register).toHaveBeenCalledWith(JOB_NAMES.GROWTH_SYNC_TOPICS, expect.any(Function));
    await handlers[JOB_NAMES.GROWTH_SYNC_TOPICS]({
      data: { focusSegment: 'smb', evidenceIds: ['e1', 'e2'] },
    });
    expect(handleSyncJob).toHaveBeenCalledWith(
      'default',
      expect.objectContaining({ focusSegment: 'smb', evidenceIds: ['e1', 'e2'] }),
    );
  });

  it('下划线别名 focus_segment / evidence_ids 同样解析，缺省 profileKey=default、focusSegment=null', async () => {
    const handlers: Record<string, (job: unknown) => unknown> = {};
    const processor = {
      register: vi.fn((name: string, fn: (job: unknown) => unknown) => {
        handlers[name] = fn;
      }),
    };
    const handleSyncJob = vi.fn(async () => ({ ok: true }));
    registerGrowthJobs(processor as never, { handleSyncJob } as never);
    await handlers[JOB_NAMES.GROWTH_SYNC_TOPICS]({
      data: { focus_segment: 'enterprise', evidence_ids: ['e9'] },
    });
    expect(handleSyncJob).toHaveBeenCalledWith(
      'default',
      expect.objectContaining({ focusSegment: 'enterprise', evidenceIds: ['e9'] }),
    );
  });
});
