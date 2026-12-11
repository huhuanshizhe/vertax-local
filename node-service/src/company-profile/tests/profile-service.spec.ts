import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import { JobsService } from '../../queue/jobs.service.js';
import { JOB_NAMES } from '../../queue/queue.constants.js';
import { CompanyProfileService } from '../company-profile.service.js';
import { registerCompanyProfileJobs } from '../company-profile.jobs.js';
import {
  cleanupTempDb,
  expectRejectDetail,
  expectThrowDetail,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

/** CompanyProfile 纯 DB 方法：当前档案/版本管理/补丁/重置。LLM 更新链路豁免。 */
describe('CompanyProfileService DB 方法', () => {
  let tmp: TempDbHandle;
  let svc: CompanyProfileService;
  let enqueue: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-cp-');
    seedTaskSettings({});
    enqueue = vi.fn(async () => ({ id: 'task-1' }));
    const jobs = { cancelByDocumentId: vi.fn(async () => 0), enqueue } as unknown as JobsService;
    svc = new CompanyProfileService(jobs);
  });
  afterEach(() => cleanupTempDb(tmp));

  it('getCurrent：ensureProfile 自动建空档案，companyName 默认空串', () => {
    const cur = svc.getCurrent();
    expect(cur.id).toBeTruthy();
    expect(cur.companyName).toBe('');
  });

  it('targetRegions 返回选项列表', () => {
    expect(svc.targetRegions().regions.length).toBeGreaterThan(0);
  });

  it('saveVersion 自增版本号；saveVersion/activateVersion 链路生效', () => {
    const v1 = svc.saveVersion({ content: { companyName: '甲公司' }, changeNote: '首版' });
    expect(v1.versionName).toBe('v1');
    const v2 = svc.saveVersion({ content: { companyName: '乙公司' }, changeNote: '次版' });
    expect(v2.versionName).toBe('v2');

    const act = svc.activateVersion(v1.id, '启用首版');
    expect(act.activated).toBe(true);
    expect(svc.getCurrent().currentVersionId).toBe(v1.id);
    const row = getDb().select().from(schema.companyProfileVersions).where(eq(schema.companyProfileVersions.id, v1.id)).get();
    expect(row?.status).toBe('active');
  });

  it('deleteVersion：不存在抛 notFound；存在可删', () => {
    expectThrowDetail(() => svc.deleteVersion('no-version'), '版本不存在');
    const v = svc.saveVersion({ content: {} });
    expect(svc.deleteVersion(v.id)).toEqual({ deleted: true });
    expect(() => svc.deleteVersion(v.id)).toThrow();
  });

  it('patchCurrent：写入 companyName 并读回', () => {
    svc.patchCurrent({ companyName: '测试公司', coreProducts: ['产品A'] });
    const cur = svc.getCurrent();
    expect(cur.companyName).toBe('测试公司');
    expect(cur.coreProducts).toEqual(['产品A']);
  });

  it('reset：需 confirm=true；确认后清空档案', () => {
    expectThrowDetail(() => svc.reset({}), 'confirm=true');
    svc.patchCurrent({ companyName: '待清空' });
    expect(svc.reset({ confirm: true })).toEqual({ reset: true });
    expect(svc.getCurrent().companyName).toBe('');
  });

  it('getBootstrap 返回 currentProfile 与 versions 结构', () => {
    svc.saveVersion({ content: { companyName: '丙' } });
    const bs = svc.getBootstrap();
    expect(bs.currentProfile).toBeDefined();
    expect(Array.isArray(bs.versions)).toBe(true);
    expect(bs).toHaveProperty('latestVersion');
    expect(bs).toHaveProperty('currentVersion');
  });

  it('getUpdateStatus：空档案返回未分析默认结构', () => {
    const st = svc.getUpdateStatus();
    expect(st.isAnalyzing).toBe(false);
    expect(st.startedAt).toBeNull();
    expect(st.error).toBeNull();
  });

  it('buildUpdateEvent：生成 SSE data 行，载荷含 type 与 updateStatus', () => {
    const line = svc.buildUpdateEvent('default', 'snapshot');
    expect(line.startsWith('data: ')).toBe(true);
    expect(line.endsWith('\n\n')).toBe(true);
    const payload = JSON.parse(line.slice(6, -2)) as {
      type: string;
      profileKey: string;
      updateStatus: { isAnalyzing: boolean };
    };
    expect(payload.type).toBe('snapshot');
    expect(payload.profileKey).toBe('default');
    expect(payload.updateStatus.isAnalyzing).toBe(false);
  });

  it('listAnalyzableDocuments：只返回 parseStatus=done 或 status=ready 的文档', () => {
    const now = nowIso();
    const mk = (over: Partial<Record<string, unknown>>) => {
      const id = 'doc-' + Math.random().toString(36).slice(2, 10);
      getDb()
        .insert(schema.kbDocuments)
        .values({
          id,
          title: '资料',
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
          ...over,
        })
        .run();
      return id;
    };
    const done = mk({ parseStatus: 'done', status: 'new' });
    const ready = mk({ parseStatus: 'pending', status: 'ready' });
    const skip = mk({ parseStatus: 'pending', status: 'new' });
    const ids = svc.listAnalyzableDocuments().map((d) => d.id);
    expect(ids).toContain(done);
    expect(ids).toContain(ready);
    expect(ids).not.toContain(skip);
  });

  it('activateVersion：不存在版本抛 notFound', () => {
    expectThrowDetail(() => svc.activateVersion('no-version'), '版本不存在');
  });

  it('activateVersion：把版本 content 应用到当前档案', () => {
    const v = svc.saveVersion({ content: { companyName: '甲公司', coreProducts: ['焊接臂'] } });
    svc.activateVersion(v.id, '启用');
    const cur = svc.getCurrent();
    expect(cur.companyName).toBe('甲公司');
    expect(cur.coreProducts).toEqual(['焊接臂']);
    expect(cur.currentVersionId).toBe(v.id);
  });

  it('saveVersion：带 baseVersionId 记为 branch，否则 manual', () => {
    const base = svc.saveVersion({ content: {} });
    const branch = svc.saveVersion({ baseVersionId: base.id, content: {} });
    const rows = getDb().select().from(schema.companyProfileVersions).all();
    expect(rows.find((r) => r.id === branch.id)?.source).toBe('branch');
    expect(rows.find((r) => r.id === base.id)?.source).toBe('manual');
  });

  it('patchCurrent：写 companyIntro，未知字段被忽略', () => {
    svc.patchCurrent({ companyIntro: '一段介绍', unknownField: 'x', companyName: '乙公司' });
    const cur = svc.getCurrent();
    expect(cur.companyIntro).toBe('一段介绍');
    expect(cur.companyName).toBe('乙公司');
    expect((cur as Record<string, unknown>).unknownField).toBeUndefined();
  });

  it('startUpdate：入队成功返回 accepted/taskId 并置 isAnalyzing', async () => {
    const res = await svc.startUpdate(['doc-1']);
    expect(res.accepted).toBe(true);
    expect(res.taskId).toBe('task-1');
    expect(enqueue).toHaveBeenCalledOnce();
    expect(svc.getCurrent().isAnalyzing).toBe(true);
  });

  it('startUpdate：正在分析中抛 conflict，不再入队', async () => {
    const current = svc.getCurrent();
    getDb().update(schema.companyProfile).set({ isAnalyzing: true, analyzingStartedAt: nowIso() }).where(eq(schema.companyProfile.id, current.id)).run();
    await expectRejectDetail(svc.startUpdate(), '正在分析中');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('startUpdate：入队失败 rethrow 并标记 analyzingError', async () => {
    enqueue = vi.fn(async () => {
      throw new Error('queue down');
    });
    const jobs = { cancelByDocumentId: vi.fn(async () => 0), enqueue } as unknown as JobsService;
    const svc2 = new CompanyProfileService(jobs);
    await expect(svc2.startUpdate()).rejects.toThrow('queue down');
    const profile = getDb().select().from(schema.companyProfile).get()!;
    expect(profile.analyzingError).toContain('queue down');
  });
});

describe('registerCompanyProfileJobs 处理器注册与转发', () => {
  it('注册 COMPANY_PROFILE_UPDATE，回调把 documentIds 转发给 handleUpdateJob', async () => {
    const handlers: Record<string, (job: unknown) => unknown> = {};
    const processor = {
      register: vi.fn((name: string, fn: (job: unknown) => unknown) => {
        handlers[name] = fn;
      }),
    };
    const handleUpdateJob = vi.fn(async () => ({ ok: true }));
    registerCompanyProfileJobs(processor as never, { handleUpdateJob } as never);

    expect(processor.register).toHaveBeenCalledWith(JOB_NAMES.COMPANY_PROFILE_UPDATE, expect.any(Function));
    await handlers[JOB_NAMES.COMPANY_PROFILE_UPDATE]({ data: { documentIds: ['d1', 'd2'] } });
    expect(handleUpdateJob).toHaveBeenCalledWith(['d1', 'd2']);
  });

  it('job.data 缺 documentIds 时转发空数组', async () => {
    const handlers: Record<string, (job: unknown) => unknown> = {};
    const processor = {
      register: vi.fn((name: string, fn: (job: unknown) => unknown) => {
        handlers[name] = fn;
      }),
    };
    const handleUpdateJob = vi.fn(async () => ({ ok: true }));
    registerCompanyProfileJobs(processor as never, { handleUpdateJob } as never);
    await handlers[JOB_NAMES.COMPANY_PROFILE_UPDATE]({ data: {} });
    expect(handleUpdateJob).toHaveBeenCalledWith([]);
  });
});
