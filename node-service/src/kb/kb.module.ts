import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { KbController } from './kb.controller.js';
import { KbService } from './kb.service.js';
import { RagService } from './rag.service.js';
import { RemoteParserClient } from './remote-parser.client.js';

export { registerKbJobs } from './kb.jobs.js';

@Module({
  imports: [QueueModule],
  controllers: [KbController],
  providers: [KbService, RemoteParserClient, RagService],
  exports: [KbService, RemoteParserClient, RagService],
})
export class KbModule {}
