import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { OutreachModule } from '../outreach/outreach.module.js';
import { RadarController } from './radar.controller.js';
import { RadarService } from './radar.service.js';

@Module({
  imports: [QueueModule, OutreachModule],
  controllers: [RadarController],
  providers: [RadarService],
  exports: [RadarService],
})
export class RadarModule {}
