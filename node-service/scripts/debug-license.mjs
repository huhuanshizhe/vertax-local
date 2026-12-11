import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.ts';
import { runMigrations } from '../src/db/migrate.ts';
import { closeDb, getDb, schema } from '../src/db/index.ts';
import { eq } from 'drizzle-orm';
import { LicenseService } from '../src/license/license.service.ts';

const tmp = mkdtempSync(join(tmpdir(), 'vertax-lic-'));
const dbPath = join(tmp, 'vertax.db');
process.env.VERTAX_DATA_DIR = tmp;
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6380/0';

runMigrations(dbPath);
try {
  const row = getDb().select().from(schema.clientLicense).where(eq(schema.clientLicense.id, 1)).get();
  console.log('direct select ok', row);
  const svc = new LicenseService();
  console.log('svc.getCheck', svc.getCheck());
} catch (e) {
  console.error('direct fail', e);
}

const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
const app = moduleRef.createNestApplication();
await app.init();
const res = await request(app.getHttpServer()).get('/api/check-license');
console.log('http', res.status, JSON.stringify(res.body));
if (res.status >= 500) {
  console.log('text', res.text);
}
await app.close();
closeDb();
