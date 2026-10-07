import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { DEFAULT_QUEUE_NAME, isQueueDisabled, type JobName } from './queue.constants.js';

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
}
