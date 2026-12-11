import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { CompanyProfileController } from './company-profile.controller.js';
import { CompanyProfileService } from './company-profile.service.js';

export { registerCompanyProfileJobs } from './company-profile.jobs.js';

@Module({
  imports: [QueueModule],
  controllers: [CompanyProfileController],
  providers: [CompanyProfileService],
  exports: [CompanyProfileService],
})
export class CompanyProfileModule {}
