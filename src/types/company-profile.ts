export interface CompanyProfileData {
  id: string;
  companyName: string | null;
  companyIntro: string | null;
  coreProducts: Array<{
    name: string;
    description: string;
    highlights: string[];
  }>;
  techAdvantages: Array<{ title: string; description: string }>;
  scenarios: Array<{
    industry: string;
    scenario: string;
    value: string;
  }>;
  differentiators: Array<{ point: string; description: string }>;
  targetIndustries: string[];
  /** ISO country codes (e.g. US) or region keys (e.g. southeast_asia); labels via /api/company-profile/target-regions */
  targetRegions: string[];
  buyerPersonas: Array<{
    role: string;
    title: string;
    concerns: string[];
  }>;
  painPoints: Array<{ pain: string; howWeHelp: string }>;
  buyingTriggers: string[];
  lastAnalyzedAt: Date | null;
  aiModel: string | null;
  analysisSource: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AnalyzableAssetItem {
  id: string;
  originalName: string;
  fileCategory: string;
  mimeType: string;
  fileSize: number;
  createdAt: Date;
}
