import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentService } from '../src/agent/agent.service.js';
import { RagSubagentFactory } from '../src/agent/rag-subagent.js';
import { RagService } from '../src/kb/rag.service.js';
import {
  cleanupTempDb,
  hasLlmApiKey,
  loadRepoEnvLocal,
  prepareTempDb,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('AgentService', () => {
  let tmp: TempDbHandle;
  let svc: AgentService;

  beforeEach(() => {
    loadRepoEnvLocal();
    tmp = prepareTempDb('vertax-agent-');
    const rag = new RagService();
    rag.ensureSchema();
    svc = new AgentService(new RagSubagentFactory(rag));
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('chat one simple turn (real LLM)', async () => {
    if (!hasLlmApiKey()) {
      console.warn('[skip] AgentService.chat: no OPENAI_API_KEY / LLM_API_KEY');
      return;
    }
    const reply = await svc.chat([{ role: 'user', content: '用一句话介绍你自己' }]);
    expect(typeof reply).toBe('string');
    expect(reply.trim().length).toBeGreaterThan(0);
  }, 180_000);
});
