import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { resolveSqlitePath } from './sqlite-path.js';

export type AppDatabase = BetterSQLite3Database<typeof schema>;
type SqliteHandle = InstanceType<typeof Database>;

let cached: { db: AppDatabase; sqlite: SqliteHandle; path: string } | null = null;

export function getSqliteFilePath(): string {
  return resolveSqlitePath();
}

export function createDb(sqlitePath = resolveSqlitePath()): AppDatabase {
  const sqlite = new Database(sqlitePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return drizzle(sqlite, { schema });
}

function ensureCached(sqlitePath = resolveSqlitePath()) {
  if (!cached || cached.path !== sqlitePath) {
    if (cached) {
      try {
        cached.sqlite.close();
      } catch {
        /* ignore */
      }
    }
    const sqlite = new Database(sqlitePath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    cached = { db: drizzle(sqlite, { schema }), sqlite, path: sqlitePath };
  }
  return cached;
}

/** Process-wide singleton for Nest DI. */
export function getDb(): AppDatabase {
  return ensureCached().db;
}

/** Raw better-sqlite3 handle (counts, FTS, sqlite-vec). */
export function getSqlite(): SqliteHandle {
  return ensureCached().sqlite;
}

export function closeDb(): void {
  if (cached) {
    try {
      cached.sqlite.close();
    } catch {
      /* ignore */
    }
    cached = null;
  }
}

export { schema };
