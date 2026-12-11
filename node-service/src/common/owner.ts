import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { isAuthLicenseEnforced } from '../auth/auth.service.js';

export function resolveOwnerUserId(): string | null {
  const db = getDb();
  const row = db.select().from(schema.clientLoginUser).where(eq(schema.clientLoginUser.id, 1)).get();
  if (row?.userId) return row.userId;
  if (!isAuthLicenseEnforced()) return 'mock-user';
  return null;
}

export function requireOwnerUserId(): string {
  const id = resolveOwnerUserId();
  if (!id) throw new Error('未找到默认用户，请先完成桌面登录');
  return id;
}
