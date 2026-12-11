import type { Job } from 'bullmq';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { JobProcessor } from '../queue/job.processor.js';
import type { CompanyProfileService } from './company-profile.service.js';

export function registerCompanyProfileJobs(processor: JobProcessor, service: CompanyProfileService): void {
  processor.register(JOB_NAMES.COMPANY_PROFILE_UPDATE, async (job: Job) => {
    const documentIds = (job.data.documentIds as string[]) || [];
    return service.handleUpdateJob(documentIds);
  });
}
