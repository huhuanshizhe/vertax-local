import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';
import { installProcessFileLogging } from './common/file-logger.js';
import { getSqliteFilePath } from './db/index.js';
import { runMigrations } from './db/migrate.js';

/** Keys already injected by shell / e2e parent must win over .env.local. */
const PRESERVE_ENV_KEYS = [
  'DATABASE_URL',
  'VERTAX_DATA_DIR',
  'VERTAX_APP_ROOT',
  'VERTAX_LOG_DIR',
  'REDIS_URL',
  'VERTAX_DISABLE_QUEUE',
  'VERTAX_ENFORCE_AUTH_LICENSE',
  'VERTAX_STACK_DB',
  'VERTAX_STACK_EXTERNAL',
  'WORKER_CONCURRENCY',
  'PORT',
  'BACKEND_PORT',
] as const;
const preservedEnv = Object.fromEntries(
  PRESERVE_ENV_KEYS.map((k) => [k, process.env[k]]).filter(([, v]) => v !== undefined),
) as Record<string, string>;

loadEnv({ path: resolve(process.cwd(), '../.env.example') });
loadEnv({ path: resolve(process.cwd(), '../.env') });
loadEnv({ path: resolve(process.cwd(), '../.env.local'), override: true });
Object.assign(process.env, preservedEnv);

async function bootstrap() {
  const fileLogger = installProcessFileLogging('worker');
  runMigrations(getSqliteFilePath());
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: fileLogger,
  });
  console.log(
    `[node-worker] ready queue=default concurrency=${process.env.WORKER_CONCURRENCY || 16} lockDurationMs=${process.env.WORKER_LOCK_DURATION_MS || 600000} sqlite=${getSqliteFilePath()}`,
  );
  // Keep process alive; queue workers run inside Nest DI
  process.on('SIGINT', () => void app.close());
  process.on('SIGTERM', () => void app.close());
}

void bootstrap();
