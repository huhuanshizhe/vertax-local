import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import { nowIso, toJson } from '../../common/json.js';
import { executeOutreachPackRun } from '../outreach-pack-run.js';
import * as repo from '../outreach.repository.js';
import { readJobState } from '../outreach.job-state.js';
import {
  cleanupTempDb,
  hasLlmKey,
  prepareTempDb,
  seedOwnerUser,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

const runLive = hasLlmKey();

const COMPANY_ID = '11111111-1111-1111-1111-111111111111';

describe('executeOutreachPackRun 集成真跑（临时库 + 内嵌 LLM，守门：无 key 跳过）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-outreach-pack-');
    seedOwnerUser();
    seedTaskSettings({ kbEnabled: true });
    const now = nowIso();
    getDb()
      .insert(schema.prospectCompany)
      .values({
        id: COMPANY_ID,
        name: 'Beta Automotive GmbH',
        website: 'https://beta-auto.example',
        country: 'DE',
        industry: 'automotive manufacturing',
        description: 'German tier-1 supplier stamping body panels for EV platforms.',
        tier: 'A',
        enrichmentStatus: 'completed',
        lastEnrichedAt: now,
        matchReasons: toJson(['needs robotic welding cells', 'EV body panel stamping']),
        approachAngle: 'offer compact welding cell for mixed-model EV lines',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it.skipIf(!runLive)('生成外联方案并落库，jobState 标记完成', async () => {
    const result = await executeOutreachPackRun({
      companyId: COMPANY_ID,
      taskId: 'task-pack-live-001',
    });

    expect(result.ok).toBe(true);
    const pack = result.pack as { id: string };
    expect(pack.id).toBeTruthy();

    const stored = repo.getOutreachPack(COMPANY_ID);
    expect(stored).not.toBeNull();
    const content = JSON.parse(String(stored!.content)) as Record<string, unknown>;
    expect(Object.keys(content).length).toBeGreaterThan(0);

    const state = readJobState(COMPANY_ID, 'outreachPack');
    expect(state.isRunning).toBe(false);
    expect(state.finishedAt).toBeTruthy();
    expect(state.error ?? null).toBeNull();
  }, 180_000);
});
