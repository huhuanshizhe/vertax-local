import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { GrowthController } from './growth.controller.js';
import { GrowthService } from './growth.service.js';

export { registerGrowthJobs } from './growth.jobs.js';

@Module({
  imports: [QueueModule],
  controllers: [GrowthController],
  providers: [GrowthService],
  exports: [GrowthService],
})
export class GrowthModule {}
