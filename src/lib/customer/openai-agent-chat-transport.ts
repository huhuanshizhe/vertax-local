import type { ChatRequestOptions, ChatTransport, UIMessage, UIMessageChunk } from 'ai';

import {
  getDecisionCenterAssistantModel,
  getOpenAIAgentChatUrl,
} from '@/lib/customer/python-client';

type OpenAIAgentChatTransportOptions = {
  chatUrl?: string;
  model?: string;
  fetch?: typeof fetch;
};

type OpenAIChatMessage = {
  role: string;
  content: string;
};

function getMessageText(message: UIMessage) {
  return (message.parts ?? [])
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim();
}

function buildOpenAICompatibleMessages(messages: UIMessage[]): OpenAIChatMessage[] {
  return messages
    .map((message) => ({
      role: message.role,
      content: getMessageText(message),
    }))
    .filter((message) => message.content);
}

export function formatDecisionCenterChatError(error: unknown) {
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : error == null
          ? ''
          : JSON.stringify(error);

  const normalized = raw.trim();

  if (!normalized) {
    return '对话暂时失败，请稍后重试。';
  }

  try {
    const parsed = JSON.parse(normalized) as {
      error?: { message?: string };
      message?: string;
      detail?: string;
    };
    const nested = parsed.error?.message || parsed.message || parsed.detail;
    if (nested) {
      return nested;
    }
  } catch {
    // ignore JSON parse failures
  }

  if (/timeout|timed out|aborted/i.test(normalized)) {
    return '请求超时，请缩短问题后重试。';
  }

  if (/ECONNRESET|fetch failed|socket hang up|ENOTFOUND|network|ECONNREFUSED/i.test(normalized)) {
    return '连接本地 Agent 服务失败，请检查 Nest 后端是否已启动。';
  }

  return normalized;
}

function createOpenAIToUIMessageChunkStream(
  body: ReadableStream<Uint8Array>,
): ReadableStream<UIMessageChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let textStarted = false;
  let reasoningStarted = false;
  const textPartId = 'text-0';
  const reasoningPartId = 'reasoning-0';

  const flushEvent = (
    rawEvent: string,
    enqueue: (chunk: UIMessageChunk) => void,
  ) => {
    const dataLines = rawEvent
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());

    if (dataLines.length === 0) {
      return false;
    }

    const data = dataLines.join('\n');

    if (!data || data === '[DONE]') {
      return data === '[DONE]';
    }

    let parsed: {
      choices?: Array<{
        delta?: {
          content?: string;
          reasoning?: string;
        };
      }>;
    };

    try {
      parsed = JSON.parse(data);
    } catch {
      return false;
    }

    const delta = parsed.choices?.[0]?.delta;
    if (!delta) {
      return false;
    }

    if (typeof delta.reasoning === 'string' && delta.reasoning) {
      if (!reasoningStarted) {
        enqueue({ type: 'reasoning-start', id: reasoningPartId });
        reasoningStarted = true;
      }
      enqueue({
        type: 'reasoning-delta',
        id: reasoningPartId,
        delta: delta.reasoning,
      });
    }

    if (typeof delta.content === 'string' && delta.content) {
      if (!textStarted) {
        enqueue({ type: 'text-start', id: textPartId });
        textStarted = true;
      }
      enqueue({
        type: 'text-delta',
        id: textPartId,
        delta: delta.content,
      });
    }

    return false;
  };

  return new ReadableStream<UIMessageChunk>({
    async start(controller) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });

          let separatorIndex = buffer.indexOf('\n\n');
          while (separatorIndex !== -1) {
            const eventBlock = buffer.slice(0, separatorIndex);
            buffer = buffer.slice(separatorIndex + 2);

            const isDone = flushEvent(eventBlock, (chunk) => controller.enqueue(chunk));
            if (isDone) {
              break;
            }

            separatorIndex = buffer.indexOf('\n\n');
          }
        }

        if (buffer.trim()) {
          flushEvent(buffer, (chunk) => controller.enqueue(chunk));
        }

        if (reasoningStarted) {
          controller.enqueue({ type: 'reasoning-end', id: reasoningPartId });
        }

        if (textStarted) {
          controller.enqueue({ type: 'text-end', id: textPartId });
        }

        controller.close();
      } catch (error) {
        controller.enqueue({
          type: 'error',
          errorText: formatDecisionCenterChatError(error),
        });
        controller.close();
      } finally {
        reader.releaseLock();
      }
    },
  });
}

export class OpenAIAgentChatTransport implements ChatTransport<UIMessage> {
  private readonly chatUrl: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAIAgentChatTransportOptions = {}) {
    this.chatUrl = options.chatUrl ?? getOpenAIAgentChatUrl();
    this.model = options.model ?? getDecisionCenterAssistantModel();
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
  }

  async sendMessages({
    messages,
    abortSignal,
  }: {
    trigger: 'submit-message' | 'regenerate-message';
    chatId: string;
    messageId: string | undefined;
    messages: UIMessage[];
    abortSignal: AbortSignal | undefined;
  } & ChatRequestOptions): Promise<ReadableStream<UIMessageChunk>> {
    const openaiMessages = buildOpenAICompatibleMessages(messages);
    if (openaiMessages.length === 0) {
      throw new Error('消息不能为空');
    }

    const response = await this.fetchImpl(this.chatUrl, {
      method: 'POST',
      signal: abortSignal,
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        messages: openaiMessages,
      }),
      cache: 'no-store',
    });

    if (!response.ok || !response.body) {
      const errorText = await response.text().catch(() => '');
      throw new Error(formatDecisionCenterChatError(errorText || `HTTP ${response.status}`));
    }

    return createOpenAIToUIMessageChunkStream(response.body);
  }

  async reconnectToStream(): Promise<ReadableStream<UIMessageChunk> | null> {
    return null;
  }
}
