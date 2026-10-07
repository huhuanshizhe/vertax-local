import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { LicenseModule } from '../license/license.module.js';
import { SocialModule } from '../social/social.module.js';
import { ScannersScheduler } from './scanners.scheduler.js';

@Module({
  imports: [ScheduleModule.forRoot(), LicenseModule, SocialModule],
  providers: [ScannersScheduler],
})
export class ScheduleAppModule {}
