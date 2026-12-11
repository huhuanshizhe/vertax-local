import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { ChatOpenAI } from '@langchain/openai';

export type LlmEnv = {
  apiKey: string;
  baseURL: string;
  model: string;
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

export function createChatModel(opts?: {
  thinking?: boolean;
  temperature?: number;
  timeout?: number;
  maxTokens?: number;
  model?: string;
}): ChatOpenAI {
  const env = readLlmEnv();
  const thinking = opts?.thinking ?? true;
  return new ChatOpenAI({
    apiKey: env.apiKey,
    model: opts?.model || env.model,
    temperature: opts?.temperature ?? 0.1,
    timeout: opts?.timeout ?? 30_000,
    maxTokens: opts?.maxTokens ?? 4096,
    maxRetries: 1,
    configuration: { baseURL: env.baseURL },
    modelKwargs: thinking ? { enable_thinking: true } : { enable_thinking: false },
  });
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
