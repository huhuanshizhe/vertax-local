import type { CompanyProfileData } from '@/types/company-profile';

export type AssetItem = {
  id: string;
  originalName: string;
  fileCategory: string;
  mimeType: string;
  fileSize: number;
  createdAt: Date;
};

export const PROFILE_SECTIONS = [
  { key: 'companyIntro', label: '企业简介', type: 'text' },
  { key: 'coreProducts', label: '核心产品', type: 'array' },
  { key: 'techAdvantages', label: '技术优势', type: 'array' },
  { key: 'scenarios', label: '应用场景', type: 'array' },
  { key: 'differentiators', label: '差异化优势', type: 'array' },
] as const;

export const NAV_ITEMS = [
  { key: 'overview', label: '企业概览', targetId: 'section-overview' },
  { key: 'products', label: '核心模块', targetId: 'section-products' },
  { key: 'advantages', label: '竞争优势', targetId: 'section-advantages' },
  { key: 'icp', label: '目标客户', targetId: 'section-icp' },
] as const;

export type ProfileSectionKey = (typeof PROFILE_SECTIONS)[number]['key'];
export type EditableProfileSectionKey = ProfileSectionKey | 'companyName' | 'targetIndustries' | 'targetRegions';
export type NavItem = (typeof NAV_ITEMS)[number];

export function calculateProfileCompleteness(profile: CompanyProfileData | null) {
  if (!profile) return 0;

  const countScore = (count: number, target: number, weight: number) => {
    if (target <= 0) return 0;
    const ratio = Math.min(count, target) / target;
    return ratio * weight;
  };

  let score = 0;
  score += profile.companyName ? 10 : 0;
  score += profile.companyIntro ? 15 : 0;
  score += countScore(profile.coreProducts?.length || 0, 3, 15);
  score += countScore(profile.techAdvantages?.length || 0, 3, 12);
  score += countScore(profile.scenarios?.length || 0, 3, 10);
  score += countScore(profile.differentiators?.length || 0, 3, 10);
  score += countScore(profile.targetIndustries?.length || 0, 3, 8);
  score += countScore(profile.targetRegions?.length || 0, 2, 5);
  score += countScore(profile.buyerPersonas?.length || 0, 2, 8);
  score += countScore(profile.painPoints?.length || 0, 3, 9);
  score += countScore(profile.buyingTriggers?.length || 0, 3, 8);

  return Math.round(Math.min(score, 100));
}