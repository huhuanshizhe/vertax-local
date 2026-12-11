import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { SocialController } from './social.controller.js';
import { SocialService } from './social.service.js';

export { registerSocialJobs } from './social.jobs.js';

@Module({
  imports: [QueueModule],
  controllers: [SocialController],
  providers: [SocialService],
  exports: [SocialService],
})
export class SocialModule {}
