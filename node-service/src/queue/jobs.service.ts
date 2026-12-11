import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { DEFAULT_QUEUE_NAME, JOB_NAMES, isQueueDisabled, type JobName } from './queue.constants.js';

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    @Optional() @InjectQueue(DEFAULT_QUEUE_NAME) private readonly queue?: Queue,
  ) {}

  async enqueue(
    name: JobName,
    data: Record<string, unknown> = {},
    opts?: {
      jobId?: string;
      attempts?: number;
      removeOnComplete?: boolean | number;
      removeOnFail?: boolean | number;
    },
  ) {
    if (!this.queue || isQueueDisabled()) {
      this.logger.debug(`noop enqueue ${name} (queue disabled)`);
      return { id: `noop-${name}`, name };
    }
    const job = await this.queue.add(name, data, {
      jobId: opts?.jobId,
      attempts: opts?.attempts ?? 1,
      removeOnComplete: opts?.removeOnComplete ?? 1000,
      removeOnFail: opts?.removeOnFail ?? 5000,
    });
    this.logger.log(`enqueued ${name} id=${job.id}`);
    return { id: job.id, name };
  }

  async obliterate(): Promise<{ drained: boolean }> {
    if (!this.queue || isQueueDisabled()) return { drained: true };
    await this.queue.obliterate({ force: true });
    return { drained: true };
  }

  async drain(): Promise<{ drained: boolean }> {
    if (!this.queue || isQueueDisabled()) return { drained: true };
    await this.queue.drain(true);
    return { drained: true };
  }

  /**
   * 清理指定文档关联的 KB 解析、证据抽取任务，分级处理：
   * - waiting/delayed（活任务，尚未执行）：必须摘除，remove 失败则抛错中止删除，
   *   避免文档已删、job 仍被 worker 捞起执行。
   * - failed/completed（已结束的历史账本）：仅清理残留记录，remove 失败只告警、不阻塞删除。
   * - active（正在执行）：不强行中断，由 worker 端 missing_document 兜底跳过。
   */
  async cancelByDocumentId(documentId: string): Promise<number> {
    if (!this.queue || isQueueDisabled() || !documentId) return 0;
    const KB_JOBS = new Set<string>([JOB_NAMES.KB_PARSE, JOB_NAMES.KB_EVIDENCE]);
    let removed = 0;

    // 活任务：失败向上冒泡，让删除主流程中止并报错
    for (const getter of ['getWaiting', 'getDelayed'] as const) {
      const jobs = await this.queue[getter]();
      for (const job of jobs) {
        if (!KB_JOBS.has(job.name)) continue;
        if (String(job.data?.documentId || '') !== documentId) continue;
        await job.remove();
        removed += 1;
      }
    }

    // 死账本：失败仅告警，不影响删除
    for (const getter of ['getFailed', 'getCompleted'] as const) {
      const jobs = await this.queue[getter]();
      for (const job of jobs) {
        if (!KB_JOBS.has(job.name)) continue;
        if (String(job.data?.documentId || '') !== documentId) continue;
        try {
          await job.remove();
          removed += 1;
        } catch (err) {
          this.logger.warn(`skip cleanup of historical KB job ${String(job.id)}: ${String(err)}`);
        }
      }
    }

    return removed;
  }
}
