/**
 * Vitest 全局 env 加载（setupFiles，先于所有 spec 执行）。
 *
 * 为什么不用 process.cwd()：测试可能从任意目录启动（IDE / CI / 上级目录），
 * cwd 相对定位会落空导致 key 为空、真跑用例被 skip。这里改用 __dirname
 * 逐级向上固定定位仓库根的 .env.local，与启动目录无关。
 *
 * 只填充 process.env 中尚未设置的键，不覆盖外壳/CI 已注入的非空值。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function repoRootCandidates(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  const out: string[] = [];
  let cur = here;
  // 逐级向上，每一层都作为候选（命中第一个含 .env.local 的目录即停）
  for (let i = 0; i < 8; i++) {
    out.push(cur);
    const parent = resolve(cur, '..');
    if (parent === cur) break;
    cur = parent;
  }
  return out;
}

function parseAndFill(envPath: string): void {
  let text: string;
  try {
    text = readFileSync(envPath, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, raw] = m;
    if (process.env[key] !== undefined && process.env[key] !== '') continue;
    process.env[key] = raw.replace(/^["']|["']$/g, '');
  }
}

export function loadRepoEnvFromDisk(): void {
  for (const dir of repoRootCandidates()) {
    const envPath = resolve(dir, '.env.local');
    if (existsSync(envPath)) {
      parseAndFill(envPath);
      return;
    }
  }
}

loadRepoEnvFromDisk();
