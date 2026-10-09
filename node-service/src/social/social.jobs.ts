import type { Job } from 'bullmq';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { JobProcessor } from '../queue/job.processor.js';
import type { SocialService } from './social.service.js';

export function registerSocialJobs(processor: JobProcessor, social: SocialService): void {
  processor.register(JOB_NAMES.SOCIAL_PROMPT, async (job: Job) => {
    const campaignId = String(job.data.campaignId || '');
    const promptId = String(job.data.promptId || '');
    if (!campaignId || !promptId) return { skipped: true };
    return social.handlePromptJob(campaignId, promptId);
  });

  processor.register(JOB_NAMES.SOCIAL_CONTENT, async (job: Job) => {
    const campaignId = String(job.data.campaignId || '');
    const generatedContentId = String(job.data.generatedContentId || '');
    const promptId = job.data.promptId ? String(job.data.promptId) : undefined;
    if (!campaignId || !generatedContentId) return { skipped: true };
    return social.handleContentJob(campaignId, generatedContentId, promptId);
  });

  processor.register(JOB_NAMES.SOCIAL_PUBLISH, async (job: Job) => {
    const generatedContentId = String(job.data.generatedContentId || '');
    if (!generatedContentId) return { skipped: true };
    const platforms = Array.isArray(job.data.platforms)
      ? job.data.platforms.map((p: unknown) => String(p || '').trim()).filter(Boolean)
      : undefined;
    return social.executeBrowserPublish(generatedContentId, platforms);
  });
}
