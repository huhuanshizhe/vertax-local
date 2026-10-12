/**
 * Dump live SQLite schema → single drizzle baseline (+ preset seed).
 *
 * Usage:
 *   node scripts/gen-baseline-migration.mjs [path/to/vertax.db]
 *
 * Default DB: ../data/vertax.db (dev). Prefer production DB when rebasing:
 *   node scripts/gen-baseline-migration.mjs F:/data/local/vertax/resources/data/vertax.db
 *
 * Writes:
 *   drizzle/0000_e1sqlite_baseline.sql
 *   drizzle/0001_z3_seed_preset_marketing_strategies.sql
 *   drizzle/meta/_journal.json   (only those two tags)
 *   drizzle/_schema_dump.sql     (human-readable dump, not applied)
 *
 * Removes obsolete incremental migrations 0002… under drizzle/.
 */
import Database from 'better-sqlite3';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const drizzleDir = resolve(root, 'drizzle');

const dbPath = resolve(
  process.argv[2] || resolve(root, '../data/vertax.db'),
);
if (!existsSync(dbPath)) {
  console.error(`[gen-baseline] DB not found: ${dbPath}`);
  process.exit(1);
}

const SKIP = new Set(['alembic_version', '__drizzle_migrations']);
const SKIP_PREFIX = ['kb_embeddings'];

const db = new Database(dbPath, { readonly: true });
const rows = db
  .prepare(
    `SELECT type, name, sql FROM sqlite_master
     WHERE sql IS NOT NULL
       AND name NOT LIKE 'sqlite_%'
     ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END, name`,
  )
  .all();

const statements = [];
const dumpLines = [
  `-- Schema dump from: ${dbPath}`,
  `-- Generated: ${new Date().toISOString()}`,
  '',
];

for (const row of rows) {
  if (SKIP.has(row.name)) continue;
  if (SKIP_PREFIX.some((p) => row.name === p || row.name.startsWith(`${p}_`))) continue;
  let sql = row.sql.trim();
  if (!sql.endsWith(';')) sql += ';';
  dumpLines.push(sql);
  dumpLines.push('');

  if (row.type === 'table' && sql.startsWith('CREATE TABLE') && !sql.includes('IF NOT EXISTS')) {
    sql = sql.replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS');
  }
  if (row.type === 'index' && sql.startsWith('CREATE ') && !sql.includes('IF NOT EXISTS')) {
    sql = sql.replace('CREATE UNIQUE INDEX', 'CREATE UNIQUE INDEX IF NOT EXISTS');
    sql = sql.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS');
  }
  statements.push(sql);
}

mkdirSync(resolve(drizzleDir, 'meta'), { recursive: true });

const baselineSql = statements.join('\n--> statement-breakpoint\n') + '\n';
writeFileSync(resolve(drizzleDir, '0000_e1sqlite_baseline.sql'), baselineSql);
writeFileSync(resolve(drizzleDir, '_schema_dump.sql'), dumpLines.join('\n') + '\n');

const seedSrc = resolve(__dirname, 'seed-preset-strategies.sql');
const seedSql = readFileSync(seedSrc, 'utf8').replace(/^--[^\n]*\n--> statement-breakpoint\n/, '');
writeFileSync(resolve(drizzleDir, '0001_z3_seed_preset_marketing_strategies.sql'), seedSql);

const when0 = 1727600000000;
const when1 = 1727686400000;
writeFileSync(
  resolve(drizzleDir, 'meta/_journal.json'),
  JSON.stringify(
    {
      version: '7',
      dialect: 'sqlite',
      entries: [
        { idx: 0, version: '7', when: when0, tag: '0000_e1sqlite_baseline', breakpoints: true },
        {
          idx: 1,
          version: '7',
          when: when1,
          tag: '0001_z3_seed_preset_marketing_strategies',
          breakpoints: true,
        },
      ],
    },
    null,
    2,
  ) + '\n',
);

const keep = new Set([
  '0000_e1sqlite_baseline.sql',
  '0001_z3_seed_preset_marketing_strategies.sql',
  '_schema_dump.sql',
]);
for (const name of readdirSync(drizzleDir)) {
  if (!name.endsWith('.sql')) continue;
  if (keep.has(name)) continue;
  const p = resolve(drizzleDir, name);
  unlinkSync(p);
  console.log(`[gen-baseline] removed ${name}`);
}

console.log(`[gen-baseline] source DB: ${dbPath}`);
console.log(`[gen-baseline] baseline statements: ${statements.length}`);
console.log(`[gen-baseline] wrote 0000 + 0001 + journal + _schema_dump`);
db.close();
