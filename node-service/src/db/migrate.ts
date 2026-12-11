import Database from 'better-sqlite3';
import { existsSync, mkdirSync, copyFileSync, readdirSync, unlinkSync, statSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSqlitePath } from './sqlite-path.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

type Journal = {
  entries: Array<{ tag: string }>;
};

function migrationsFolder(): string {
  const candidates = [
    resolve(__dirname, '../../drizzle'),
    resolve(__dirname, '../drizzle'),
    resolve(process.cwd(), 'drizzle'),
  ];
  for (const c of candidates) {
    if (existsSync(join(c, 'meta/_journal.json'))) return c;
  }
  throw new Error(`drizzle migrations folder not found (cwd=${process.cwd()})`);
}

export function rotateVertaxDbBackup(sqlitePath: string): void {
  const dataDir = dirname(sqlitePath);
  const base = sqlitePath.split(/[/\\]/).pop() || 'vertax.db';
  if (!existsSync(sqlitePath)) return;

  const rolling = join(dataDir, `${base}.backup`);
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const dated = join(dataDir, `${base}.${stamp}.backup`);

  try {
    if (existsSync(rolling)) {
      copyFileSync(rolling, dated);
    }
    copyFileSync(sqlitePath, rolling);

    const datedFiles = readdirSync(dataDir)
      .filter((n) => n.startsWith(`${base}.`) && n.endsWith('.backup') && n !== `${base}.backup`)
      .map((n) => join(dataDir, n))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    for (const f of datedFiles.slice(3)) {
      try {
        unlinkSync(f);
      } catch {
        /* ignore */
      }
    }
  } catch (err) {
    console.warn('[node-service] db backup rotate failed', err);
  }
}

/**
 * Apply drizzle journal SQL files with better-sqlite3.exec (whole-file).
 * Avoids drizzle migrator statement-split issues on large SQLite dumps.
 */
export function runMigrations(sqlitePath = resolveSqlitePath()): void {
  mkdirSync(dirname(sqlitePath), { recursive: true });
  const folder = migrationsFolder();
  const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as Journal;

  const sqlite = new Database(sqlitePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hash TEXT NOT NULL UNIQUE,
      created_at NUMERIC
    );
  `);

  const applied = new Set(
    (sqlite.prepare(`SELECT hash FROM "__drizzle_migrations"`).all() as Array<{ hash: string }>).map(
      (r) => r.hash,
    ),
  );

  // Existing Alembic head: stamp without re-running CREATE
  const hasAlembic = sqlite
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='alembic_version'`)
    .get() as { ok: number } | undefined;
  if (hasAlembic) {
    const ver = sqlite.prepare(`SELECT version_num FROM alembic_version LIMIT 1`).get() as
      | { version_num: string }
      | undefined;
    if (ver?.version_num === 'z3a4b5c6d7e8' && applied.size === 0) {
      const insert = sqlite.prepare(
        `INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)`,
      );
      const now = Date.now();
      for (const [i, e] of journal.entries.entries()) {
        insert.run(e.tag, now + i);
        applied.add(e.tag);
      }
      console.log('[node-service] stamped drizzle migrations for existing Alembic head');
    }
  }

  const insert = sqlite.prepare(
    `INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)`,
  );

  for (const entry of journal.entries) {
    if (applied.has(entry.tag)) continue;
    const sqlPath = join(folder, `${entry.tag}.sql`);
    if (!existsSync(sqlPath)) {
      throw new Error(`missing migration file: ${sqlPath}`);
    }
    let sql = readFileSync(sqlPath, 'utf8');
    // Strip drizzle breakpoints — exec whole script
    sql = sql.replace(/--> statement-breakpoint\n?/g, '\n');
    console.log(`[node-service] applying ${entry.tag}`);
    sqlite.exec(sql);
    insert.run(entry.tag, Date.now());
  }

  sqlite.close();
  rotateVertaxDbBackup(sqlitePath);
  console.log(`[node-service] migrate done folder=${folder}`);
}
