import { describe, expect, it } from 'vitest';
import {
  resetTimedScanOnStartup,
  isTimedScanDue,
  markTimedScanRan,
  getTimedScanNextAt,
  getTimedScanNextAtMs,
} from '../scan-timing.js';

describe('scan-timing 进程内扫描时钟', () => {
  it('未登记的扫描名未到期', () => {
    expect(isTimedScanDue('enrichment')).toBe(false);
    expect(getTimedScanNextAt('enrichment')).toBeNull();
    expect(getTimedScanNextAtMs('enrichment')).toBeNull();
  });

  it('resetTimedScanOnStartup 登记后有下次时刻，且未到期', () => {
    const iso = resetTimedScanOnStartup('contact_search', 3_600_000, 1_000);
    expect(iso).toMatch(/[+-]\d{2}:\d{2}$/);
    expect(isTimedScanDue('contact_search')).toBe(false);
    expect(getTimedScanNextAt('contact_search')).toBeTruthy();
    expect(getTimedScanNextAtMs('contact_search')).toBeGreaterThan(Date.now());
  });

  it('markTimedScanRan 推进下次时刻', () => {
    resetTimedScanOnStartup('dossier', 60_000, 0);
    const iso = markTimedScanRan('dossier', 60_000);
    expect(iso).toMatch(/[+-]\d{2}:\d{2}$/);
    expect(getTimedScanNextAt('dossier')).toBeTruthy();
    expect(getTimedScanNextAtMs('dossier')).not.toBeNull();
  });
});
