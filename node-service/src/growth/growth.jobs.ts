import type { Job } from 'bullmq';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { JobProcessor } from '../queue/job.processor.js';
import type { GrowthService } from './growth.service.js';

export function registerGrowthJobs(processor: JobProcessor, growth: GrowthService): void {
  processor.register(JOB_NAMES.GROWTH_SYNC_TOPICS, async (job: Job) => {
    const profileKey = String(job.data.profileKey || 'default');
    return growth.handleSyncJob(profileKey);
  });
}
