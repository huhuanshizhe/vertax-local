import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import { nowIso, toJson } from '../../common/json.js';
import { executeProspectDossierRun } from '../dossier-run.js';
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

const COMPANY_ID = '22222222-2222-2222-2222-222222222222';
const CANDIDATE_ID = '33333333-3333-3333-3333-333333333333';

describe('executeProspectDossierRun 集成真跑（临时库 + 内嵌 LLM，守门：无 key 跳过）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-dossier-');
    seedOwnerUser();
    seedTaskSettings({ kbEnabled: true });
    const now = nowIso();
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id: CANDIDATE_ID,
        candidateHash: 'hash-weldtech-001',
        companyName: 'WeldTech GmbH',
        normalizedName: 'weldtech gmbh',
        website: 'https://weldtech.example',
        country: 'DE',
        countryIso: 'DE',
        industry: 'industrial automation',
        description: 'Maker of six-axis robotic welding cells for EV assembly lines.',
        matchReasons: toJson(['needs compact welding cell']),
        rawPayload: toJson({
          intelligence: {
            funding: { summary: 'Bootstrapped; raised Series A in 2023 for welding-cell line.' },
            news: { summary: 'Launched compact EV welding cell in Q2 2024.' },
          },
          opportunities: [{ title: 'EV body panel welding contract', confidence: 0.7 }],
          activityScore: { overallScore: 62, level: 'medium' },
        }),
        enrichmentStatus: 'completed',
        lastEnrichedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    getDb()
      .insert(schema.prospectCompany)
      .values({
        id: COMPANY_ID,
        name: 'WeldTech GmbH',
        website: 'https://weldtech.example',
        country: 'DE',
        industry: 'industrial automation',
        description: 'Maker of six-axis robotic welding cells for EV assembly lines.',
        tier: 'A',
        sourceCandidateId: CANDIDATE_ID,
        enrichmentStatus: 'completed',
        lastEnrichedAt: now,
        matchReasons: toJson(['needs compact welding cell', 'EV body panel integration']),
        approachAngle: 'pitch modular welding cell for mixed-model EV lines',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it.skipIf(!runLive)('生成背景档案并落库，jobState 标记完成', async () => {
    const result = await executeProspectDossierRun({
      companyId: COMPANY_ID,
      taskId: 'task-dossier-live-001',
    });

    expect(result.skipped).toBeFalsy();
    const latest = result.latest as { id: string; content: Record<string, unknown> };
    expect(latest.id).toBeTruthy();
    expect(Object.keys(latest.content).length).toBeGreaterThan(0);

    const persisted = repo.getLatestDossier(COMPANY_ID);
    expect(persisted).not.toBeNull();

    const state = readJobState(COMPANY_ID, 'dossier');
    expect(state.isRunning).toBe(false);
    expect(state.finishedAt).toBeTruthy();
    expect(state.error ?? null).toBeNull();
  }, 180_000);
});
