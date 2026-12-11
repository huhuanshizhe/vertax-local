import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { AssistantService } from './assistant.service.js';

@Controller('/api/assistant')
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly service: AssistantService) {}

  @Get('/sessions')
  list(@Query('relatedType') relatedType?: string, @Query('relatedId') relatedId?: string) {
    return this.service.listSessions(relatedType, relatedId);
  }

  @Post('/sessions')
  create(@Body() body: { userId?: string; relatedType?: string; relatedId?: string }) {
    return this.service.createSession(body || {});
  }

  @Get('/sessions/:id/messages')
  messages(@Param('id') id: string) {
    return this.service.getMessages(id);
  }

  @Post('/sessions/:id/messages')
  save(
    @Param('id') id: string,
    @Body() body: { id: string; role: string; content: string; reasoning?: string; kind?: string },
  ) {
    return this.service.saveMessage(id, body);
  }
}
