import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { DEFAULT_QUEUE_NAME, JOB_NAMES } from './queue.constants.js';

/**
 * Single WorkerHost for queue `default`. Dispatches by job name.
 * Heavy handlers live in domain modules; registered via JobHandlers registry.
 */
const LOCK_DURATION_MS = Number(process.env.WORKER_LOCK_DURATION_MS || 600_000); // 10m
const LOCK_RENEW_MS = Number(process.env.WORKER_LOCK_RENEW_MS || Math.floor(LOCK_DURATION_MS / 2));

@Processor(DEFAULT_QUEUE_NAME, {
  concurrency: Number(process.env.WORKER_CONCURRENCY || 16),
  // Long enrich/discovery/LLM jobs exceed BullMQ's 30s default lock TTL.
  lockDuration: LOCK_DURATION_MS,
  lockRenewTime: LOCK_RENEW_MS,
  stalledInterval: LOCK_DURATION_MS,
  maxStalledCount: 2,
})
export class JobProcessor extends WorkerHost {
  private readonly logger = new Logger(JobProcessor.name);
  private readonly handlers = new Map<string, (job: Job) => Promise<unknown>>();
  private discoveryLock = false;

  register(name: string, handler: (job: Job) => Promise<unknown>) {
    this.handlers.set(name, handler);
  }

  async process(job: Job): Promise<unknown> {
    const handler = this.handlers.get(job.name);
    if (!handler) {
      this.logger.warn(`no handler for job ${job.name}`);
      return { skipped: true, name: job.name };
    }

    if (job.name === JOB_NAMES.RADAR_DISCOVER) {
      if (this.discoveryLock) {
        this.logger.warn('discovery already running, skip');
        return { skipped: true, reason: 'discovery_lock' };
      }
      this.discoveryLock = true;
      try {
        return await handler(job);
      } finally {
        this.discoveryLock = false;
      }
    }

    return handler(job);
  }
}
