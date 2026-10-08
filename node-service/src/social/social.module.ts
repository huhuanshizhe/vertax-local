import { Module } from '@nestjs/common';
import { AppSettingsModule } from '../app-settings/app-settings.module.js';
import { QueueModule } from '../queue/queue.module.js';
import { KbModule } from '../kb/kb.module.js';
import { SocialBrowserService } from './social-browser.service.js';
import { SocialController } from './social.controller.js';
import { SocialService } from './social.service.js';

export { registerSocialJobs } from './social.jobs.js';

@Module({
  imports: [QueueModule, KbModule, AppSettingsModule],
  controllers: [SocialController],
  providers: [SocialService, SocialBrowserService],
  exports: [SocialService, SocialBrowserService],
})
export class SocialModule {}
