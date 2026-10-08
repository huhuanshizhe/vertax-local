import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDataDir } from '../common/paths.js';
import { parseJson } from '../common/json.js';

/** 单平台最近一次发布审计日志；关联键 = 帖子 id + 平台 key。 */
export type PlatformPublishLogRecord = {
  contentId: string;
  platform: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  lines: string[];
  error?: string | null;
  url?: string | null;
  postId?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  updatedAt: string;
};

function safeSegment(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 120) || 'unknown';
}

function logsRootDir(): string {
  const dir = join(getDataDir(), 'social-publish-logs');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

/** 文件名：{contentId}__{platform}.json */
export function publishLogFilePath(contentId: string, platform: string): string {
  return join(logsRootDir(), `${safeSegment(contentId)}__${safeSegment(platform)}.json`);
}

export function savePlatformPublishLog(record: PlatformPublishLogRecord): void {
  const contentId = String(record.contentId || '').trim();
  const platform = String(record.platform || '').trim();
  if (!contentId || !platform) return;
  const path = publishLogFilePath(contentId, platform);
  writeFileSync(path, JSON.stringify(record, null, 2), 'utf8');
}

/** 某平台重新发布前清空落盘日志，避免新旧日志顺延拼接。 */
export function clearPlatformPublishLog(contentId: string, platform: string): void {
  const path = publishLogFilePath(contentId, platform);
  if (!existsSync(path)) return;
  try {
    unlinkSync(path);
  } catch {
    /* 删除失败不阻断发布 */
  }
}

export function loadPlatformPublishLog(
  contentId: string,
  platform: string,
): PlatformPublishLogRecord | null {
  const path = publishLogFilePath(contentId, platform);
  if (!existsSync(path)) return null;
  try {
    const raw = readFileSync(path, 'utf8');
    const parsed = parseJson<PlatformPublishLogRecord | null>(raw, null);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      contentId: String(parsed.contentId || contentId),
      platform: String(parsed.platform || platform),
      status: (['pending', 'running', 'success', 'failed', 'skipped'].includes(String(parsed.status))
        ? parsed.status
        : 'pending') as PlatformPublishLogRecord['status'],
      lines: Array.isArray(parsed.lines) ? parsed.lines.map((l) => String(l ?? '')) : [],
      error: parsed.error != null ? String(parsed.error) : null,
      url: parsed.url != null ? String(parsed.url) : null,
      postId: parsed.postId != null ? String(parsed.postId) : null,
      startedAt: parsed.startedAt != null ? String(parsed.startedAt) : null,
      finishedAt: parsed.finishedAt != null ? String(parsed.finishedAt) : null,
      updatedAt: String(parsed.updatedAt || ''),
    };
  } catch {
    return null;
  }
}
