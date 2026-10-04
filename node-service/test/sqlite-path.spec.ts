import { afterEach, describe, expect, it } from 'vitest';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  parseSqliteDatabaseUrl,
  resolveSqlitePath,
  toSqliteDatabaseUrl,
} from '../src/db/sqlite-path.js';
import { resolveRepoRoot } from './helpers/temp-db.js';

describe('sqlite-path', () => {
  const prevUrl = process.env.DATABASE_URL;
  const prevData = process.env.VERTAX_DATA_DIR;
  const prevRoot = process.env.VERTAX_APP_ROOT;

  afterEach(() => {
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    if (prevData === undefined) delete process.env.VERTAX_DATA_DIR;
    else process.env.VERTAX_DATA_DIR = prevData;
    if (prevRoot === undefined) delete process.env.VERTAX_APP_ROOT;
    else process.env.VERTAX_APP_ROOT = prevRoot;
  });

  it('parses sqlite:/// and sqlite+pysqlite:/// relative to APP_ROOT', () => {
    const root = resolveRepoRoot();
    process.env.VERTAX_APP_ROOT = root;
    expect(parseSqliteDatabaseUrl('sqlite:///data/vertax.db')).toBe(resolve(root, 'data/vertax.db'));
    expect(parseSqliteDatabaseUrl('sqlite:///./data/vertax.db')).toBe(resolve(root, 'data/vertax.db'));
    expect(parseSqliteDatabaseUrl('sqlite+pysqlite:///./data/vertax.db')).toBe(
      resolve(root, 'data/vertax.db'),
    );
  });

  it('resolveSqlitePath prefers DATABASE_URL over VERTAX_DATA_DIR', () => {
    const root = resolveRepoRoot();
    process.env.VERTAX_APP_ROOT = root;
    process.env.VERTAX_DATA_DIR = join(root, 'data-other');
    process.env.DATABASE_URL = 'sqlite:///data/vertax.db';
    expect(resolveSqlitePath()).toBe(resolve(root, 'data/vertax.db'));
  });

  it('resolveSqlitePath falls back to VERTAX_DATA_DIR/vertax.db', () => {
    const root = resolveRepoRoot();
    delete process.env.DATABASE_URL;
    process.env.VERTAX_APP_ROOT = root;
    process.env.VERTAX_DATA_DIR = join(root, 'data-fallback');
    expect(resolveSqlitePath()).toBe(join(root, 'data-fallback', 'vertax.db'));
  });

  it('toSqliteDatabaseUrl round-trips absolute temp paths via DATABASE_URL', () => {
    const abs = join(tmpdir(), 'unit-temp', 'vertax.db');
    const url = toSqliteDatabaseUrl(abs);
    expect(url.startsWith('sqlite:///')).toBe(true);
    process.env.DATABASE_URL = url;
    expect(resolveSqlitePath()).toBe(resolve(abs));
    expect(parseSqliteDatabaseUrl(url)).toBe(resolve(abs));
  });
});
