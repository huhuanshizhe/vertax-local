import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { createDeepAgent, LocalShellBackend } from 'deepagents';
import { getPortablePythonDir, getWorkspaceDir } from '../common/paths.js';
import { createChatModel } from './llm.js';
import { RagSubagentFactory } from './rag-subagent.js';
import { DECISION_AGENT_SYSTEM_PROMPT } from './system-prompt.js';
import { buildAgentTools } from './tools.js';

export type AgentChatMessage = {
  role: string;
  content: string;
};

export type AgentStreamDelta = {
  content?: string;
  reasoning?: string;
  tool_calls?: Array<{
    index: number;
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
};

function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  if (content == null) return '';
  return String(content);
}

function shellEnv(): Record<string, string> {
  const env: Record<string, string> = { ...process.env } as Record<string, string>;
  const pyDir = getPortablePythonDir();
  if (existsSync(pyDir)) {
    const sep = process.platform === 'win32' ? ';' : ':';
    const prev = env.PATH || env.Path || '';
    env.PATH = `${pyDir}${sep}${prev}`;
    env.Path = env.PATH;
  }
  env.PYTHONIOENCODING = 'utf-8';
  env.PYTHONUTF8 = '1';
  return env;
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(@Inject(RagSubagentFactory) private readonly ragSubagents: RagSubagentFactory) {}

  private createAgent() {
    const workspace = getWorkspaceDir();
    const skillsDir = join(workspace, 'skills');
    const backend = new LocalShellBackend({
      rootDir: workspace,
      virtualMode: true,
      inheritEnv: true,
      env: shellEnv(),
      timeout: 900,
    });

    return createDeepAgent({
      model: createChatModel({ thinking: true, timeout: 90_000, maxTokens: 4096 }),
      tools: buildAgentTools(),
      skills: existsSync(skillsDir) ? [skillsDir] : [],
      backend,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      subagents: [this.ragSubagents.createSpec() as any],
      systemPrompt: DECISION_AGENT_SYSTEM_PROMPT,
    });
  }

  private normalizeMessages(messages: AgentChatMessage[]) {
    const normalized = messages
      .map((m) => ({
        role: String(m.role || 'user'),
        content: String(m.content || '').trim(),
      }))
      .filter((m) => m.content);
    if (!normalized.length) throw new Error('消息为空');
    return normalized;
  }

  private deltaFromStreamItem(item: unknown): AgentStreamDelta | null {
    const msg = Array.isArray(item) ? item[0] : item;
    const meta = (Array.isArray(item) ? item[1] : {}) as { langgraph_node?: string };
    if (!msg || typeof msg !== 'object') return null;

    const node = meta?.langgraph_node;
    const out: AgentStreamDelta = {};

    // Tool call blocks (any node)
    const blocks = ((msg as { content_blocks?: Array<Record<string, unknown>> }).content_blocks ||
      []) as Array<Record<string, unknown>>;
    for (const block of blocks) {
      const btype = String(block.type || '');
      if (btype === 'tool_use' || btype === 'tool_call') {
        const name = String(block.name || '');
        const input = block.input ?? block.args ?? {};
        const id = String(block.id || block.tool_call_id || `call_${Date.now()}`);
        out.tool_calls = [
          ...(out.tool_calls || []),
          {
            index: 0,
            id,
            type: 'function',
            function: {
              name,
              arguments: typeof input === 'string' ? input : JSON.stringify(input ?? {}),
            },
          },
        ];
        this.logger.log(`[agent] tool_call node=${node} name=${name}`);
      }
      if ((btype === 'thinking' || btype === 'reasoning') && node === 'model_request') {
        const thinking = String(block.thinking || block.text || '');
        if (thinking) out.reasoning = (out.reasoning || '') + thinking;
      }
      if (btype === 'text' && node === 'model_request') {
        const text = String(block.text || '');
        if (text) out.content = (out.content || '') + text;
      }
    }

    // Token stream on model_request
    if (node === 'model_request' || !node) {
      const content = extractTextContent((msg as { content?: unknown }).content);
      if (content && !out.content) out.content = content;

      const extras = (msg as { additional_kwargs?: Record<string, unknown> }).additional_kwargs || {};
      const reasoningRaw =
        extras.reasoning_content ?? extras.reasoning ?? (msg as { reasoning?: unknown }).reasoning;
      if (typeof reasoningRaw === 'string' && reasoningRaw && !out.reasoning) {
        out.reasoning = reasoningRaw;
      }
    }

    if (!out.content && !out.reasoning && !out.tool_calls?.length) return null;
    return out;
  }

  async *streamChat(messages: AgentChatMessage[]): AsyncGenerator<AgentStreamDelta> {
    const invokeMessages = this.normalizeMessages(messages);
    const agent = this.createAgent();
    const stream = await agent.stream(
      { messages: invokeMessages },
      { streamMode: 'messages' },
    );

    let yielded = false;
    for await (const item of stream) {
      const delta = this.deltaFromStreamItem(item);
      if (!delta) continue;
      yielded = true;
      yield delta;
    }
    if (!yielded) throw new Error('Agent 未返回可流式内容');
  }

  async chat(messages: AgentChatMessage[]): Promise<string> {
    let text = '';
    for await (const delta of this.streamChat(messages)) {
      if (delta.content) text += delta.content;
    }
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Agent 返回空内容');
    return trimmed;
  }
}
