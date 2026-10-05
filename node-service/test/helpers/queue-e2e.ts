import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Redis from 'ioredis';
import { closeDb } from '../../src/db/index.js';
import {
  cleanupTempDb,
  loadRepoEnvLocal,
  prepareTempDb,
  resolveRepoRoot,
  seedOwnerUser,
  seedTaskSettings,
  type TempDbHandle,
} from './temp-db.js';

export type QueueE2eContext = {
  /** Nest app when in-process; null in VERTAX_STACK_EXTERNAL mode */
  app: INestApplication | null;
  /** Nest HTTP server or absolute base URL string for supertest */
  server: ReturnType<INestApplication['getHttpServer']> | string;
  tmp: TempDbHandle;
  worker: ChildProcess | null;
  redisUrl: string;
  external?: boolean;
};

export function isStackExternalMode(): boolean {
  const flag = (process.env.VERTAX_STACK_EXTERNAL || '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

export async function waitUntil(
  predicate: () => boolean | Promise<boolean>,
  opts?: { timeoutMs?: number; intervalMs?: number; label?: string },
): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? 120_000;
  const intervalMs = opts?.intervalMs ?? 1_000;
  const label = opts?.label || 'condition';
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`waitUntil timeout after ${timeoutMs}ms: ${label}`);
}

async function pingRedis(redisUrl: string): Promise<void> {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
  });
  try {
    await client.connect();
    const pong = await client.ping();
    if (pong !== 'PONG') throw new Error(`unexpected ping: ${pong}`);
  } finally {
    client.disconnect();
  }
}

async function assertParserOnline(): Promise<void> {
  const base = (process.env.PARSER_SERVICE_URL || '').replace(/\/$/, '');
  const token = process.env.PARSER_API_TOKEN || '';
  if (!base || !token) {
    throw new Error('PARSER_SERVICE_URL / PARSER_API_TOKEN 未配置（pipeline e2e 需要线上 parser）');
  }
  const res = await fetch(`${base}/api/stats`, {
    headers: { 'x-token': token },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`parser /api/stats HTTP ${res.status}`);
}

function spawnWorker(env: NodeJS.ProcessEnv): { child: ChildProcess; ready: Promise<string> } {
  const repoRoot = resolveRepoRoot();
  const serviceDir = join(repoRoot, 'node-service');
  const tsxCli = join(serviceDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const workerEntry = join(serviceDir, 'src/worker.ts');
  if (!existsSync(workerEntry)) throw new Error(`missing worker entry: ${workerEntry}`);

  const child = spawn(process.execPath, [tsxCli, workerEntry], {
    cwd: serviceDir,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let resolveReady!: (sqlite: string) => void;
  let rejectReady!: (err: Error) => void;
  const ready = new Promise<string>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let settled = false;

  child.stdout?.on('data', (buf: Buffer) => {
    const text = buf.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      console.log(`[worker] ${trimmed}`);
      const m = trimmed.match(/\[node-worker\] ready .* sqlite=(.+)$/);
      if (m && !settled) {
        settled = true;
        resolveReady(m[1]);
      }
    }
  });
  child.stderr?.on('data', (buf: Buffer) => {
    const line = buf.toString('utf8').trim();
    if (line) console.error(`[worker:err] ${line}`);
  });
  child.on('exit', (code) => {
    if (!settled) rejectReady(new Error(`worker exited before ready, code=${code}`));
  });

  return { child, ready };
}

async function waitForHealth(baseUrl: string, timeoutMs = 60_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Nest health timeout: ${baseUrl}`);
}

/**
 * Bootstrap AppModule with real BullMQ + child worker on a temp SQLite DB.
 * When VERTAX_STACK_EXTERNAL=1 (or stack DB mode): attach shared DB + hit external Nest/worker
 * started by scripts/run-test-stack.mjs — do not spawn a second Nest/worker.
 */
export async function startQueueE2e(opts?: {
  redisDb?: number;
  discoveryEnabled?: boolean;
  discoveryInfoEnabled?: boolean;
}): Promise<QueueE2eContext> {
  loadRepoEnvLocal();
  process.env.VERTAX_DISABLE_QUEUE = '0';
  const redisDb = opts?.redisDb ?? 15;
  const redisUrl = process.env.REDIS_URL || `redis://127.0.0.1:6380/${redisDb}`;
  process.env.REDIS_URL = redisUrl;
  process.env.TASK_SETTINGS_ACCESS_CODE =
    process.env.TASK_SETTINGS_ACCESS_CODE || 'e2e-unlock';

  await pingRedis(redisUrl);
  await assertParserOnline();

  const external = isStackExternalMode();

  if (external) {
    // Orchestrator already flushed Redis / migrated DB / started Nest+worker
    const tmp = prepareTempDb('vertax-pipeline-e2e-');
    seedOwnerUser('pipeline-owner', '流水线E2E');
    seedTaskSettings({
      discoveryEnabled: opts?.discoveryEnabled ?? false,
      discoveryInfoEnabled: opts?.discoveryInfoEnabled ?? true,
      kbEnabled: true,
      growthEnabled: true,
    });
    closeDb();

    const base = (process.env.BACKEND_URL || 'http://127.0.0.1:18900').replace(/\/$/, '');
    await waitForHealth(base);
    return {
      app: null,
      server: base,
      tmp,
      worker: null,
      redisUrl,
      external: true,
    };
  }

  {
    const client = new Redis(redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true });
    try {
      await client.connect();
      await client.flushdb();
    } finally {
      client.disconnect();
    }
  }

  const tmp = prepareTempDb('vertax-pipeline-e2e-');
  seedOwnerUser('pipeline-owner', '流水线E2E');
  seedTaskSettings({
    discoveryEnabled: opts?.discoveryEnabled ?? false,
    discoveryInfoEnabled: opts?.discoveryInfoEnabled ?? true,
    kbEnabled: true,
    growthEnabled: true,
  });
  closeDb();

  const workerEnv = {
    DATABASE_URL: tmp.databaseUrl,
    VERTAX_DATA_DIR: tmp.dir,
    VERTAX_APP_ROOT: resolveRepoRoot(),
    REDIS_URL: redisUrl,
    VERTAX_DISABLE_QUEUE: '0',
    WORKER_CONCURRENCY: process.env.WORKER_CONCURRENCY || '16',
  };
  const { child: worker, ready: workerReady } = spawnWorker(workerEnv);
  const sqlitePath = await Promise.race([
    workerReady,
    new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error('worker ready timeout')), 30_000),
    ),
  ]);
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  if (!norm(sqlitePath).includes(norm(tmp.dir))) {
    worker.kill('SIGKILL');
    throw new Error(`worker sqlite mismatch: got ${sqlitePath}, expected under ${tmp.dir}`);
  }

  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();

  return {
    app,
    server: app.getHttpServer(),
    tmp,
    worker,
    redisUrl,
    external: false,
  };
}

export async function stopQueueE2e(ctx: QueueE2eContext | null | undefined): Promise<void> {
  if (!ctx) return;
  if (ctx.external) {
    closeDb();
    // Shared DB + Nest/worker owned by orchestrator
    return;
  }
  try {
    await ctx.app?.close();
  } catch {
    /* ignore */
  }
  if (ctx.worker && ctx.worker.exitCode == null) {
    ctx.worker.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    if (ctx.worker.exitCode == null) ctx.worker.kill('SIGKILL');
  }
  cleanupTempDb(ctx.tmp);
  process.env.VERTAX_DISABLE_QUEUE = '1';
}
