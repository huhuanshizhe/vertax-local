import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express from 'express';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { getSqliteFilePath } from './db/index.js';
import { runMigrations } from './db/migrate.js';

loadEnv({ path: resolve(process.cwd(), '../.env.example') });
loadEnv({ path: resolve(process.cwd(), '../.env') });
loadEnv({ path: resolve(process.cwd(), '../.env.local'), override: true });

async function bootstrap() {
  const sqlitePath = getSqliteFilePath();
  console.log(`[node-service] sqlite=${sqlitePath}`);
  runMigrations(sqlitePath);

  const app = await NestFactory.create(AppModule);

  const webOrigin = process.env.WEB_ORIGIN || 'http://127.0.0.1:3375';
  app.enableCors({
    origin: [webOrigin, 'http://127.0.0.1:3375', 'http://localhost:3375'],
    credentials: true,
  });

  const isProd = process.env.NODE_ENV === 'production';
  const publicDir = join(process.cwd(), 'public');
  if (isProd && existsSync(join(publicDir, 'index.html'))) {
    const expressApp = app.getHttpAdapter().getInstance() as express.Express;
    expressApp.use(express.static(publicDir));
    expressApp.get(/^(?!\/api)(?!\/health)(?!\/paths).*/, (_req, res) => {
      res.sendFile(join(publicDir, 'index.html'));
    });
    console.log(`[node-service] ServeStatic public=${publicDir}`);
  }

  const port = Number(
    process.env.BACKEND_PORT || process.env.PORT || (isProd ? 3375 : 18900),
  );
  await app.listen(port, '127.0.0.1');
  console.log(`[node-service] listening on http://127.0.0.1:${port}`);
}

void bootstrap();
