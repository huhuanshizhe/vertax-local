import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { clientLoginUser } from '../db/schema.js';
import { nowIso } from '../common/json.js';
import {
  MOCK_USER,
  SINGLETON_ID,
  type ClientLoginCompleteBody,
  type ClientLoginUserResponse,
} from './auth.types.js';

function emptyResponse(): ClientLoginUserResponse {
  return {
    authenticated: false,
    userId: null,
    name: null,
    email: null,
    phone: null,
    company: null,
    loggedInAt: null,
    updatedAt: null,
  };
}

function toResponse(
  row: typeof clientLoginUser.$inferSelect | undefined,
): ClientLoginUserResponse {
  if (!row) return emptyResponse();
  return {
    authenticated: true,
    userId: row.userId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    company: row.company,
    loggedInAt: row.loggedInAt,
    updatedAt: row.updatedAt,
  };
}

export function isAuthLicenseEnforced(): boolean {
  const raw = (process.env.VERTAX_ENFORCE_AUTH_LICENSE || 'true').trim().toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(raw);
}

@Injectable()
export class AuthService {
  getClientUser(): ClientLoginUserResponse {
    if (!isAuthLicenseEnforced()) {
      return this.ensureMockUser();
    }
    const db = getDb();
    const row = db.select().from(clientLoginUser).where(eq(clientLoginUser.id, SINGLETON_ID)).get();
    return toResponse(row);
  }

  completeLogin(body: ClientLoginCompleteBody): ClientLoginUserResponse {
    if (!isAuthLicenseEnforced()) {
      return this.ensureMockUser();
    }
    const userId = String(body.userId || '').trim();
    if (!userId) {
      throw new Error('userId 不能为空');
    }
    this.upsertRow({
      userId,
      name: String(body.name || '').trim(),
      email: String(body.email || '').trim(),
      phone: String(body.phone || '').trim(),
      company: String(body.company || '').trim(),
    });
    const row = getDb()
      .select()
      .from(clientLoginUser)
      .where(eq(clientLoginUser.id, SINGLETON_ID))
      .get();
    return toResponse(row);
  }

  logout(): ClientLoginUserResponse {
    if (!isAuthLicenseEnforced()) {
      return this.ensureMockUser();
    }
    getDb().delete(clientLoginUser).where(eq(clientLoginUser.id, SINGLETON_ID)).run();
    return emptyResponse();
  }

  /** DEV bypass：写入 mock 登录单例（许可证 mock 见 LicenseService.ensureMockLicense）。 */
  ensureMockUser(): ClientLoginUserResponse {
    this.upsertRow({ ...MOCK_USER });
    const row = getDb()
      .select()
      .from(clientLoginUser)
      .where(eq(clientLoginUser.id, SINGLETON_ID))
      .get();
    return toResponse(row);
  }

  private upsertRow(fields: {
    userId: string;
    name: string;
    email: string;
    phone: string;
    company: string;
  }): void {
    const now = nowIso();
    const db = getDb();
    const existing = db
      .select()
      .from(clientLoginUser)
      .where(eq(clientLoginUser.id, SINGLETON_ID))
      .get();
    if (existing) {
      db.update(clientLoginUser)
        .set({
          userId: fields.userId,
          name: fields.name,
          email: fields.email,
          phone: fields.phone,
          company: fields.company,
          loggedInAt: now,
          updatedAt: now,
        })
        .where(eq(clientLoginUser.id, SINGLETON_ID))
        .run();
    } else {
      db.insert(clientLoginUser)
        .values({
          id: SINGLETON_ID,
          userId: fields.userId,
          name: fields.name,
          email: fields.email,
          phone: fields.phone,
          company: fields.company,
          loggedInAt: now,
          updatedAt: now,
        })
        .run();
    }
  }
}
