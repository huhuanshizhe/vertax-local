/** 帖子会话：主体上下文 / 回填协议（vertax-json 围栏） */

export type ContentContextPayload = {
  type: 'content_context';
  title?: string;
  textContent?: string;
  imagePath?: string;
  videoPath?: string;
  /** 视频帖成片秒数；图文帖不传 */
  durationSec?: number;
};

export type ContentPatchPayload = {
  type: 'content_patch';
  title?: string;
  textContent?: string;
  imageUrl?: string;
  videoUrl?: string;
  imagePath?: string;
  videoPath?: string;
};

export type ContentSubjectSnapshot = {
  title: string;
  textContent: string;
  imagePath: string;
  videoPath: string;
  /** 视频帖秒数；非视频为 null */
  durationSec: number | null;
};

export type ContentSubjectKey = keyof ContentSubjectSnapshot;

export const ASSISTANT_MESSAGE_KIND = {
  CHAT: 'chat',
  CONTEXT: 'context',
  CONTENT_PATCH: 'content_patch',
} as const;

export type AssistantMessageKind =
  | typeof ASSISTANT_MESSAGE_KIND.CHAT
  | typeof ASSISTANT_MESSAGE_KIND.CONTEXT
  | typeof ASSISTANT_MESSAGE_KIND.CONTENT_PATCH
  | null
  | undefined;

const VERTAX_JSON_FENCE_RE = /```vertax-json\s*([\s\S]*?)```/gi;

export function serializeVertaxJson(payload: ContentContextPayload | ContentPatchPayload): string {
  return `\`\`\`vertax-json\n${JSON.stringify(payload, null, 2)}\n\`\`\``;
}

export function parseVertaxJsonBlocks(text: string): Array<ContentContextPayload | ContentPatchPayload> {
  const results: Array<ContentContextPayload | ContentPatchPayload> = [];
  if (!text) return results;
  const re = new RegExp(VERTAX_JSON_FENCE_RE.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const raw = (match[1] || '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { type?: string };
      if (parsed?.type === 'content_context' || parsed?.type === 'content_patch') {
        results.push(parsed as ContentContextPayload | ContentPatchPayload);
      }
    } catch {
      // ignore malformed blocks
    }
  }
  return results;
}

export function extractContentPatch(text: string): ContentPatchPayload | null {
  const blocks = parseVertaxJsonBlocks(text);
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i];
    if (block.type === 'content_patch') return block;
  }
  return null;
}

export function emptySubjectSnapshot(): ContentSubjectSnapshot {
  return { title: '', textContent: '', imagePath: '', videoPath: '', durationSec: null };
}

/** 首次（previous=null）：带上所有非空已保存主体；之后仅带相对 previous 有变化的字段；全无变化返回 null */
export function diffContentContext(
  current: ContentSubjectSnapshot,
  previous: ContentSubjectSnapshot | null,
): ContentContextPayload | null {
  const payload: ContentContextPayload = { type: 'content_context' };
  let changed = false;

  if (previous == null) {
    if (current.title) {
      payload.title = current.title;
      changed = true;
    }
    if (current.textContent) {
      payload.textContent = current.textContent;
      changed = true;
    }
    if (current.imagePath) {
      payload.imagePath = current.imagePath;
      changed = true;
    }
    if (current.videoPath) {
      payload.videoPath = current.videoPath;
      changed = true;
    }
    if (current.durationSec != null && current.durationSec > 0) {
      payload.durationSec = current.durationSec;
      changed = true;
    }
    return changed ? payload : null;
  }

  if (current.title !== previous.title) {
    payload.title = current.title;
    changed = true;
  }
  if (current.textContent !== previous.textContent) {
    payload.textContent = current.textContent;
    changed = true;
  }
  if (current.imagePath !== previous.imagePath) {
    payload.imagePath = current.imagePath;
    changed = true;
  }
  if (current.videoPath !== previous.videoPath) {
    payload.videoPath = current.videoPath;
    changed = true;
  }
  if (current.durationSec !== previous.durationSec) {
    if (current.durationSec != null && current.durationSec > 0) {
      payload.durationSec = current.durationSec;
    }
    changed = true;
  }
  return changed ? payload : null;
}

export function mergeSubjectSnapshot(
  base: ContentSubjectSnapshot,
  delta: Partial<ContentSubjectSnapshot>,
): ContentSubjectSnapshot {
  return {
    title: delta.title !== undefined ? delta.title : base.title,
    textContent: delta.textContent !== undefined ? delta.textContent : base.textContent,
    imagePath: delta.imagePath !== undefined ? delta.imagePath : base.imagePath,
    videoPath: delta.videoPath !== undefined ? delta.videoPath : base.videoPath,
    durationSec: delta.durationSec !== undefined ? delta.durationSec : base.durationSec,
  };
}

export function patchChangedFields(patch: ContentPatchPayload): Array<'title' | 'textContent' | 'image' | 'video'> {
  const fields: Array<'title' | 'textContent' | 'image' | 'video'> = [];
  if (patch.title !== undefined) fields.push('title');
  if (patch.textContent !== undefined) fields.push('textContent');
  if (patch.imageUrl !== undefined || patch.imagePath !== undefined) fields.push('image');
  if (patch.videoUrl !== undefined || patch.videoPath !== undefined) fields.push('video');
  return fields;
}

const ASSET_URL_RE = /\/api\/social\/assets\/([^/]+)\/[^/]+\/?$/;

export function extractAssetIdFromMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const path = decodeURIComponent(new URL(url, 'http://127.0.0.1').pathname);
    const match = path.match(ASSET_URL_RE);
    return match?.[1]?.trim() || null;
  } catch {
    const match = url.match(ASSET_URL_RE);
    return match?.[1] ? decodeURIComponent(match[1]).trim() : null;
  }
}

export function isContextMessageKind(kind: AssistantMessageKind): boolean {
  return kind === ASSISTANT_MESSAGE_KIND.CONTEXT;
}

export function isContentPatchMessageKind(kind: AssistantMessageKind): boolean {
  return kind === ASSISTANT_MESSAGE_KIND.CONTENT_PATCH;
}
