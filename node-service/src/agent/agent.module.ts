import { Module } from '@nestjs/common';
import { KbModule } from '../kb/kb.module.js';
import { AgentController } from './agent.controller.js';
import { AgentService } from './agent.service.js';
import { RagSubagentFactory } from './rag-subagent.js';

@Module({
  imports: [KbModule],
  controllers: [AgentController],
  providers: [AgentService, RagSubagentFactory],
  exports: [AgentService],
})
export class AgentModule {}
