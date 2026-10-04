import type { JobProcessor } from '../queue/job.processor.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { OutreachService } from './outreach.service.js';

/** 注册外联相关队列处理器到统一 JobProcessor。 */
export function registerOutreachJobs(processor: JobProcessor, outreachService: OutreachService): void {
  processor.register(JOB_NAMES.OUTREACH_CONTACTS, (job) => outreachService.handleContactSearchJob(job));
  processor.register(JOB_NAMES.OUTREACH_DOSSIER, (job) => outreachService.handleDossierJob(job));
  processor.register(JOB_NAMES.OUTREACH_PACK, (job) => outreachService.handleOutreachPackJob(job));
}
