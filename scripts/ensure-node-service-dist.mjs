/**
 * Dev helper: rebuild node-service/dist when source is newer than compiled output.
 * Used by start-dev.bat (Tauri loads dist/main.js + dist/worker.js, not tsx watch).
 *
 * Env:
 *   FORCE_NODE_BUILD=1  always rebuild
 *   SKIP_NODE_BUILD=1   never rebuild (only check presence)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const serviceDir = join(root, 'node-service');
const distMain = join(serviceDir, 'dist', 'main.js');
const distWorker = join(serviceDir, 'dist', 'worker.js');

const force = ['1', 'true', 'yes'].includes(String(process.env.FORCE_NODE_BUILD || '').toLowerCase());
const skip = ['1', 'true', 'yes'].includes(String(process.env.SKIP_NODE_BUILD || '').toLowerCase());

function newestMtime(dir, pred) {
  let newest = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const p = join(cur, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.git') continue;
        stack.push(p);
        continue;
      }
      if (!pred(p, ent.name)) continue;
      try {
        const t = statSync(p).mtimeMs;
        if (t > newest) newest = t;
      } catch {
        /* ignore */
      }
    }
  }
  return newest;
}

function fileMtime(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

function needsBuild() {
  if (force) return { needed: true, reason: 'FORCE_NODE_BUILD=1' };
  if (!existsSync(distMain) || !existsSync(distWorker)) {
    return { needed: true, reason: 'dist/main.js 或 dist/worker.js 缺失' };
  }

  const distAge = Math.min(fileMtime(distMain), fileMtime(distWorker));
  const srcNewest = Math.max(
    newestMtime(join(serviceDir, 'src'), () => true),
    fileMtime(join(serviceDir, 'package.json')),
    fileMtime(join(serviceDir, 'tsconfig.json')),
    fileMtime(join(serviceDir, 'tsconfig.build.json')),
  );

  if (srcNewest > distAge + 500) {
    const lagSec = Math.round((srcNewest - distAge) / 1000);
    return {
      needed: true,
      reason: `源码比 dist 新约 ${lagSec}s（Tauri 开发跑的是 dist，需同步编译）`,
    };
  }
  return { needed: false, reason: 'dist 已是最新' };
}

const check = needsBuild();
if (skip) {
  if (!existsSync(distMain)) {
    console.error('[ensure-node-dist] SKIP_NODE_BUILD 已开但 dist/main.js 不存在');
    process.exit(1);
  }
  console.log(`[ensure-node-dist] skip (${check.reason})`);
  process.exit(0);
}

if (!check.needed) {
  console.log(`[ensure-node-dist] OK — ${check.reason}`);
  process.exit(0);
}

console.log(`[ensure-node-dist] build — ${check.reason}`);
const r = spawnSync('npm', ['--prefix', 'node-service', 'run', 'build'], {
  cwd: root,
  stdio: 'inherit',
  shell: true,
  env: process.env,
});
process.exit(r.status ?? 1);
