import type { JobProcessor } from '../queue/job.processor.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import type { RadarService } from './radar.service.js';

/** 注册雷达相关队列处理器到统一 JobProcessor。 */
export function registerRadarJobs(processor: JobProcessor, radarService: RadarService): void {
  processor.register(JOB_NAMES.RADAR_DISCOVER, (job) => radarService.handleDiscoverJob(job));
  processor.register(JOB_NAMES.RADAR_ENRICH, (job) => radarService.handleEnrichJob(job));
}
