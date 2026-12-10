/**
 * One-shot stack: temp SQLite → unit → Nest+worker+Vite → pipeline API e2e → Playwright fullstack.
 * Does not touch the developer's data/vertax.db.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const NODE_SERVICE = join(REPO_ROOT, 'node-service');
const requireFromNodeService = createRequire(join(NODE_SERVICE, 'package.json'));
const Redis = requireFromNodeService('ioredis');
const KEEP_ON_FAIL = (process.env.VERTAX_STACK_KEEP || '').trim() === '1';

const children = [];
let stackDir = null;
let exitCode = 1;

function log(msg) {
  console.log(`[test:stack] ${msg}`);
}

function loadEnvLocal() {
  const envPath = join(REPO_ROOT, '.env.local');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function toSqliteDatabaseUrl(filePath) {
  const abs = resolve(filePath).replace(/\\/g, '/');
  return `sqlite:///${abs}`;
}

function run(cmd, args, env, opts = {}) {
  log(`$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) {
    throw new Error(`command failed (${r.status}): ${cmd} ${args.join(' ')}`);
  }
}

function spawnBg(cmd, args, env, name) {
  log(`start ${name}: ${cmd} ${args.join(' ')}`);
  const child = spawn(cmd, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    windowsHide: true,
  });
  child.stdout?.on('data', (b) => {
    const t = b.toString('utf8').trim();
    if (t) console.log(`[${name}] ${t}`);
  });
  child.stderr?.on('data', (b) => {
    const t = b.toString('utf8').trim();
    if (t) console.error(`[${name}:err] ${t}`);
  });
  children.push({ name, child });
  return child;
}

async function waitHttp(url, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${url}`);
}

async function pingAndFlushRedis(redisUrl) {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 2_000,
  });
  try {
    await client.connect();
    await client.ping();
    await client.flushdb();
    log(`redis ok + FLUSHDB ${redisUrl}`);
  } finally {
    try {
      client.disconnect();
    } catch {
      /* ignore */
    }
  }
}

async function ensureRedis(redisUrl) {
  try {
    await pingAndFlushRedis(redisUrl);
    return;
  } catch (err) {
    const redisExe = join(REPO_ROOT, 'portable', 'redis', 'redis-server.exe');
    const redisConf = join(REPO_ROOT, 'portable', 'redis', 'redis.conf');
    if (!existsSync(redisExe)) throw err;
    log('starting portable redis…');
    spawnBg(redisExe, [redisConf], {}, 'redis');
    const started = Date.now();
    while (Date.now() - started < 30_000) {
      try {
        await pingAndFlushRedis(redisUrl);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    throw new Error(`Redis unavailable: ${redisUrl}`);
  }
}

function killAll() {
  for (const { name, child } of children.reverse()) {
    if (child.exitCode != null) continue;
    log(`stop ${name} pid=${child.pid}`);
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
  // Windows: ensure node children die
  setTimeout(() => {
    for (const { child } of children) {
      if (child.exitCode == null) {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    }
  }, 800);
}

function freePort(port) {
  try {
    const r = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    void r;
  } catch {
    /* ignore */
  }
}

async function main() {
  loadEnvLocal();

  stackDir = mkdtempSync(join(tmpdir(), 'vertax-stack-'));
  const dbPath = join(stackDir, 'vertax.db');
  const databaseUrl = toSqliteDatabaseUrl(dbPath);
  const redisUrl = process.env.VERTAX_STACK_REDIS_URL || 'redis://127.0.0.1:6380/15';
  const nestPort = process.env.VERTAX_STACK_PORT || '18900';
  const uiPort = process.env.VERTAX_STACK_UI_PORT || '3375';
  const backendUrl = `http://127.0.0.1:${nestPort}`;
  const baseUrl = `http://127.0.0.1:${uiPort}`;

  mkdirSync(join(REPO_ROOT, 'test-results'), { recursive: true });
  writeFileSync(
    join(REPO_ROOT, 'test-results', 'stack-run.env'),
    [
      `VERTAX_DATA_DIR=${stackDir}`,
      `DATABASE_URL=${databaseUrl}`,
      `REDIS_URL=${redisUrl}`,
      `BACKEND_URL=${backendUrl}`,
      `BASE_URL=${baseUrl}`,
    ].join('\n'),
    'utf8',
  );

  const stackEnv = {
    VERTAX_STACK_DB: '1',
    VERTAX_STACK_DATABASE_URL: databaseUrl,
    DATABASE_URL: databaseUrl,
    VERTAX_DATA_DIR: stackDir,
    VERTAX_APP_ROOT: REPO_ROOT,
    VERTAX_LOG_DIR: join(stackDir, 'logs'),
    REDIS_URL: redisUrl,
    VERTAX_ENFORCE_AUTH_LICENSE: 'false',
    VERTAX_DISABLE_QUEUE: '1',
    TASK_SETTINGS_ACCESS_CODE: process.env.TASK_SETTINGS_ACCESS_CODE || 'e2e-unlock',
    PORT: nestPort,
    BACKEND_URL: backendUrl,
    BASE_URL: baseUrl,
    NEXT_PUBLIC_BACKEND_URL: backendUrl,
  };

  log(`temp dir ${stackDir}`);
  log(`sqlite ${dbPath}`);

  // Migrate via node-service helper (uses DATABASE_URL)
  run('npm', ['--prefix', 'node-service', 'exec', 'tsx', 'scripts/run-migrate.mjs'], stackEnv);

  // 1) Unit tests (Nest down) — may write radar/outreach rows into the shared file
  log('phase: unit tests');
  run('npm', ['--prefix', 'node-service', 'run', 'test'], { ...stackEnv, VERTAX_DISABLE_QUEUE: '1' });

  // Reset SQLite after unit tests so Nest scanners don't flood BullMQ with leftover jobs.
  // API e2e + Playwright still share one clean temp DB (same path).
  log('phase: reset temp DB after unit tests');
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${dbPath}${suffix}`;
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch {
      /* ignore */
    }
  }
  run('npm', ['--prefix', 'node-service', 'exec', 'tsx', 'scripts/run-migrate.mjs'], stackEnv);

  // 2) Redis + Nest + worker + Vite
  await ensureRedis(redisUrl);

  const runtimeEnv = {
    ...stackEnv,
    VERTAX_DISABLE_QUEUE: '0',
    VERTAX_STACK_EXTERNAL: '1',
    WORKER_CONCURRENCY: process.env.WORKER_CONCURRENCY || '16',
    PORT: nestPort,
    BACKEND_PORT: nestPort,
  };

  // Prefer built dist; fall back to tsx
  const mainJs = join(NODE_SERVICE, 'dist', 'main.js');
  const workerJs = join(NODE_SERVICE, 'dist', 'worker.js');
  log('building node-service (preserve env fix)…');
  run('npm', ['--prefix', 'node-service', 'run', 'build'], runtimeEnv);

  freePort(Number(nestPort));
  freePort(Number(uiPort));
  await new Promise((r) => setTimeout(r, 800));

  spawnBg(process.execPath, [mainJs], runtimeEnv, 'nest');
  spawnBg(process.execPath, [workerJs], runtimeEnv, 'worker');
  spawnBg(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['exec', 'vite', '--host', '127.0.0.1', '--port', String(uiPort)],
    runtimeEnv,
    'vite',
  );

  await waitHttp(`${backendUrl}/health`, 120_000);
  await waitHttp(baseUrl, 120_000);
  log('Nest + Vite ready');

  // 3) Pipeline API e2e against external Nest (seeds shared DB)
  log('phase: pipeline API e2e');
  run(
    'npm',
    ['--prefix', 'node-service', 'run', 'test:e2e:pipeline'],
    {
      ...runtimeEnv,
      VERTAX_STACK_EXTERNAL: '1',
      VERTAX_DISABLE_QUEUE: '0',
    },
  );

  // Drain leftover BullMQ jobs from pipeline (discovery/enrich) before UI fullstack.
  log('phase: flush redis + pause discovery before Playwright');
  await pingAndFlushRedis(redisUrl);
  try {
    await fetch(`${backendUrl}/api/auth/client-user/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'stack-playwright',
        name: 'Stack Playwright',
        email: 'stack-pw@vertax.test',
      }),
      signal: AbortSignal.timeout(8_000),
    });
    await fetch(`${backendUrl}/api/radar/workspace/discovery-settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (e) {
    log(`warn: pause discovery before Playwright: ${e}`);
  }

  // 4) Playwright fullstack
  // Prefer machine-global browsers (%LOCALAPPDATA%\ms-playwright). Cursor agent sandboxes
  // may set PLAYWRIGHT_BROWSERS_PATH to a temp cache — clear it so we don't re-download.
  log('phase: Playwright ui-fullstack');
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) {
    log(`clear PLAYWRIGHT_BROWSERS_PATH=${process.env.PLAYWRIGHT_BROWSERS_PATH}`);
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
  }
  run('npm', ['exec', 'playwright', 'test', '--project=ui-fullstack'], runtimeEnv);

  exitCode = 0;
  log('ALL GREEN');
}

main()
  .catch((err) => {
    console.error('[test:stack] FAILED', err);
    exitCode = 1;
  })
  .finally(() => {
    killAll();
    setTimeout(() => {
      if (stackDir && exitCode === 0 && !KEEP_ON_FAIL) {
        try {
          rmSync(stackDir, { recursive: true, force: true });
          log(`removed ${stackDir}`);
        } catch (e) {
          log(`cleanup warn: ${e}`);
        }
      } else if (stackDir) {
        log(`kept temp dir (fail or VERTAX_STACK_KEEP=1): ${stackDir}`);
      }
      process.exit(exitCode);
    }, 1200);
  });
