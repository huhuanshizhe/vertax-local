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
  const now = nowIso();
  if (!row) {
    db.insert(schema.taskSettings)
      .values({
        id: 1,
        discoveryEnabled: enabled,
        discoveryInfoEnabled: false,
        kbEnabled: true,
        growthEnabled: true,
        socialAutoGenerateEnabled: true,
        socialAutoPublishEnabled: true,
        updatedAt: now,
      })
      .run();
    return;
  }
  db.update(schema.taskSettings)
    .set({ discoveryEnabled: enabled, updatedAt: now })
    .where(eq(schema.taskSettings.id, 1))
    .run();
}
