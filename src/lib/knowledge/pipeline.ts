/**
 * 知识引擎流水线共享类型与静态步骤定义。
 *
 * 真实步骤状态由 Python `/api/kb/header-status` 统一返回，
 * 前端不再在本地重复计算。
 */

// ============================================
// 类型定义
// ============================================

export type StepStatus = 'DONE' | 'IN_PROGRESS' | 'BLOCKED';

export interface StepState {
  key: string;
  label: string;
  status: StepStatus;
  blocker?: string;
  href: string;
}

export interface PipelineCounts {
  // Assets
  assetsTotal: number;
  assetsProcessing: number;
  assetsParsed: number;      // status = 'active' 且有 chunks
  assetsFailed: number;
  // Evidence
  evidenceCount: number;
  // Company Profile
  companyProfileExists: boolean;
  companyProfileHasContent: boolean;
  // Personas & Guidelines
  personasCount: number;
  guidelinesCount: number;
  // Meta
  lastUpdatedAt: Date | null;
}

export interface PipelineRawCounts {
  assetsTotal: number;
  assetsWaiting: number;
  assetsQueuedOrProcessing: number;
  assetsParsedReady: number;
  assetsParseFailed: number;
  evidenceUntracked: number;
  evidenceExtracting: number;
  evidenceQueuedOrExtracting: number;
  evidenceReady: number;
  evidenceFailed: number;
  profileVersionHistoryCount: number;
  profileCurrentVersionExists: boolean;
  profileCurrentContentExists: boolean;
  profileIsAnalyzing: boolean;
}

export interface PipelineStatus {
  steps: StepState[];
  counts: PipelineCounts;
  rawCounts?: PipelineRawCounts;
  currentStep: number; // 1-4，当前应该关注的步骤
}

export const EVIDENCE_THRESHOLD = 3;

/** 步骤定义 */
const STEP_CONFIG = [
  { key: 'upload', label: '上传资料', href: '/customer/knowledge/assets' },
  { key: 'parse', label: '解析入库', href: '/customer/knowledge/assets' },
  { key: 'evidence', label: '抽取证据', href: '/customer/knowledge/evidence' },
  { key: 'profile', label: '生成企业档案', href: '/customer/knowledge/company' },
] as const;

// ============================================
// 导出步骤配置（供 Stepper 组件使用）
// ============================================

export const PIPELINE_STEPS = STEP_CONFIG;
