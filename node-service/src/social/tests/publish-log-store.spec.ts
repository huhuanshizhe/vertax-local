import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearPlatformPublishLog,
  loadPlatformPublishLog,
  publishLogFilePath,
  savePlatformPublishLog,
  type PlatformPublishLogRecord,
} from '../publish-log-store.js';

/**
 * publish-log-store 纯文件 IO 单元测试：路径分段、落盘往返、归一、清空。
 * 用临时 VERTAX_DATA_DIR 隔离，不碰真实数据目录。
 */
describe('publish-log-store 审计日志落盘', () => {
  let dir: string;
  let savedEnv: string | undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vertax-publog-'));
    savedEnv = process.env.VERTAX_DATA_DIR;
    process.env.VERTAX_DATA_DIR = dir;
  });

  afterEach(() => {
    process.env.VERTAX_DATA_DIR = savedEnv;
    rmSync(dir, { recursive: true, force: true });
  });

  it('publishLogFilePath：非法字符替换为下划线，空段回退 unknown，双下划线拼接', () => {
    const p = publishLogFilePath('ac/bad id', 'Face!book');
    expect(p).toContain('ac_bad_id__Face_book.json');
    // 空 contentId / platform 回退 unknown
    expect(publishLogFilePath('', 'x')).toContain('unknown__x.json');
    expect(publishLogFilePath('x', '')).toContain('x__unknown.json');
  });

  it('savePlatformPublishLog：空 contentId 或 platform 短路，不写盘', () => {
    savePlatformPublishLog({ contentId: '', platform: 'LinkedIn', status: 'pending', lines: [], updatedAt: '' });
    savePlatformPublishLog({ contentId: 'c-1', platform: '', status: 'pending', lines: [], updatedAt: '' });
    expect(existsSync(publishLogFilePath('c-1', 'LinkedIn'))).toBe(false);
  });

  it('save → load 往返一致，字段完整保留', () => {
    const record: PlatformPublishLogRecord = {
      contentId: 'post-1',
      platform: 'LinkedIn',
      status: 'success',
      lines: ['line a', 'line b'],
      error: null,
      url: 'https://linkedin.com/posts/123',
      postId: 'pid-123',
      startedAt: '2026-01-01T00:00:00Z',
      finishedAt: '2026-01-01T00:01:00Z',
      updatedAt: '2026-01-01T00:01:00Z',
    };
    savePlatformPublishLog(record);

    const loaded = loadPlatformPublishLog('post-1', 'LinkedIn');
    expect(loaded).not.toBeNull();
    expect(loaded!.contentId).toBe('post-1');
    expect(loaded!.platform).toBe('LinkedIn');
    expect(loaded!.status).toBe('success');
    expect(loaded!.lines).toEqual(['line a', 'line b']);
    expect(loaded!.url).toBe('https://linkedin.com/posts/123');
    expect(loaded!.postId).toBe('pid-123');
    expect(loaded!.startedAt).toBe('2026-01-01T00:00:00Z');
    expect(loaded!.finishedAt).toBe('2026-01-01T00:01:00Z');
  });

  it('loadPlatformPublishLog：不存在返回 null；损坏 JSON 返回 null', () => {
    expect(loadPlatformPublishLog('missing', 'LinkedIn')).toBeNull();

    const path = publishLogFilePath('broken', 'LinkedIn');
    writeFileSync(path, '{not-json', 'utf8');
    expect(loadPlatformPublishLog('broken', 'LinkedIn')).toBeNull();
  });

  it('loadPlatformPublishLog：非法 status 归一为 pending，缺字段补默认', () => {
    const path = publishLogFilePath('odd', 'X');
    writeFileSync(
      path,
      JSON.stringify({ contentId: 'odd', platform: 'X', status: 'weird' }),
      'utf8',
    );
    const loaded = loadPlatformPublishLog('odd', 'X');
    expect(loaded!.status).toBe('pending');
    expect(loaded!.lines).toEqual([]);
    expect(loaded!.error).toBeNull();
    expect(loaded!.url).toBeNull();
    expect(loaded!.postId).toBeNull();
  });

  it('clearPlatformPublishLog：不存在不抛错；存在则删除后 load 返回 null', () => {
    expect(() => clearPlatformPublishLog('never', 'X')).not.toThrow();

    savePlatformPublishLog({
      contentId: 'to-clear',
      platform: 'X',
      status: 'running',
      lines: ['x'],
      updatedAt: '',
    });
    expect(existsSync(publishLogFilePath('to-clear', 'X'))).toBe(true);
    clearPlatformPublishLog('to-clear', 'X');
    expect(loadPlatformPublishLog('to-clear', 'X')).toBeNull();
  });
});
