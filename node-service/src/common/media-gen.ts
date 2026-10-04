/**
 * DashScope 文生图 / 文生视频（对齐 Python `utils.generate_image` / `generate_video`）。
 * 使用 HTTP API，不依赖 dashscope Python SDK。
 */

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function imageCfg(): { apiKey: string; model: string; size: string; baseUrl: string } {
  const apiKey = (process.env.IMAGE_API_KEY || '').trim();
  if (!apiKey) throw new Error('IMAGE_API_KEY is not configured');
  return {
    apiKey,
    model: (process.env.IMAGE_MODEL || '').trim() || 'z-image-turbo',
    size: (process.env.IMAGE_SIZE || '').trim() || '1120*1440',
    baseUrl: trimSlash(
      (process.env.IMAGE_API_BASE_URL || '').trim() || 'https://dashscope.aliyuncs.com/api/v1',
    ),
  };
}

function videoCfg(duration?: number): {
  apiKey: string;
  model: string;
  resolution: string;
  ratio: string;
  duration: number;
  baseUrl: string;
} {
  const apiKey = (process.env.VIDEO_API_KEY || '').trim();
  if (!apiKey) throw new Error('VIDEO_API_KEY is not configured');
  const defaultDur = Number.parseInt((process.env.VIDEO_DURATION || '').trim() || '5', 10);
  const dur = duration != null ? duration : (Number.isFinite(defaultDur) ? defaultDur : 5);
  return {
    apiKey,
    model: (process.env.VIDEO_MODEL || '').trim() || 'wan2.7-t2v-2026-04-25',
    resolution: (process.env.VIDEO_RESOLUTION || '').trim() || '720P',
    ratio: (process.env.VIDEO_RATIO || '').trim() || '16:9',
    duration: Math.max(1, Math.min(Math.trunc(dur), 15)),
    baseUrl: trimSlash(
      (process.env.VIDEO_API_BASE_URL || '').trim() || 'https://dashscope.aliyuncs.com/api/v1',
    ),
  };
}

export function videoPromptDurationSec(): number {
  return videoCfg().duration;
}

function extractMmImageUrl(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const output = (payload as { output?: unknown }).output;
  if (!output || typeof output !== 'object') return null;
  const choices = (output as { choices?: unknown[] }).choices;
  if (!Array.isArray(choices)) return null;
  for (const item of choices.slice(0, 1)) {
    if (!item || typeof item !== 'object') continue;
    const content = (item as { message?: { content?: unknown } }).message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c && typeof c === 'object' && typeof (c as { image?: unknown }).image === 'string') {
        const url = String((c as { image: string }).image).trim();
        if (url) return url;
      }
    }
  }
  return null;
}

/** 文生图，返回远程临时 URL。 */
export async function generateImage(prompt: string): Promise<string> {
  const { apiKey, model, size, baseUrl } = imageCfg();
  const promptText =
    `${prompt.trim()}\n\n` +
    'Hard constraints: all on-image text in English only; ' +
    'no Chinese characters; no QR codes or barcodes; ' +
    "no watermarks; no 'AI generated' / 'AI 生成' labels; " +
    'no buttons, CTA bars, or call-to-action UI.';
  const negativePrompt =
    'Chinese text, Chinese characters, QR code, barcode, watermark, ' +
    'AI generated, AI 生成, logo watermark, stamp, caption overlay, ' +
    'button, CTA, call to action, explore solutions, learn more, download now';

  const url = `${baseUrl}/services/aigc/multimodal-generation/generation`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      input: {
        messages: [{ role: 'user', content: [{ text: promptText }] }],
      },
      parameters: {
        result_format: 'message',
        n: 1,
        watermark: false,
        negative_prompt: negativePrompt,
        prompt_extend: true,
        size,
      },
    }),
    signal: AbortSignal.timeout(300_000),
  });

  const rawText = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const msg = String(json.message || json.code || rawText).slice(0, 500);
    throw new Error(`image generation failed HTTP ${res.status}: ${msg}`);
  }
  if (json.output == null && (json.message || json.code)) {
    throw new Error(String(json.message || json.code).trim());
  }
  const imageUrl = extractMmImageUrl(json);
  if (!imageUrl) throw new Error('image generation returned no image');
  return imageUrl;
}

async function pollVideoTask(
  baseUrl: string,
  apiKey: string,
  taskId: string,
  timeoutMs = 600_000,
): Promise<string> {
  const started = Date.now();
  const taskUrl = `${baseUrl}/tasks/${encodeURIComponent(taskId)}`;
  while (Date.now() - started < timeoutMs) {
    const res = await fetch(taskUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(60_000),
    });
    const json = (await res.json()) as {
      output?: { task_status?: string; video_url?: string; message?: string; code?: string };
      message?: string;
      code?: string;
    };
    if (!res.ok) {
      throw new Error(
        `video task poll failed HTTP ${res.status}: ${String(json.message || json.code || '')}`,
      );
    }
    const status = String(json.output?.task_status || '').toUpperCase();
    if (status === 'SUCCEEDED') {
      const videoUrl = String(json.output?.video_url || '').trim();
      if (!videoUrl) throw new Error('video generation returned no video');
      return videoUrl;
    }
    if (status === 'FAILED' || status === 'CANCELED' || status === 'UNKNOWN') {
      throw new Error(
        String(json.output?.message || json.message || json.code || 'video generation failed').trim(),
      );
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('video generation timed out');
}

/** 文生视频，返回远程临时 URL。 */
export async function generateVideo(prompt: string, opts?: { duration?: number }): Promise<string> {
  const { apiKey, model, resolution, ratio, duration, baseUrl } = videoCfg(opts?.duration);
  const promptText =
    `${prompt.trim()}\n\n` +
    'Hard constraints: no guiding CTAs in captions, voiceover, or on-screen UI; ' +
    'no beckoning-to-camera or sign-holding call-to-action gestures; ' +
    'no QR codes or link teasers; ' +
    'all speech, voiceover, dialogue, and on-screen text/captions in English only; ' +
    'no Chinese characters; no Chinese narration or Chinese subtitles; ' +
    'no gibberish, illegible fake glyphs, or invented dashboard/UI readouts; ' +
    'stable camera only—gentle push/pan/track; ' +
    'no radical zoom blur, kaleidoscope, mirrored ghosting, or flipped duplicate frames; ' +
    'one coherent visual style and subject continuity across the whole clip; ' +
    'physically plausible hands, limbs, and props—no melted fingers, impossible mechanisms, or object morphing; ' +
    'Voice polish: natural human English speech only—no robotic, synthetic, or AI-sounding voice; ' +
    'clear single speaker, unhurried natural pace, clean close-mic tone; ' +
    'if off-screen voiceover, lips stay closed; no muddy/overlapping talk; ' +
    'ambient bed soft so speech stays intelligible; ' +
    "no watermarks; no 'AI generated' / 'AI 生成' labels; " +
    'no invented metrics, percentage HUDs, or compliance badges; ' +
    'no vertical split-screen seam / duplicate half-frame artifact; ' +
    'no cut-off or repeated on-screen text.';

  const url = `${baseUrl}/services/aigc/video-generation/video-synthesis`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify({
      model,
      input: { prompt: promptText },
      parameters: {
        resolution,
        ratio,
        duration,
        prompt_extend: true,
        watermark: false,
      },
    }),
    signal: AbortSignal.timeout(120_000),
  });

  const rawText = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    throw new Error(
      `video generation failed HTTP ${res.status}: ${String(json.message || json.code || rawText).slice(0, 500)}`,
    );
  }

  const output = (json.output || {}) as Record<string, unknown>;
  // 同步返回（少数模型）
  const syncUrl = String(output.video_url || '').trim();
  if (syncUrl) return syncUrl;

  const tid = String(output.task_id || '').trim();
  if (!tid) {
    throw new Error(String(json.message || json.code || 'video generation returned no task_id').trim());
  }
  return pollVideoTask(baseUrl, apiKey, tid);
}
