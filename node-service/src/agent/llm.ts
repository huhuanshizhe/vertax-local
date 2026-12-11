import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';

export type LlmEnv = {
  apiKey: string;
  baseURL: string;
  model: string;
};

/** OpenAI/DashScope compatible response_format for structured JSON. */
export type LlmResponseFormat =
  | { type: 'json_object' }
  | {
      type: 'json_schema';
      json_schema: {
        name: string;
        description?: string;
        schema: Record<string, unknown>;
        strict?: boolean;
      };
    };

/** Spec passed to chatJsonSchema (root schema must be type: object). */
export type JsonSchemaSpec = {
  name: string;
  description?: string;
  schema: Record<string, unknown>;
  strict?: boolean;
};

export function readLlmEnv(): LlmEnv {
  const apiKey = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || '').trim();
  const baseURL = (
    process.env.OPENAI_BASE_URL ||
    process.env.LLM_BASE_URL ||
    'https://dashscope.aliyuncs.com/compatible-mode/v1'
  )
    .trim()
    .replace(/\/+$/, '');
  const model = (
    process.env.OPENAI_MODEL ||
    process.env.LLM_MODEL ||
    process.env.NEXT_PUBLIC_DECISION_CENTER_ASSISTANT_MODEL ||
    'qwen3.6-plus'
  ).trim();
  if (!apiKey) {
    throw new Error('未配置 OPENAI_API_KEY（请检查仓库根目录 .env.local，并重启 Nest）');
  }
  return { apiKey, baseURL, model };
}

function buildModelKwargs(opts?: {
  thinking?: boolean;
  responseFormat?: LlmResponseFormat;
}): Record<string, unknown> {
  const thinking = opts?.thinking ?? true;
  const kwargs: Record<string, unknown> = {
    enable_thinking: thinking,
  };
  if (!opts?.responseFormat) return kwargs;
  if (opts.responseFormat.type === 'json_object') {
    kwargs.response_format = { type: 'json_object' };
    return kwargs;
  }
  const spec = opts.responseFormat.json_schema;
  kwargs.response_format = {
    type: 'json_schema',
    json_schema: {
      name: spec.name,
      ...(spec.description ? { description: spec.description } : {}),
      strict: spec.strict ?? true,
      schema: spec.schema,
    },
  };
  return kwargs;
}

export function messageContentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) =>
        typeof p === 'string'
          ? p
          : p && typeof p === 'object' && 'text' in p
            ? String((p as { text?: unknown }).text ?? '')
            : '',
      )
      .join('');
  }
  return content == null ? '' : String(content);
}

// ── 全局 LLM 末端请求真跑 / mock 开关 ──────────────────────────────────────
// 测试可全局决定：真发消耗 token，或仅把最末端 HTTP 请求替换成最小 mock，
// 上层 DB 读取、prompt 组装、解析、落库逻辑照常执行。
let llmMockEnabled = false;

/** 运行时切换 LLM mock：true=短路不发请求，false=真发。优先级低于 env 自动判定。 */
export function setLlmMockMode(enabled: boolean): void {
  llmMockEnabled = enabled;
}

/** 是否处于 LLM mock 模式：运行时开关 或 env LLM_MOCK=1/true。 */
export function isLlmMockMode(): boolean {
  return (
    llmMockEnabled ||
    process.env.LLM_MOCK === '1' ||
    process.env.LLM_MOCK === 'true'
  );
}

function mockValueFromSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return {};
  const s = schema as Record<string, unknown>;
  switch (s.type) {
    case 'string':
      return '';
    case 'number':
    case 'integer':
      return 0;
    case 'boolean':
      return false;
    case 'array':
      return [];
    case 'object': {
      const props = (s.properties || {}) as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(props)) {
        out[k] = mockValueFromSchema(v);
      }
      return out;
    }
    default:
      return {};
  }
}

/** 按 json_schema 生成最小合法占位对象（空串/0/false/[]），仅让流程走通。 */
function buildMockJson(spec: JsonSchemaSpec): Record<string, unknown> {
  return (mockValueFromSchema(spec.schema) as Record<string, unknown>) || {};
}

export function createChatModel(opts?: {
  thinking?: boolean;
  temperature?: number;
  timeout?: number;
  maxTokens?: number;
  model?: string;
  responseFormat?: LlmResponseFormat;
}): ChatOpenAI {
  const env = readLlmEnv();
  return new ChatOpenAI({
    apiKey: env.apiKey,
    model: opts?.model || env.model,
    temperature: opts?.temperature ?? 0.1,
    timeout: opts?.timeout ?? 30_000,
    maxTokens: opts?.maxTokens ?? 4096,
    maxRetries: 1,
    configuration: { baseURL: env.baseURL },
    modelKwargs: buildModelKwargs({
      thinking: opts?.thinking,
      responseFormat: opts?.responseFormat,
    }),
  });
}

/** Plain chat (no response_format). Thinking off. */
export async function chatText(opts: {
  system?: string;
  user: string;
  temperature?: number;
  timeout?: number;
  maxTokens?: number;
  model?: string;
}): Promise<string> {
  if (isLlmMockMode()) return `[MOCK_LLM] ${(opts.user || '').slice(0, 60)}`.trim();
  const model = createChatModel({
    thinking: false,
    temperature: opts.temperature ?? 0.3,
    timeout: opts.timeout ?? 120_000,
    maxTokens: opts.maxTokens ?? 4096,
    model: opts.model,
  });
  const messages = [];
  if (opts.system?.trim()) messages.push(new SystemMessage(opts.system));
  messages.push(new HumanMessage(opts.user));
  const res = await model.invoke(messages);
  return messageContentToText(res.content).trim();
}

/**
 * Call chat with DashScope/OpenAI response_format=json_schema (strict).
 * Root schema must be an object. Thinking is forced off.
 */
export async function chatJsonSchema<T = Record<string, unknown>>(opts: {
  system?: string;
  user: string;
  schema: JsonSchemaSpec;
  temperature?: number;
  timeout?: number;
  maxTokens?: number;
  model?: string;
}): Promise<T> {
  if (isLlmMockMode()) return buildMockJson(opts.schema) as T;
  const model = createChatModel({
    thinking: false,
    temperature: opts.temperature ?? 0.1,
    timeout: opts.timeout ?? 60_000,
    maxTokens: opts.maxTokens ?? 4096,
    model: opts.model,
    responseFormat: {
      type: 'json_schema',
      json_schema: {
        name: opts.schema.name,
        description: opts.schema.description,
        schema: opts.schema.schema,
        strict: opts.schema.strict ?? true,
      },
    },
  });

  const messages = [];
  if (opts.system?.trim()) messages.push(new SystemMessage(opts.system));
  messages.push(new HumanMessage(opts.user));

  const res = await model.invoke(messages);
  const text = messageContentToText(res.content).trim();
  if (!text) throw new Error('LLM json_schema 返回空内容');
  try {
    return JSON.parse(text) as T;
  } catch (exc) {
    throw new Error(
      `Failed to parse json_schema result: ${exc instanceof Error ? exc.message : String(exc)}; raw=${text.slice(0, 300)}`,
    );
  }
}

function mimeForPath(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  return 'image/jpeg';
}

/** Vision call for read_image / read_video (thinking off). */
export async function chatWithVision(opts: {
  question: string;
  imagePaths: string[];
}): Promise<string> {
  if (isLlmMockMode()) return '[MOCK_VISION]';
  const env = readLlmEnv();
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: opts.question }];
  for (const p of opts.imagePaths) {
    const b64 = readFileSync(p).toString('base64');
    content.push({
      type: 'image_url',
      image_url: { url: `data:${mimeForPath(p)};base64,${b64}` },
    });
  }

  const url = env.baseURL.endsWith('/chat/completions')
    ? env.baseURL
    : `${env.baseURL}/chat/completions`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.apiKey}`,
    },
    body: JSON.stringify({
      model: env.model,
      temperature: 0.2,
      max_tokens: 2048,
      enable_thinking: false,
      messages: [{ role: 'user', content }],
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`视觉模型调用失败 HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const raw = json.choices?.[0]?.message?.content;
  const text =
    typeof raw === 'string'
      ? raw
      : Array.isArray(raw)
        ? raw
            .map((p) =>
              typeof p === 'string'
                ? p
                : p && typeof p === 'object' && 'text' in p
                  ? String((p as { text?: unknown }).text ?? '')
                  : '',
            )
            .join('')
        : '';
  const trimmed = text.trim();
  if (!trimmed) throw new Error('视觉模型返回空内容');
  return trimmed;
}

/** DashScope-compatible embeddings (kb + agent RAG). */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (isLlmMockMode()) return texts.map(() => new Array(8).fill(0));
  if (!texts.length) return [];
  const env = readLlmEnv();
  const model = (process.env.EMBEDDING_MODEL || 'qwen3.7-text-embedding-flash').trim();
  const url = env.baseURL.endsWith('/embeddings')
    ? env.baseURL
    : `${env.baseURL}/embeddings`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.apiKey}`,
    },
    body: JSON.stringify({ model, input: texts }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Embedding 失败 HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    data?: Array<{ embedding?: number[]; index?: number }>;
  };
  const rows = [...(json.data || [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return rows.map((r) => r.embedding || []);
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vec] = await embedTexts([text]);
  return vec || [];
}
