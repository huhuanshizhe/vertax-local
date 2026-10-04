import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb } from '../src/db/index.js';
import { toSqliteDatabaseUrl } from '../src/db/sqlite-path.js';
import { AuthService, isAuthLicenseEnforced } from '../src/auth/auth.service.js';

const stackUrl = process.env.VERTAX_STACK_DATABASE_URL || '';
const stackDataDir = process.env.VERTAX_DATA_DIR || '';
const stackMode = ['1', 'true', 'yes'].includes((process.env.VERTAX_STACK_DB || '').trim().toLowerCase());

function prepareTempDb(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vertax-node-auth-'));
  const path = join(dir, 'vertax.db');
  const sqlite = new Database(path);
  sqlite.exec(`
    CREATE TABLE client_login_user (
      id INTEGER PRIMARY KEY NOT NULL,
      userId TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      loggedInAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      CHECK (id = 1)
    );
  `);
  sqlite.close();
  process.env.DATABASE_URL = toSqliteDatabaseUrl(path);
  process.env.VERTAX_DATA_DIR = dir;
  closeDb();
  return dir;
}

describe('AuthService', () => {
  let tmpDir = '';

  beforeEach(() => {
    tmpDir = prepareTempDb();
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'true';
  });

  afterEach(() => {
    closeDb();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    if (stackMode && stackUrl) {
      process.env.DATABASE_URL = stackUrl;
      if (stackDataDir) process.env.VERTAX_DATA_DIR = stackDataDir;
    } else {
      delete process.env.DATABASE_URL;
      delete process.env.VERTAX_DATA_DIR;
    }
  });

  it('isAuthLicenseEnforced defaults true', () => {
    delete process.env.VERTAX_ENFORCE_AUTH_LICENSE;
    expect(isAuthLicenseEnforced()).toBe(true);
  });

  it('complete → get → logout roundtrip', () => {
    const svc = new AuthService();
    expect(svc.getClientUser().authenticated).toBe(false);

    const written = svc.completeLogin({
      userId: 'u-1',
      name: '测试',
      email: 'a@b.c',
      company: 'Acme',
    });
    expect(written.authenticated).toBe(true);
    expect(written.userId).toBe('u-1');
    expect(written.name).toBe('测试');

    const again = svc.getClientUser();
    expect(again.userId).toBe('u-1');
    expect(again.company).toBe('Acme');

    const cleared = svc.logout();
    expect(cleared.authenticated).toBe(false);
    expect(svc.getClientUser().authenticated).toBe(false);
  });

  it('rejects empty userId', () => {
    const svc = new AuthService();
    expect(() => svc.completeLogin({ userId: '  ' })).toThrow(/userId/);
  });

  it('mock bypass keeps authenticated user', () => {
    process.env.VERTAX_ENFORCE_AUTH_LICENSE = 'false';
    const svc = new AuthService();
    const user = svc.getClientUser();
    expect(user.authenticated).toBe(true);
    expect(user.userId).toBe('vertax-dev-mock-user');
    expect(svc.logout().authenticated).toBe(true);
  });
});
