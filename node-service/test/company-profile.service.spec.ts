import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JobsService } from '../src/queue/jobs.service.js';
import { CompanyProfileService } from '../src/company-profile/company-profile.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('CompanyProfileService', () => {
  let tmp: TempDbHandle;
  let svc: CompanyProfileService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-cp-');
    seedTaskSettings({ kbEnabled: true });
    svc = new CompanyProfileService(new JobsService());
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('getCurrent and activateVersion as current', () => {
    const current = svc.getCurrent();
    expect(current).toBeTruthy();
    expect(current.id || current.profileKey || current).toBeTruthy();

    const saved = svc.saveVersion({
      content: {
        companyName: '单元测试公司',
        companyIntro: '简介',
        coreProducts: ['产品A'],
      },
      changeNote: '单元版本',
    });
    expect(saved.id).toBeTruthy();

    const activated = svc.activateVersion(saved.id, '设为当前');
    expect(activated.activated).toBe(true);
    expect(activated.versionId).toBe(saved.id);

    const after = svc.getCurrent();
    expect(after.currentVersionId || after.current_version_id).toBe(saved.id);
    expect(String(after.companyName || after.company_name || '')).toContain('单元测试公司');
  });
});
