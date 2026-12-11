import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';
import { getSqliteFilePath } from './db/index.js';
import { runMigrations } from './db/migrate.js';

loadEnv({ path: resolve(process.cwd(), '../.env.example') });
loadEnv({ path: resolve(process.cwd(), '../.env') });
loadEnv({ path: resolve(process.cwd(), '../.env.local'), override: true });

async function bootstrap() {
  runMigrations(getSqliteFilePath());
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['error', 'warn', 'log'],
  });
  console.log(
    `[node-worker] ready queue=default concurrency=${process.env.WORKER_CONCURRENCY || 16} sqlite=${getSqliteFilePath()}`,
  );
  // Keep process alive; queue workers run inside Nest DI
  process.on('SIGINT', () => void app.close());
  process.on('SIGTERM', () => void app.close());
}

void bootstrap();
