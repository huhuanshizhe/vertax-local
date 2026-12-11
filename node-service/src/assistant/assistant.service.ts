import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { getDb, schema } from '../db/index.js';
import { nowIso } from '../common/json.js';

@Injectable()
export class AssistantService {
  listSessions(relatedType?: string, relatedId?: string) {
    const db = getDb();
    const conds = [];
    if (relatedType != null) conds.push(eq(schema.assistantSessions.relatedType, relatedType));
    if (relatedId != null) conds.push(eq(schema.assistantSessions.relatedId, relatedId));
    const q = db.select().from(schema.assistantSessions);
    const rows = (conds.length ? q.where(and(...conds)) : q).orderBy(desc(schema.assistantSessions.updatedAt)).all();
    return rows.map((s) => ({
      id: s.id,
      userId: s.userId,
      relatedType: s.relatedType,
      relatedId: s.relatedId,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }));
  }

  createSession(body: { userId?: string; relatedType?: string; relatedId?: string }) {
    const db = getDb();
    const now = nowIso();
    const id = randomUUID();
    db.insert(schema.assistantSessions)
      .values({
        id,
        userId: body.userId ?? null,
        relatedType: body.relatedType ?? null,
        relatedId: body.relatedId ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return {
      id,
      userId: body.userId ?? null,
      relatedType: body.relatedType ?? null,
      relatedId: body.relatedId ?? null,
      createdAt: now,
      updatedAt: now,
    };
  }

  getMessages(sessionId: string) {
    const db = getDb();
    const rows = db
      .select()
      .from(schema.assistantMessages)
      .where(eq(schema.assistantMessages.sessionId, sessionId))
      .orderBy(asc(schema.assistantMessages.createdAt))
      .all();
    return rows.map((m) => ({
      id: m.id,
      sessionId: m.sessionId,
      role: m.role,
      content: m.content,
      reasoning: m.reasoning,
      kind: m.kind,
      createdAt: m.createdAt,
    }));
  }

  saveMessage(
    sessionId: string,
    body: { id: string; role: string; content: string; reasoning?: string; kind?: string },
  ) {
    const db = getDb();
    const existing = db
      .select()
      .from(schema.assistantMessages)
      .where(eq(schema.assistantMessages.id, body.id))
      .get();
    if (existing) return null;
    let kind = (body.kind || '').trim() || null;
    if (kind === 'chat') kind = null;
    const now = nowIso();
    db.insert(schema.assistantMessages)
      .values({
        id: body.id,
        sessionId,
        role: body.role,
        content: body.content,
        reasoning: body.reasoning ?? null,
        kind,
        createdAt: now,
      })
      .run();
    db.update(schema.assistantSessions)
      .set({ updatedAt: now })
      .where(eq(schema.assistantSessions.id, sessionId))
      .run();
    return {
      id: body.id,
      sessionId,
      role: body.role,
      content: body.content,
      reasoning: body.reasoning ?? null,
      kind,
      createdAt: now,
    };
  }
}
