import { Module } from '@nestjs/common';
import { LicenseModule } from '../license/license.module.js';
import { SocialModule } from '../social/social.module.js';
import { ScannersScheduler } from './scanners.scheduler.js';

@Module({
  imports: [LicenseModule, SocialModule],
  providers: [ScannersScheduler],
})
export class ScheduleAppModule {}
