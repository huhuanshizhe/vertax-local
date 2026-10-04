import { isAbsolute, join, normalize, resolve } from 'node:path';
import { getAppRoot, getDataDir } from '../common/paths.js';

/**
 * Parse SQLAlchemy-style SQLite URLs into a filesystem path.
 * Supported:
 * - `sqlite:///data/vertax.db` / `sqlite:///./data/vertax.db`（相对 APP_ROOT）
 * - `sqlite+pysqlite:///…`（遗留方言，同等处理）
 * - `sqlite:////abs/path.db` / `sqlite:///C:/abs/path.db`（绝对路径）
 * - 无 scheme 的纯路径字符串
 */
export function parseSqliteDatabaseUrl(raw: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  const m = s.match(/^(?:sqlite(?:\+[a-z0-9_]+)?):\/\/\/(.+)$/i);
  const pathPart = m ? decodeURIComponent(m[1]) : s.includes('://') ? null : s;
  if (!pathPart) return null;

  const normalized = normalize(pathPart);
  if (isAbsolute(normalized)) return resolve(normalized);
  // Windows: URL 里偶发 `/C:/…`
  if (/^[\\/][A-Za-z]:[\\/]/.test(pathPart)) {
    return resolve(normalize(pathPart.slice(1)));
  }
  return resolve(getAppRoot(), normalized);
}

/** 文件系统路径 → `sqlite:///<abs>`（测试临时库 / 脚本也可复用）。 */
export function toSqliteDatabaseUrl(filePath: string): string {
  const abs = resolve(filePath).replace(/\\/g, '/');
  return `sqlite:///${abs}`;
}

/**
 * SQLite 文件路径解析顺序：
 * 1. `DATABASE_URL`（`sqlite:///…` / `sqlite+pysqlite:///…` / 纯路径）
 * 2. `<VERTAX_DATA_DIR|/app_root/data>/vertax.db`
 */
export function resolveSqlitePath(): string {
  const fromUrl = parseSqliteDatabaseUrl(process.env.DATABASE_URL || '');
  if (fromUrl) return fromUrl;
  return join(getDataDir(), 'vertax.db');
}
