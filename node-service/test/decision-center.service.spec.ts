import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DecisionCenterService } from '../src/decision-center/decision-center.service.js';
import { cleanupTempDb, prepareTempDb, seedTaskSettings, type TempDbHandle } from './helpers/temp-db.js';

describe('DecisionCenterService', () => {
  let tmp: TempDbHandle;
  let svc: DecisionCenterService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-dc-');
    seedTaskSettings();
    svc = new DecisionCenterService();
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('getCore returns dashboard page payload', () => {
    const core = svc.getCore();
    expect(core).toMatchObject({
      stats: expect.any(Object),
      tenantInfo: expect.any(Object),
      actions: expect.any(Array),
      stage: expect.anything(),
      capabilityRows: expect.any(Array),
      metrics: expect.any(Array),
      systemRows: expect.any(Array),
      workbenchRows: expect.any(Array),
      rulesBriefing: expect.any(Object),
      generatedAt: expect.any(String),
    });
  });

  it('getBriefing(rules) returns briefing from core', () => {
    const briefing = svc.getBriefing('rules');
    expect(briefing.briefing).toBeTruthy();
    expect(briefing.briefing.mode).toBe('rules');
    expect(briefing.generatedAt).toBeTruthy();
  });
});
