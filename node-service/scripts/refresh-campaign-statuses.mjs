/**
 * 一次性脚本：按 computeCampaignStatus 归置所有未删除活动的 status。
 *
 * 用法（在 node-service 目录）：
 *   pnpm exec tsx scripts/refresh-campaign-statuses.mjs
 */
import { config } from 'dotenv';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, isNull } from 'drizzle-orm';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../.env.local') });
config({ path: resolve(__dirname, '../../.env') });
config({ path: resolve(__dirname, '../.env') });

const { getDb, schema } = await import('../src/db/index.ts');
const { resolveSqlitePath } = await import('../src/db/sqlite-path.ts');
const { runMigrations } = await import('../src/db/migrate.ts');
const { computeCampaignStatus } = await import('../src/social/campaign-status.ts');
const { nowIso } = await import('../src/common/timeutil.ts');

const dbPath = resolveSqlitePath();
console.log('db', dbPath);
runMigrations(dbPath);

const db = getDb();
const rows = db
  .select({
    id: schema.socialCampaign.id,
    name: schema.socialCampaign.name,
    status: schema.socialCampaign.status,
    startDate: schema.socialCampaign.startDate,
    endDate: schema.socialCampaign.endDate,
  })
  .from(schema.socialCampaign)
  .where(isNull(schema.socialCampaign.deletedAt))
  .all();

const now = new Date();
let updated = 0;
for (const row of rows) {
  const next = computeCampaignStatus(row.startDate, row.endDate, now);
  if (next === row.status) continue;
  db.update(schema.socialCampaign)
    .set({ status: next, updatedAt: nowIso() })
    .where(eq(schema.socialCampaign.id, row.id))
    .run();
  updated += 1;
  console.log(`  ${row.name || row.id}: ${row.status} → ${next}`);
}

console.log(`done checked=${rows.length} updated=${updated}`);
