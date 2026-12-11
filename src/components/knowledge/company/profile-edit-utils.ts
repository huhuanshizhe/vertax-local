import type { CompanyProfileData } from '@/types/company-profile';
import type { ProfileEditBuffer } from './profile-main-content';
import type { EditableProfileSectionKey } from './shared';

const EDITABLE_SECTION_KEYS = [
  'companyName',
  'companyIntro',
  'coreProducts',
  'techAdvantages',
  'scenarios',
  'differentiators',
  'targetIndustries',
  'targetRegions',
] as const satisfies readonly EditableProfileSectionKey[];

export function cloneEditBuffer(value: ProfileEditBuffer): ProfileEditBuffer {
  if (typeof value === 'string') {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as unknown[];
}

export function cloneProfile(profile: CompanyProfileData): CompanyProfileData {
  return JSON.parse(JSON.stringify(profile)) as CompanyProfileData;
}

export function isEditBufferEqual(a: ProfileEditBuffer, b: ProfileEditBuffer): boolean {
  if (typeof a === 'string' || typeof b === 'string') {
    return a === b;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isProfileDraftDirty(
  draft: CompanyProfileData | null,
  snapshot: CompanyProfileData | null,
): boolean {
  if (!draft || !snapshot) return false;
  return EDITABLE_SECTION_KEYS.some(
    (key) =>
      JSON.stringify(draft[key]) !== JSON.stringify(snapshot[key]),
  );
}

export function cloneProfileField(
  profile: CompanyProfileData,
  key: EditableProfileSectionKey,
): CompanyProfileData[EditableProfileSectionKey] {
  const value = profile[key];
  if (typeof value === 'string' || value === null) {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as CompanyProfileData[EditableProfileSectionKey];
}

export function applyEditBufferToProfile(
  profile: CompanyProfileData,
  sectionKey: EditableProfileSectionKey,
  buffer: ProfileEditBuffer,
): CompanyProfileData {
  const next = cloneProfile(profile);
  if (sectionKey === 'companyName' || sectionKey === 'companyIntro') {
    next[sectionKey] = typeof buffer === 'string' ? buffer : '';
    return next;
  }
  if (sectionKey === 'targetIndustries' || sectionKey === 'targetRegions') {
    next[sectionKey] = Array.isArray(buffer)
      ? buffer.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];
    return next;
  }
  if (Array.isArray(buffer)) {
    next[sectionKey] = buffer as CompanyProfileData[typeof sectionKey];
  }
  return next;
}

function toIsoDateString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return null;
}

export function buildProfileSaveContent(profile: CompanyProfileData): Record<string, unknown> {
  return {
    companyName: profile.companyName,
    companyIntro: profile.companyIntro,
    coreProducts: profile.coreProducts,
    techAdvantages: profile.techAdvantages,
    scenarios: profile.scenarios,
    differentiators: profile.differentiators,
    targetIndustries: profile.targetIndustries,
    targetRegions: profile.targetRegions,
    buyerPersonas: profile.buyerPersonas,
    painPoints: profile.painPoints,
    buyingTriggers: profile.buyingTriggers,
    lastAnalyzedAt: toIsoDateString(profile.lastAnalyzedAt),
    aiModel: profile.aiModel,
    analysisSource: profile.analysisSource,
  };
}

export const PROFILE_EDIT_ENTRY_ATTR = 'data-profile-edit-entry';

const EDIT_FIELD_SELECTOR =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])';

export function focusFirstEditField(container: HTMLElement | null) {
  if (!container) return;
  const field = container.querySelector<HTMLElement>(EDIT_FIELD_SELECTOR);
  if (!field) return;
  field.focus({ preventScroll: false });
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const end = field.value.length;
    field.setSelectionRange(end, end);
  }
}

