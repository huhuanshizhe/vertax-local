import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { nowIso } from './json.js';

export function isDiscoveryEnabled(): boolean {
  const row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
  return Boolean(row?.discoveryEnabled);
}

export function isDiscoveryInfoEnabled(): boolean {
  const row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
  return Boolean(row?.discoveryInfoEnabled);
}

export function setDiscoveryEnabled(enabled: boolean): void {
  const db = getDb();
  const row = db.select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
  if (!row) return;
  db.update(schema.taskSettings)
    .set({ discoveryEnabled: enabled, updatedAt: nowIso() })
    .where(eq(schema.taskSettings.id, 1))
    .run();
}
