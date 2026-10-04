import type { Job } from 'bullmq';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { JobProcessor } from '../queue/job.processor.js';
import type { GrowthService } from './growth.service.js';

export function registerGrowthJobs(processor: JobProcessor, growth: GrowthService): void {
  processor.register(JOB_NAMES.GROWTH_SYNC_TOPICS, async (job: Job) => {
    const profileKey = String(job.data.profileKey || 'default');
    const focusSegment =
      job.data.focusSegment != null
        ? String(job.data.focusSegment)
        : job.data.focus_segment != null
          ? String(job.data.focus_segment)
          : null;
    const evidenceIds = Array.isArray(job.data.evidenceIds)
      ? job.data.evidenceIds.map(String)
      : Array.isArray(job.data.evidence_ids)
        ? job.data.evidence_ids.map(String)
        : undefined;
    return growth.handleSyncJob(profileKey, { focusSegment, evidenceIds });
  });
}
