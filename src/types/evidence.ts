/**
 * 证据库类型（与 Python 后端 /api/kb/evidence 接口对齐）
 */

export type EvidenceTypeValue =
  | "claim"
  | "statistic"
  | "testimonial"
  | "case_study"
  | "certification";

export const EVIDENCE_TYPE_VALUES: EvidenceTypeValue[] = [
  "claim",
  "statistic",
  "testimonial",
  "case_study",
  "certification",
];

export const EVIDENCE_TYPE_LABELS: Record<EvidenceTypeValue, string> = {
  claim: "产品主张",
  statistic: "数据统计",
  testimonial: "客户证言",
  case_study: "案例研究",
  certification: "资质认证",
};

export interface EvidenceSourceLocator {
  kbDocumentId?: string;
  kbDocumentTitle?: string;
  kbChunkId?: string;
  page?: number | null;
  highlightText?: string;
  sourceType?: string;
  sourceUri?: string;
  [key: string]: unknown;
}

export interface EvidenceItem {
  id: string;
  title: string;
  content: string;
  type: EvidenceTypeValue;
  sourceLocator: EvidenceSourceLocator;
  chunkId: string | null;
  assetId: string | null;
  tags: string[];
  status: string;
  metadata: Record<string, unknown>;
  createdById: string;
  createdAt: string | null;
  updatedAt: string | null;
  kbDocumentId: string | null;
  kbDocumentTitle: string | null;
  kbDocumentFileName?: string | null;
}

export interface EvidenceListResponse {
  items: EvidenceItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  pendingExtractionCount?: number;
}

export interface EvidenceListFilters {
  type?: EvidenceTypeValue;
  documentId?: string;
  search?: string;
}

export type EvidenceExtractionStatus =
  | "untracked"
  | "queued"
  | "extracting"
  | "ready"
  | "failed";

export const EVIDENCE_STATUS_LABELS: Record<EvidenceExtractionStatus, string> = {
  untracked: "未提取",
  queued: "排队中",
  extracting: "提取中",
  ready: "已提取",
  failed: "提取失败",
};
