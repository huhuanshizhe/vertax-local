import { Inject, Module, OnModuleInit } from '@nestjs/common';
import { CompanyProfileModule } from '../company-profile/company-profile.module.js';
import { CompanyProfileService } from '../company-profile/company-profile.service.js';
import { GrowthModule } from '../growth/growth.module.js';
import { GrowthService } from '../growth/growth.service.js';
import { KbModule } from '../kb/kb.module.js';
import { KbService } from '../kb/kb.service.js';
import { SocialModule } from '../social/social.module.js';
import { SocialService } from '../social/social.service.js';
import { JobProcessor } from './job.processor.js';
import { registerCompanyProfileJobs } from '../company-profile/company-profile.jobs.js';
import { registerGrowthJobs } from '../growth/growth.jobs.js';
import { registerKbJobs } from '../kb/kb.jobs.js';
import { registerSocialJobs } from '../social/social.jobs.js';
import { RadarModule } from '../radar/radar.module.js';
import { RadarService } from '../radar/radar.service.js';
import { OutreachModule } from '../outreach/outreach.module.js';
import { OutreachService } from '../outreach/outreach.service.js';
import { registerRadarJobs } from '../radar/radar.jobs.js';
import { registerOutreachJobs } from '../outreach/outreach.jobs.js';

@Module({
  imports: [
    KbModule,
    CompanyProfileModule,
    GrowthModule,
    SocialModule,
    RadarModule,
    OutreachModule,
  ],
  providers: [JobProcessor],
  exports: [JobProcessor],
})
export class JobHandlersModule implements OnModuleInit {
  constructor(
    @Inject(JobProcessor) private readonly processor: JobProcessor,
    @Inject(KbService) private readonly kb: KbService,
    @Inject(CompanyProfileService) private readonly companyProfile: CompanyProfileService,
    @Inject(GrowthService) private readonly growth: GrowthService,
    @Inject(SocialService) private readonly social: SocialService,
    @Inject(RadarService) private readonly radar: RadarService,
    @Inject(OutreachService) private readonly outreach: OutreachService,
  ) {}

  onModuleInit() {
    registerKbJobs(this.processor, this.kb);
    registerCompanyProfileJobs(this.processor, this.companyProfile);
    registerGrowthJobs(this.processor, this.growth);
    registerSocialJobs(this.processor, this.social);
    registerRadarJobs(this.processor, this.radar);
    registerOutreachJobs(this.processor, this.outreach);
  }
}
