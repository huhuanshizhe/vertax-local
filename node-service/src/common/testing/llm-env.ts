import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 测试 env 守门工具。
 *
 * .env.local 现由 vitest 全局 setupFiles（src/common/testing/setup-env.ts）在
 * 所有 spec 加载前基于 __dirname 固定定位仓库根并填充 process.env，spec 无需
 * 再自行调用 loadEnvLocal()。本文件的 loadEnvLocal 仅作向后兼容保留。
 * hasLlmKey() 只做纯判断，供 it.skipIf 守门。
 */
export function loadEnvLocal(): void {
  const candidates = [
    resolve(process.cwd(), '.env.local'),
    resolve(process.cwd(), '../.env.local'),
    resolve(process.cwd(), '../../.env.local'),
    resolve(process.cwd(), '../../../.env.local'),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const [, key, raw] = m;
      if (!process.env[key]) process.env[key] = raw.replace(/^["']|["']$/g, '');
    }
  }
}

export function hasLlmKey(): boolean {
  return Boolean(process.env.OPENAI_API_KEY || process.env.LLM_API_KEY);
}
