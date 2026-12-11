import { Body, Controller, Get, Inject, Logger, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AgentService, type AgentChatMessage } from './agent.service.js';

/**
 * OpenAI-compatible surface for Nest deepagentsjs.
 * Frontend: POST /api/chat/openai/v1/chat/completions
 */
@Controller('/api/chat/openai')
export class AgentController {
  private readonly logger = new Logger(AgentController.name);

  constructor(@Inject(AgentService) private readonly agent: AgentService) {}

  @Get('/v1/models')
  models() {
    const model = (process.env.OPENAI_MODEL || 'vertax-agent').trim();
    return {
      object: 'list',
      data: [
        {
          id: model,
          object: 'model',
          owned_by: 'vertax',
          capabilities: { vision: true, reasoning: true, tools: true },
        },
      ],
    };
  }

  @Post('/v1/chat/completions')
  async chat(@Body() body: Record<string, unknown>, @Res() res: Response) {
    const stream = Boolean(body?.stream);
    const model =
      typeof body?.model === 'string' && body.model.trim()
        ? body.model.trim()
        : (process.env.OPENAI_MODEL || 'vertax-agent').trim();

    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const messages: AgentChatMessage[] = rawMessages
      .map((item) => {
        const row = item as { role?: unknown; content?: unknown };
        return {
          role: typeof row.role === 'string' ? row.role : 'user',
          content: typeof row.content === 'string' ? row.content : '',
        };
      })
      .filter((m) => m.content.trim());

    if (!stream) {
      try {
        const reply = await this.agent.chat(messages);
        res.json({
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: reply },
              finish_reason: 'stop',
            },
          ],
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`deepagents chat failed: ${message}`);
        res.status(500).json({
          error: {
            message: `Agent 调用失败：${message}`,
            type: 'vertax_agent_error',
          },
        });
      }
      return;
    }

    const id = `chatcmpl-${Date.now()}`;
    const created = Math.floor(Date.now() / 1000);
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const writeChunk = (delta: Record<string, unknown>, finishReason: string | null = null) => {
      res.write(
        `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          created,
          model,
          choices: [{ index: 0, delta, finish_reason: finishReason }],
        })}\n\n`,
      );
    };

    try {
      writeChunk({ role: 'assistant', content: '' });
      for await (const delta of this.agent.streamChat(messages)) {
        const payload: Record<string, unknown> = {};
        if (delta.content) payload.content = delta.content;
        if (delta.reasoning) payload.reasoning = delta.reasoning;
        if (delta.tool_calls?.length) payload.tool_calls = delta.tool_calls;
        if (!Object.keys(payload).length) continue;
        writeChunk(payload);
      }
      writeChunk({}, 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`deepagents stream failed: ${message}`);
      res.write(
        `data: ${JSON.stringify({
          error: { message: `Agent 调用失败：${message}`, type: 'vertax_agent_error' },
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
}
