import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Nest mirrors of `python-service/src/common.py` path helpers.
 *
 * 统一约定：先定 APP_ROOT，再派生子目录（开发 / 生产相同规则）：
 * - VERTAX_APP_ROOT → 开发=仓库根；生产=`<exe>/resources`
 * - data  → `<app_root>/data`（vertax.db、upload/、kb-uploads/…）
 * - logs  → `<app_root>/logs`
 * - workspace → `<app_root>/workspace`
 *
 * 壳 / bat 注入的 VERTAX_* 应与上述一致；无注入时按 APP_ROOT 回退。
 */

function ensureDir(path: string): string {
  if (!existsSync(path)) mkdirSync(path, { recursive: true });
  return path;
}

/** Python `get_app_root()` — 路径树的根，其它目录都相对它。 */
export function getAppRoot(): string {
  const fromEnv = (process.env.VERTAX_APP_ROOT || '').trim();
  if (fromEnv) return resolve(fromEnv);
  // 开发：cwd 一般为 node-service → 上级即仓库根。
  // 生产务必由壳注入 VERTAX_APP_ROOT（`<exe>/resources`）。
  // esbuild 单文件入口在 dist/main.js 时，相对 import.meta.url 的深度会变，故优先 cwd。
  const fromCwd = resolve(process.cwd(), '..');
  if (isRepoRoot(fromCwd)) {
    return fromCwd;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [resolve(here, '../..'), resolve(here, '../../..'), fromCwd]) {
    if (isRepoRoot(candidate)) {
      return candidate;
    }
  }
  return fromCwd;
}

/** 仓库根标志：`portable/` 资源目录（根独有）或 npm 锁文件。 */
function isRepoRoot(dir: string): boolean {
  return existsSync(join(dir, 'portable')) || existsSync(join(dir, 'package-lock.json'));
}

/** Python `get_data_dir()` → `<app_root>/data` */
export function getDataDir(): string {
  const fromEnv = (process.env.VERTAX_DATA_DIR || '').trim();
  if (fromEnv) return ensureDir(resolve(fromEnv));
  return ensureDir(join(getAppRoot(), 'data'));
}

/**
 * 社媒素材根：`<data_dir>/upload`。
 * 旧 DB `storageKey` 可能带 `upload/` 前缀，解析时剥掉。
 */
export function getUploadRootDir(): string {
  return ensureDir(join(getDataDir(), 'upload'));
}

/** Python `get_log_dir()` → `<app_root>/logs` */
export function getLogDir(): string {
  const fromEnv = (process.env.VERTAX_LOG_DIR || '').trim();
  if (fromEnv) return ensureDir(resolve(fromEnv));
  return ensureDir(join(getAppRoot(), 'logs'));
}

/** Python `get_tmp_dir()` → `<data_dir>/tmp` */
export function getTmpDir(): string {
  return ensureDir(join(getDataDir(), 'tmp'));
}

/** Python `get_workspace_dir()` → `<app_root>/workspace` */
export function getWorkspaceDir(): string {
  return join(getAppRoot(), 'workspace');
}

/** Python `get_portable_root()` → `<app_root>/portable` */
export function getPortableDir(): string {
  return join(getAppRoot(), 'portable');
}

/** Portable Python dir (skills / shell PATH). */
export function getPortablePythonDir(): string {
  return join(getPortableDir(), 'python');
}

/** `portable/ffmpeg/bin` */
export function getFfmpegBinDir(): string {
  return join(getPortableDir(), 'ffmpeg', 'bin');
}

/** `portable/ffmpeg/bin/ffmpeg.exe` — missing → clear error for read_video. */
export function getFfmpegExe(): string {
  const exe = join(getFfmpegBinDir(), process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (!existsSync(exe)) {
    throw new Error(`未找到便携 ffmpeg: ${exe}`);
  }
  return exe;
}

/** `portable/lib/sqlite-vec/vec0.(dll|so)` —— sqlite-vec 可加载扩展（可选，缺失则 RAG 降级内存余弦）。 */
export function getSqliteVecExt(): string {
  const name = process.platform === 'win32' ? 'vec0.dll' : 'vec0.so';
  return join(getPortableDir(), 'lib', 'sqlite-vec', name);
}
