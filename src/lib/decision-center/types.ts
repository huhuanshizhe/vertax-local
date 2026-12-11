export type DecisionMetricTone = "accent" | "success" | "warning" | "neutral";
export type DecisionPriority = "P0" | "P1" | "P2";

export interface DecisionMetricCard {
  label: string;
  value: string;
  detail: string;
  href: string;
  tone: DecisionMetricTone;
}

export interface DecisionAction {
  id: string;
  priority: DecisionPriority;
  module: string;
  title: string;
  description: string;
  action: string;
  actionLink: string;
}

export interface DecisionSystemRow {
  label: string;
  value: string;
  href: string;
  status: DecisionMetricTone;
}

export interface DecisionCapabilityRow {
  label: string;
  value: string;
  detail: string;
  status: DecisionMetricTone;
}

export interface DecisionStage {
  label: string;
  status: string;
  detail: string;
  tone: DecisionMetricTone;
}

export interface DecisionBriefing {
  summary: string;
  highlights: string[];
  recommendations: string[];
  mode?: "rules" | "ai";
}

export interface DecisionDashboardStats {
  knowledgeCompleteness: number;
  totalLeads: number;
  highIntentLeads: number;
  totalContents: number;
  pendingContents: number;
  pendingTasks: number;
  blockedTasks: number;
  socialConnectedCount: number;
  failedPosts: number;
  scheduledSoon: number;
  pendingReviewCandidates: number;
  qualifiedUnimported: number;
  plansInReview: number;
  profileExists: boolean;
  growthDraft: number;
  growthReady: number;
}

export interface DecisionTenantInfo {
  companyName?: string | null;
  socialConnectedCount: number;
  isPublishingSetupPending: boolean;
  workspaceName: string;
}

export interface DecisionCenterCorePayload {
  stats: DecisionDashboardStats;
  tenantInfo: DecisionTenantInfo;
  actions: DecisionAction[];
  stage: DecisionStage;
  capabilityRows: DecisionCapabilityRow[];
  metrics: DecisionMetricCard[];
  systemRows: DecisionSystemRow[];
  workbenchRows: DecisionSystemRow[];
  rulesBriefing: DecisionBriefing;
  generatedAt: string;
}

export interface DecisionCenterBriefingPayload {
  briefing: DecisionBriefing;
  generatedAt: string;
}

export interface DecisionCenterSnapshot {
  updatedLabel: string;
  heroTitle: string;
  heroDescription: string;
  stage: DecisionStage;
  summary: string;
  highlights: string[];
  recommendations: string[];
  metrics: DecisionMetricCard[];
  capabilityRows: DecisionCapabilityRow[];
  actions: DecisionAction[];
  systemRows: DecisionSystemRow[];
  workbenchRows: DecisionSystemRow[];
}
