import Database from 'better-sqlite3';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const dbPath = resolve(root, '../data/vertax.db');
const drizzleDir = resolve(root, 'drizzle');

const SKIP = new Set(['alembic_version']);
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
for (const row of rows) {
  if (SKIP.has(row.name)) continue;
  if (SKIP_PREFIX.some((p) => row.name === p || row.name.startsWith(`${p}_`))) continue;
  let sql = row.sql.trim();
  if (!sql.endsWith(';')) sql += ';';
  if (row.type === 'table' && sql.startsWith('CREATE TABLE') && !sql.includes('IF NOT EXISTS')) {
    sql = sql.replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS');
  }
  if (row.type === 'index' && sql.startsWith('CREATE ') && !sql.includes('IF NOT EXISTS')) {
    sql = sql.replace('CREATE UNIQUE INDEX', 'CREATE UNIQUE INDEX IF NOT EXISTS');
    sql = sql.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS');
  }
  // Each chunk must be executable SQL (no comment-only chunks)
  statements.push(sql);
}

mkdirSync(resolve(drizzleDir, 'meta'), { recursive: true });

const baselineSql = statements.join('\n--> statement-breakpoint\n') + '\n';
writeFileSync(resolve(drizzleDir, '0000_e1sqlite_baseline.sql'), baselineSql);

const seedSql = readFileSync(resolve(__dirname, 'seed-preset-strategies.sql'), 'utf8')
  // drop leading comment-only block before first INSERT
  .replace(/^--[^\n]*\n--> statement-breakpoint\n/, '');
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
  ),
);

console.log(`Wrote baseline (${statements.length} stmts) + seed -> ${drizzleDir}`);
db.close();
