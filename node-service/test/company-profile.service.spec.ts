import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JobsService } from '../src/queue/jobs.service.js';
import { CompanyProfileService } from '../src/company-profile/company-profile.service.js';
import { normalizeAnalysis, parseJsonText } from '../src/company-profile/profile-analyze.js';
import { normalizeTargetRegions } from '../src/company-profile/target-regions.js';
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
        coreProducts: [{ name: '产品A' }],
        techAdvantages: [{ title: '优势' }],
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
    expect(Array.isArray(after.techAdvantages)).toBe(true);
    expect(after.techAdvantages.length).toBeGreaterThan(0);
  });

  it('normalizeAnalysis / targetRegions helpers', () => {
    expect(normalizeTargetRegions(['us', 'southeast_asia', 'CN', 'bogus'])).toEqual(['US', 'southeast_asia']);
    const parsed = parseJsonText('```json\n{"companyName":"Acme","coreProducts":[],"targetRegions":[]}\n```');
    const normalized = normalizeAnalysis(parsed);
    expect(normalized.companyName).toBe('Acme');
    expect(normalized.targetRegions).toEqual(['global']);
    expect(svc.targetRegions().regions.some((r) => r.key === 'southeast_asia')).toBe(true);
  });
});
