import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobsService } from '../jobs.service.js';
import { JOB_NAMES, isQueueDisabled } from '../queue.constants.js';

type FakeJob = { name: string; data: Record<string, unknown>; remove: () => Promise<void> };

function makeQueue(
  waiting: FakeJob[] = [],
  delayed: FakeJob[] = [],
  failed: FakeJob[] = [],
  completed: FakeJob[] = [],
) {
  const removed: FakeJob[] = [];
  return {
    waiting,
    delayed,
    failed,
    completed,
    removed,
    add: vi.fn(async () => ({ id: 'job-1' })),
    obliterate: vi.fn(async () => {}),
    drain: vi.fn(async () => {}),
    getWaiting: async () => waiting,
    getDelayed: async () => delayed,
    getFailed: async () => failed,
    getCompleted: async () => completed,
  };
}

function job(name: string, documentId: string): FakeJob {
  return { name, data: { documentId }, remove: vi.fn(async () => {}) };
}

function failingJob(name: string, documentId: string): FakeJob {
  return { name, data: { documentId }, remove: vi.fn(async () => { throw new Error('boom'); }) };
}

afterEach(() => {
  delete process.env.VERTAX_DISABLE_QUEUE;
});

describe('JobsService', () => {
  describe('enqueue', () => {
    it('无 queue 时返回 noop，不抛错', async () => {
      const svc = new JobsService(undefined);
      const r = await svc.enqueue(JOB_NAMES.KB_PARSE, { documentId: 'x' });
      expect(r.id).toBe('noop-' + JOB_NAMES.KB_PARSE);
    });

    it('队列禁用时返回 noop', async () => {
      process.env.VERTAX_DISABLE_QUEUE = '1';
      const q = makeQueue();
      const svc = new JobsService(q as never);
      const r = await svc.enqueue(JOB_NAMES.KB_PARSE, {});
      expect(r.id).toContain('noop');
      expect(q.add).not.toHaveBeenCalled();
    });

    it('有 queue 时透传 name/data/opts 并返回 job.id', async () => {
      const q = makeQueue();
      const svc = new JobsService(q as never);
      const r = await svc.enqueue(JOB_NAMES.KB_PARSE, { documentId: 'd1' }, { jobId: 'kb-parse-d1', attempts: 3 });
      expect(q.add).toHaveBeenCalledWith(
        JOB_NAMES.KB_PARSE,
        { documentId: 'd1' },
        expect.objectContaining({ jobId: 'kb-parse-d1', attempts: 3, removeOnComplete: 1000, removeOnFail: 5000 }),
      );
      expect(r.id).toBe('job-1');
    });
  });

  describe('obliterate / drain', () => {
    it('无 queue 或禁用时直接返回 drained:true，不调用底层', async () => {
      const svc = new JobsService(undefined);
      expect(await svc.obliterate()).toEqual({ drained: true });
      expect(await svc.drain()).toEqual({ drained: true });
    });

    it('有 queue 时调用底层 obliterate/drain', async () => {
      const q = makeQueue();
      const svc = new JobsService(q as never);
      await svc.obliterate();
      await svc.drain();
      expect(q.obliterate).toHaveBeenCalledWith({ force: true });
      expect(q.drain).toHaveBeenCalledWith(true);
    });
  });

  describe('cancelByDocumentId', () => {
    it('无 queue / 禁用 / 空 id 返回 0', async () => {
      expect(await new JobsService(undefined).cancelByDocumentId('d1')).toBe(0);
      process.env.VERTAX_DISABLE_QUEUE = '1';
      const q = makeQueue([job(JOB_NAMES.KB_PARSE, 'd1')]);
      expect(await new JobsService(q as never).cancelByDocumentId('d1')).toBe(0);
      delete process.env.VERTAX_DISABLE_QUEUE;
      expect(await new JobsService(makeQueue()).cancelByDocumentId('')).toBe(0);
    });

    it('只移除匹配 documentId 的 KB_PARSE/KB_EVIDENCE（waiting+delayed 两态）', async () => {
      const target = job(JOB_NAMES.KB_PARSE, 'target');
      const evidence = job(JOB_NAMES.KB_EVIDENCE, 'target');
      const otherDoc = job(JOB_NAMES.KB_PARSE, 'other');
      const nonKb = job(JOB_NAMES.RADAR_DISCOVER, 'target');
      const q = makeQueue([target, otherDoc, nonKb], [evidence]);
      const svc = new JobsService(q as never);

      const removed = await svc.cancelByDocumentId('target');
      expect(removed).toBe(2);
      expect(target.remove).toHaveBeenCalledTimes(1);
      expect(evidence.remove).toHaveBeenCalledTimes(1);
      // 其它文档、非 KB 任务保留
      expect(otherDoc.remove).not.toHaveBeenCalled();
      expect(nonKb.remove).not.toHaveBeenCalled();
    });

    it('documentId 不匹配时不移除任何任务', async () => {
      const j = job(JOB_NAMES.KB_PARSE, 'other');
      const q = makeQueue([j]);
      const svc = new JobsService(q as never);
      expect(await svc.cancelByDocumentId('target')).toBe(0);
      expect(j.remove).not.toHaveBeenCalled();
    });

    it('同时清理 failed/completed 历史账本中的匹配 KB 任务', async () => {
      const failed = job(JOB_NAMES.KB_PARSE, 'target');
      const done = job(JOB_NAMES.KB_EVIDENCE, 'target');
      const q = makeQueue([], [], [failed], [done]);
      const svc = new JobsService(q as never);
      const removed = await svc.cancelByDocumentId('target');
      expect(removed).toBe(2);
      expect(failed.remove).toHaveBeenCalledTimes(1);
      expect(done.remove).toHaveBeenCalledTimes(1);
    });

    it('failed/completed 清理失败仅告警，不抛错、不阻塞删除', async () => {
      const failed = failingJob(JOB_NAMES.KB_PARSE, 'target');
      const done = failingJob(JOB_NAMES.KB_EVIDENCE, 'target');
      const q = makeQueue([], [], [failed], [done]);
      const svc = new JobsService(q as never);
      await expect(svc.cancelByDocumentId('target')).resolves.toBe(0);
    });

    it('waiting/delayed 活任务清理失败时抛错中止', async () => {
      const live = failingJob(JOB_NAMES.KB_PARSE, 'target');
      const q = makeQueue([live]);
      const svc = new JobsService(q as never);
      await expect(svc.cancelByDocumentId('target')).rejects.toThrow('boom');
    });
  });

  it('isQueueDisabled 工具位判定', () => {
    delete process.env.VERTAX_DISABLE_QUEUE;
    expect(isQueueDisabled()).toBe(false);
    process.env.VERTAX_DISABLE_QUEUE = 'true';
    expect(isQueueDisabled()).toBe(true);
  });
});
