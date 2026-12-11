import type { Job } from 'bullmq';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { JobProcessor } from '../queue/job.processor.js';
import type { KbService } from './kb.service.js';

export function registerKbJobs(processor: JobProcessor, kb: KbService): void {
  processor.register(JOB_NAMES.KB_PARSE, async (job: Job) => {
    const documentId = String(job.data.documentId || '');
    if (!documentId) return { skipped: true, reason: 'missing_documentId' };
    return kb.handleParseJob(documentId);
  });

  processor.register(JOB_NAMES.KB_EVIDENCE, async (job: Job) => {
    const documentId = String(job.data.documentId || '');
    if (!documentId) return { skipped: true, reason: 'missing_documentId' };
    return kb.handleEvidenceJob(documentId);
  });
}
