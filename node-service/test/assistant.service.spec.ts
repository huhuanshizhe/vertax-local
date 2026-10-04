import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AssistantService } from '../src/assistant/assistant.service.js';
import { cleanupTempDb, prepareTempDb, type TempDbHandle } from './helpers/temp-db.js';

describe('AssistantService', () => {
  let tmp: TempDbHandle;
  let svc: AssistantService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-asst-');
    svc = new AssistantService();
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('createSession → saveMessage → getMessages conversation history', () => {
    const session = svc.createSession({
      userId: 'unit-owner-1',
      relatedType: 'decision-center',
      relatedId: 'home',
    });
    expect(session.id).toBeTruthy();

    const userMsg = svc.saveMessage(session.id, {
      id: randomUUID(),
      role: 'user',
      content: '今天有什么待办？',
    });
    const asstMsg = svc.saveMessage(session.id, {
      id: randomUUID(),
      role: 'assistant',
      content: '建议先查看雷达候选池。',
    });
    expect(userMsg?.content).toContain('待办');
    expect(asstMsg?.role).toBe('assistant');

    const history = svc.getMessages(session.id);
    expect(history).toHaveLength(2);
    expect(history[0].role).toBe('user');
    expect(history[1].role).toBe('assistant');

    const sessions = svc.listSessions('decision-center', 'home');
    expect(sessions.some((s) => s.id === session.id)).toBe(true);
  });

  it('content-related session for post detail AI assistant', () => {
    const contentId = 'gc-content-unit-1';
    const session = svc.createSession({
      userId: 'unit-owner-1',
      relatedType: 'content',
      relatedId: contentId,
    });
    expect(session.relatedType).toBe('content');
    expect(session.relatedId).toBe(contentId);

    svc.saveMessage(session.id, {
      id: randomUUID(),
      role: 'user',
      content: '帮我优化这篇帖子的标题',
    });
    svc.saveMessage(session.id, {
      id: randomUUID(),
      role: 'assistant',
      content: '建议把标题改得更聚焦客户收益。',
      kind: 'content_patch',
    });

    const history = svc.getMessages(session.id);
    expect(history).toHaveLength(2);
    expect(history[1].kind).toBe('content_patch');

    const listed = svc.listSessions('content', contentId);
    expect(listed.some((s) => s.id === session.id)).toBe(true);
  });
});
