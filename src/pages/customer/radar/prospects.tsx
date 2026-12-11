"use client";
import { Link } from "react-router-dom";

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Building2,
  Loader2,
  RefreshCw,
  AlertCircle,
  X,
  ExternalLink,
  Globe,
  Phone,
  Mail,
  ChevronRight,
  Sparkles,
  MessageSquare,
  FileText,
  Copy,
  Check,
  Send,
  Users,
  Target,
  Star,
  Clock,
  Plus,
  Edit2,
  Trash2,
  Linkedin,
  Shield,
  TrendingUp,
  MessageCircle,
  PhoneCall,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ContentSearchBar } from '@/components/knowledge/content-search-bar';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { enrichRadarCandidate, getRadarCandidate, type RadarCandidate } from '@/lib/radar/python-client';
import {
  listOutreachProspectCompanies,
  type OutreachProspectCompanyData,
  type ProspectContactData,
  type ProspectContactSearchStatus,
  type CreateProspectContactInput,
  type ProspectEnrichmentItemResult,
  type ProspectDossierData,
  type ProspectDossierStatus,
  type ProspectDraftGenerationStatus,
  type ProspectDraftGenerationStatuses,
  type ProspectOutreachPackStatus,
  type OutreachRecordItem,
  type OutreachStats,
  type OutreachDraft,
  type LinkedInDraft,
  type WhatsAppDraft,
  OutreachApiError,
  getOutreachRecords,
  generateOutreachDraft,
  sendOutreachDraft,
  generateLinkedInDraft,
  generateWhatsAppDraft,
  getProspectContacts,
  getProspectContactSearchStatus,
  createProspectContact,
  updateProspectContact,
  deleteProspectContact,
  enrichProspectCompanyAction,
  enrichProspectCompaniesBatchAction,
  generateProspectDossier,
  getLatestProspectDossier,
  getProspectDossierStatus,
  getProspectDraftGenerationStatuses,
  getCurrentOutreachPack,
  getOutreachPackStatus,
  generateOutreachPack,
} from '@/lib/outreach/python-client';
import { getKnowledgeEvidence } from '@/lib/knowledge/python-client';
import { isDesktopShell } from '@/lib/runtime-mode';
import type { EvidenceItem } from '@/types/evidence';
import { toast } from 'sonner';

// ==================== 类型 ====================

interface OutreachPackContent {
  id?: string;
  timestamp?: string;
  emailDrafts?: Record<string, OutreachDraft>;
  linkedInDrafts?: Record<string, LinkedInDraft>;
  whatsappDrafts?: Record<string, WhatsAppDraft>;
  outreachPack: {
    forPersona: string;
    forTier: string;
    openings: Array<{ text: string; evidenceIds: string[] }>;
    emails: Array<{ subject: string; body: string; evidenceIds: string[] }>;
    whatsapps: Array<{ text: string; evidenceIds: string[] }>;
    playbook: Array<{
      replyType: string;
      goal: string;
      responseTemplate: string;
      nextStepTasks: string[];
      evidenceIds: string[];
    }>;
    evidenceMap: Array<{ label: string; evidenceId: string; why: string }>;
    warnings: string[];
  };
}

interface PendingEmailSend {
  id: string;
  subject: string;
  body: string;
  toEmail: string;
  toName: string;
  prospectCompanyId: string;
}

type OutreachContactChannel = 'email' | 'whatsapp' | 'linkedin';

type DraftGenerationStatusMap = {
  email: ProspectDraftGenerationStatus | null;
  linkedin: ProspectDraftGenerationStatus | null;
  whatsapp: ProspectDraftGenerationStatus | null;
};

function createEmptyDraftGenerationStatuses(): DraftGenerationStatusMap {
  return {
    email: null,
    linkedin: null,
    whatsapp: null,
  };
}

function normalizeDraftGenerationStatuses(
  statuses: ProspectDraftGenerationStatuses | null | undefined,
): DraftGenerationStatusMap {
  if (!statuses) {
    return createEmptyDraftGenerationStatuses();
  }

  return {
    email: statuses.email ?? null,
    linkedin: statuses.linkedin ?? null,
    whatsapp: statuses.whatsapp ?? null,
  };
}

type ProspectCompanyView = Omit<OutreachProspectCompanyData, 'matchReasons' | 'outreachArtifacts'> & {
  matchReasons: string[] | null;
};

type ProspectCompanyLike = Omit<OutreachProspectCompanyData, 'outreachArtifacts'> & {
  matchReasons: OutreachProspectCompanyData['matchReasons'] | string[] | null;
};

interface BatchEnrichmentState {
  isRunning: boolean;
  processed: number;
  total: number;
  currentLabel: string | null;
  results: ProspectEnrichmentItemResult[];
  summary: {
    total: number;
    succeeded: number;
    failed: number;
    contactsFound: number;
    contactsCreated: number;
  } | null;
}

function toComparableIsoTimestamp(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  return null;
}

function hasDossierArtifactExpectation(status: ProspectDossierStatus | null): boolean {
  return Boolean(status?.createdAt);
}

function doesDossierDataMatchStatus(data: ProspectDossierData | null, status: ProspectDossierStatus | null): boolean {
  if (!hasDossierArtifactExpectation(status)) {
    return true;
  }

  if (!data) {
    return false;
  }

  const expectedCreatedAt = toComparableIsoTimestamp(status?.createdAt);
  const actualCreatedAt = toComparableIsoTimestamp(data.createdAt);
  if (expectedCreatedAt && actualCreatedAt && expectedCreatedAt !== actualCreatedAt) {
    return false;
  }

  return true;
}

function hasOutreachArtifactExpectation(status: ProspectOutreachPackStatus | null): boolean {
  return Boolean(status?.packId || status?.updatedAt);
}

function doesOutreachPackMatchStatus(pack: OutreachPackContent | null, status: ProspectOutreachPackStatus | null): boolean {
  if (!hasOutreachArtifactExpectation(status)) {
    return true;
  }

  if (!pack) {
    return false;
  }

  if (status?.packId && pack.id && pack.id !== status.packId) {
    return false;
  }

  const expectedUpdatedAt = toComparableIsoTimestamp(status?.updatedAt);
  const actualUpdatedAt = toComparableIsoTimestamp(pack.timestamp);
  if (expectedUpdatedAt && actualUpdatedAt) {
    const expectedTime = new Date(expectedUpdatedAt).getTime();
    const actualTime = new Date(actualUpdatedAt).getTime();
    if (!Number.isNaN(expectedTime) && !Number.isNaN(actualTime) && actualTime < expectedTime) {
      return false;
    }
  }

  return true;
}

function hasContactArtifactExpectation(company: ProspectCompanyView | null, status: ProspectContactSearchStatus | null): boolean {
  return Boolean(
    (company?._count?.contacts ?? 0) > 0
    || (status?.personCount ?? 0) > 0
    || (status?.createdCount ?? 0) > 0
    || (status?.updatedCount ?? 0) > 0
  );
}

function doesContactsMatchStatus(
  contacts: ProspectContactData[],
  company: ProspectCompanyView | null,
  status: ProspectContactSearchStatus | null,
): boolean {
  if (!hasContactArtifactExpectation(company, status)) {
    return true;
  }

  const expectedMinimumCount = Math.max(
    company?._count?.contacts ?? 0,
    status?.createdCount ?? 0,
    status?.updatedCount ?? 0,
  );

  if (expectedMinimumCount > 0 && contacts.length < expectedMinimumCount) {
    return false;
  }

  if ((status?.personCount ?? 0) > 0 && contacts.length === 0) {
    return false;
  }

  return true;
}

const LINKEDIN_DRAFT_TIMEOUT_MS = 300_000;
const LIST_REFRESH_MIN_DURATION_MS = 350;
const MAILTO_BODY_HINT = '点击邮件内容右上角的“复制内容”按钮复制邮件正文，然后在此处粘贴并覆盖';

const PROSPECT_STATUS_OPTIONS = [
  { value: 'all', label: '全部跟进' },
  { value: 'new', label: '新跟进' },
  { value: 'contacted', label: '已联系' },
  { value: 'qualified', label: '已回应' },
  { value: 'lost', label: '已流失' },
] as const;

const PROSPECT_TIER_FILTER_OPTIONS = [
  { value: 'all', label: '全部Tier' },
  { value: 'A', label: 'Tier A' },
  { value: 'B', label: 'Tier B' },
  { value: 'C', label: 'Tier C' },
] as const;

const PROSPECT_TIER_FILTER_STYLES = {
  all: { dotClassName: 'bg-[#D4AF37]', countClassName: 'text-[#9A7A1C]' },
  A: { dotClassName: 'bg-emerald-400', countClassName: 'text-emerald-700' },
  B: { dotClassName: 'bg-amber-400', countClassName: 'text-amber-700' },
  C: { dotClassName: 'bg-slate-400', countClassName: 'text-slate-600' },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((entry): entry is string => typeof entry === 'string');
}

function getEvidenceSourceLabel(item: EvidenceItem | null): string {
  if (!item) {
    return '-';
  }

  return (
    item.kbDocumentFileName ||
    item.kbDocumentTitle ||
    (typeof item.sourceLocator?.sourceUri === 'string' ? item.sourceLocator.sourceUri : '') ||
    (typeof item.sourceLocator?.kbDocumentTitle === 'string' ? item.sourceLocator.kbDocumentTitle : '') ||
    '未知来源'
  );
}

function normalizeReplyType(value: string): string {
  const replyTypeMap: Record<string, string> = {
    positiveResponse: 'interested',
    neutralResponse: 'need_info',
    negativeResponse: 'not_relevant',
    noResponse: 'unsubscribe',
  };

  return replyTypeMap[value] ?? value;
}

function normalizeTierValue(...values: unknown[]): 'A' | 'B' | 'C' {
  for (const value of values) {
    if (value === 'A' || value === 'B' || value === 'C') {
      return value;
    }
  }

  return 'B';
}

function contactSupportsChannel(contact: ProspectContactData, channel: OutreachContactChannel): boolean {
  if (channel === 'email') {
    return Boolean(contact.email);
  }

  if (channel === 'whatsapp') {
    return Boolean(contact.phone);
  }

  if (channel === 'linkedin') {
    return Boolean(contact.linkedInUrl);
  }

  return false;
}

function buildCompanyChannelContacts(
  company: ProspectCompanyView,
  candidate: RadarCandidate | null,
  channel: 'email' | 'whatsapp',
): ProspectContactData[] {
  const rawValues = channel === 'email' ? candidate?.emails ?? [] : candidate?.phones ?? [];
  const normalizedValues = Array.from(new Set(
    rawValues
      .map((value) => channel === 'email' ? String(value || '').trim().toLowerCase() : String(value || '').trim())
      .filter(Boolean)
  ));

  return normalizedValues.map((value) => ({
    id: `company-${channel}-${company.id}-${value}`,
    companyId: company.id,
    name: company.name,
    email: channel === 'email' ? value : null,
    phone: channel === 'whatsapp' ? value : null,
    role: null,
    department: null,
    seniority: null,
    linkedInUrl: null,
    sourceCandidateId: candidate?.id ?? company.sourceCandidateId ?? null,
    sourceUrl: candidate?.sourceUrl ?? company.sourceUrl ?? null,
    status: 'active',
    notes: null,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
    deletedAt: null,
  }));
}

function dedupeDisplayValues(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const normalizedValues: string[] = [];

  values.forEach((value) => {
    const normalized = String(value || '').trim();
    if (!normalized) {
      return;
    }

    const dedupeKey = normalized.toLowerCase();
    if (seen.has(dedupeKey)) {
      return;
    }

    seen.add(dedupeKey);
    normalizedValues.push(normalized);
  });

  return normalizedValues;
}

function isCompanyChannelContact(contact: ProspectContactData | null): boolean {
  return Boolean(contact?.id && /^company-(email|whatsapp)-/.test(contact.id));
}

function getOutreachContactLabel(
  contact: ProspectContactData,
  channel: 'email' | 'whatsapp',
): string {
  const value = channel === 'email' ? contact.email : contact.phone;
  const prefix = channel === 'email' ? '公司邮箱' : '公司电话';

  if (isCompanyChannelContact(contact)) {
    return value ? `${prefix} · ${value}` : prefix;
  }

  if (channel === 'email') {
    return contact.role ? `${contact.name} · ${contact.email}` : (contact.email ?? contact.name);
  }

  return contact.role ? `${contact.name} · ${contact.phone}` : (contact.phone ?? contact.name);
}

function getOutreachContactTitle(contact: ProspectContactData, channel: 'email' | 'whatsapp'): string {
  if (isCompanyChannelContact(contact)) {
    return channel === 'email' ? '公司邮箱' : '公司电话';
  }

  return contact.name;
}

function toIsoTimestamp(value: unknown, fallback = new Date()): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  return fallback.toISOString();
}

function normalizeOutreachPackContent(
  value: unknown,
  options?: { id?: string; timestamp?: string }
): OutreachPackContent | null {
  if (!isRecord(value)) {
    return null;
  }

  const outer = value;
  const outreachPackSource = isRecord(outer.outreachPack)
    ? outer.outreachPack
    : isRecord(outer.outreachPackage)
      ? outer.outreachPackage
      : outer;

  const openings = Array.isArray(outreachPackSource.openings)
    ? outreachPackSource.openings.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.text !== 'string') {
          return [];
        }
        return [{ text: entry.text, evidenceIds: toStringArray(entry.evidenceIds) }];
      })
    : Array.isArray(outreachPackSource.openingLines)
      ? outreachPackSource.openingLines.flatMap((entry) => {
          if (typeof entry !== 'string') {
            return [];
          }
          return [{ text: entry, evidenceIds: [] }];
        })
      : [];

  const emails = Array.isArray(outreachPackSource.emails)
    ? outreachPackSource.emails.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.subject !== 'string' || typeof entry.body !== 'string') {
          return [];
        }
        return [{
          subject: entry.subject,
          body: entry.body,
          evidenceIds: toStringArray(entry.evidenceIds),
        }];
      })
    : [];

  const whatsapps = Array.isArray(outreachPackSource.whatsapps)
    ? outreachPackSource.whatsapps.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.text !== 'string') {
          return [];
        }
        return [{ text: entry.text, evidenceIds: toStringArray(entry.evidenceIds) }];
      })
    : Array.isArray(outreachPackSource.whatsAppMessages)
      ? outreachPackSource.whatsAppMessages.flatMap((entry) => {
          if (typeof entry !== 'string') {
            return [];
          }
          return [{ text: entry, evidenceIds: [] }];
        })
    : [];

  const playbook = Array.isArray(outreachPackSource.playbook)
    ? outreachPackSource.playbook.flatMap((entry) => {
        if (
          !isRecord(entry) ||
          typeof entry.replyType !== 'string' ||
          typeof entry.goal !== 'string' ||
          typeof entry.responseTemplate !== 'string'
        ) {
          return [];
        }
        return [{
          replyType: entry.replyType,
          goal: entry.goal,
          responseTemplate: entry.responseTemplate,
          nextStepTasks: toStringArray(entry.nextStepTasks),
          evidenceIds: toStringArray(entry.evidenceIds),
        }];
      })
    : isRecord(outreachPackSource.followUpPlaybook)
      ? Object.entries(outreachPackSource.followUpPlaybook).flatMap(([replyType, template]) => {
          if (!isRecord(template)) {
            return [];
          }
          const emailTemplate = typeof template.email === 'string' ? template.email : '';
          const whatsappTemplate = typeof template.whatsApp === 'string' ? template.whatsApp : '';
          const responseTemplate = [emailTemplate, whatsappTemplate].filter(Boolean).join('\n\nWhatsApp:\n');
          if (!responseTemplate) {
            return [];
          }
          return [{
            replyType: normalizeReplyType(replyType),
            goal: `Handle ${replyType} replies`,
            responseTemplate,
            nextStepTasks: [],
            evidenceIds: [],
          }];
        })
    : [];

  const evidenceMap = Array.isArray(outreachPackSource.evidenceMap)
    ? outreachPackSource.evidenceMap.flatMap((entry) => {
        if (
          !isRecord(entry) ||
          typeof entry.label !== 'string' ||
          typeof entry.evidenceId !== 'string' ||
          typeof entry.why !== 'string'
        ) {
          return [];
        }
        return [{ label: entry.label, evidenceId: entry.evidenceId, why: entry.why }];
      })
    : [];

  const warnings = toStringArray(outreachPackSource.warnings);
  const emailDrafts = Object.fromEntries(
    Object.entries(isRecord(outer.emailDrafts) ? outer.emailDrafts : {}).flatMap(([key, draft]) => {
      if (!isRecord(draft) || typeof key !== 'string') {
        return [];
      }

      const subject = typeof draft.subject === 'string' ? draft.subject.trim() : '';
      const body = typeof draft.body === 'string' ? draft.body.trim() : '';
      if (!subject || !body) {
        return [];
      }

      return [[key, {
        subject,
        body,
        toEmail: typeof draft.toEmail === 'string' ? draft.toEmail : '',
        toName: typeof draft.toName === 'string' ? draft.toName : '',
        candidateId: typeof draft.candidateId === 'string' ? draft.candidateId : undefined,
        prospectCompanyId: typeof draft.prospectCompanyId === 'string' ? draft.prospectCompanyId : undefined,
      } satisfies OutreachDraft]];
    })
  );
  const linkedInDrafts = Object.fromEntries(
    Object.entries(isRecord(outer.linkedInDrafts) ? outer.linkedInDrafts : {}).flatMap(([key, draft]) => {
      if (!isRecord(draft) || typeof key !== 'string') {
        return [];
      }

      const message = typeof draft.message === 'string' ? draft.message.trim() : '';
      if (!message) {
        return [];
      }

      return [[key, {
        message,
        candidateId: typeof draft.candidateId === 'string' ? draft.candidateId : undefined,
        prospectCompanyId: typeof draft.prospectCompanyId === 'string' ? draft.prospectCompanyId : undefined,
        linkedInUrl: typeof draft.linkedInUrl === 'string' ? draft.linkedInUrl : '',
        toName: typeof draft.toName === 'string' ? draft.toName : '',
      } satisfies LinkedInDraft]];
    })
  );
  const whatsappDrafts = Object.fromEntries(
    Object.entries(isRecord(outer.whatsappDrafts) ? outer.whatsappDrafts : {}).flatMap(([key, draft]) => {
      if (!isRecord(draft) || typeof key !== 'string') {
        return [];
      }

      const message = typeof draft.message === 'string' ? draft.message.trim() : '';
      if (!message) {
        return [];
      }

      return [[key, {
        message,
        candidateId: typeof draft.candidateId === 'string' ? draft.candidateId : undefined,
        prospectCompanyId: typeof draft.prospectCompanyId === 'string' ? draft.prospectCompanyId : undefined,
        phone: typeof draft.phone === 'string' ? draft.phone : '',
        toName: typeof draft.toName === 'string' ? draft.toName : '',
      } satisfies WhatsAppDraft]];
    })
  );
  const forPersona =
    typeof outreachPackSource.forPersona === 'string'
      ? outreachPackSource.forPersona
      : typeof outer.forPersona === 'string'
        ? outer.forPersona
        : '';
  const forTier = normalizeTierValue(outreachPackSource.forTier, outer.forTier, outer.tier);

  const hasRenderableContent =
    Boolean(forPersona) ||
    openings.length > 0 ||
    emails.length > 0 ||
    whatsapps.length > 0 ||
    playbook.length > 0 ||
    evidenceMap.length > 0 ||
    warnings.length > 0 ||
    Object.keys(emailDrafts).length > 0 ||
    Object.keys(linkedInDrafts).length > 0 ||
    Object.keys(whatsappDrafts).length > 0;

  if (!hasRenderableContent) {
    return null;
  }

  return {
    id:
      typeof outer.id === 'string'
        ? outer.id
        : options?.id,
    timestamp:
      typeof outer.timestamp === 'string'
        ? outer.timestamp
        : options?.timestamp,
    emailDrafts,
    linkedInDrafts,
    whatsappDrafts,
    outreachPack: {
      forPersona,
      forTier,
      openings,
      emails,
      whatsapps,
      playbook,
      evidenceMap,
      warnings,
    },
  };
}

function normalizeMatchReasons(value: OutreachProspectCompanyData['matchReasons']): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const reasons = value.filter((entry): entry is string => typeof entry === 'string');
  return reasons.length > 0 ? reasons : null;
}

function getLinkedInDraftStorageKey(contact: ProspectContactData | null): string | null {
  if (!contact) {
    return null;
  }

  return contact.id || contact.linkedInUrl || null;
}

function getEmailDraftStorageKeys(contact: ProspectContactData | null): string[] {
  if (!contact) {
    return [];
  }

  return Array.from(new Set([
    String(contact.email || '').trim().toLowerCase(),
    String(contact.id || '').trim(),
  ].filter(Boolean)));
}

function getPersistedEmailDraft(
  pack: OutreachPackContent | null,
  contact: ProspectContactData | null
): OutreachDraft | null {
  const keys = getEmailDraftStorageKeys(contact);
  if (keys.length === 0 || !pack?.emailDrafts) {
    return null;
  }

  for (const key of keys) {
    const draft = pack.emailDrafts[key];
    if (draft) {
      return draft;
    }
  }

  const normalizedEmail = String(contact?.email || '').trim().toLowerCase();
  if (normalizedEmail) {
    const fallbackDraft = Object.values(pack.emailDrafts).find(
      (draft) => String(draft.toEmail || '').trim().toLowerCase() === normalizedEmail
    );
    if (fallbackDraft) {
      return fallbackDraft;
    }
  }

  return null;
}

function upsertEmailDraftInPack(
  pack: OutreachPackContent | null,
  contact: ProspectContactData | null,
  draft: OutreachDraft
): OutreachPackContent | null {
  const keys = getEmailDraftStorageKeys(contact);
  if (!pack || keys.length === 0) {
    return pack;
  }

  const nextEmailDrafts = { ...(pack.emailDrafts ?? {}) };
  keys.forEach((key) => {
    nextEmailDrafts[key] = draft;
  });

  return {
    ...pack,
    emailDrafts: nextEmailDrafts,
  };
}

function getPersistedLinkedInDraft(
  pack: OutreachPackContent | null,
  contact: ProspectContactData | null
): LinkedInDraft | null {
  const key = getLinkedInDraftStorageKey(contact);
  if (!key || !pack?.linkedInDrafts) {
    return null;
  }

  return pack.linkedInDrafts[key] ?? null;
}

function upsertLinkedInDraftInPack(
  pack: OutreachPackContent | null,
  contact: ProspectContactData | null,
  draft: LinkedInDraft
): OutreachPackContent | null {
  const key = getLinkedInDraftStorageKey(contact);
  if (!pack || !key) {
    return pack;
  }

  return {
    ...pack,
    linkedInDrafts: {
      ...(pack.linkedInDrafts ?? {}),
      [key]: draft,
    },
  };
}

function getWhatsappDraftStorageKeys(contact: ProspectContactData | null): string[] {
  if (!contact) {
    return [];
  }

  return Array.from(new Set([
    String(contact.phone || '').trim(),
    String(contact.id || '').trim(),
  ].filter(Boolean)));
}

function getPersistedWhatsappDraft(
  pack: OutreachPackContent | null,
  contact: ProspectContactData | null
): WhatsAppDraft | null {
  const keys = getWhatsappDraftStorageKeys(contact);
  if (keys.length === 0 || !pack?.whatsappDrafts) {
    return null;
  }

  for (const key of keys) {
    const draft = pack.whatsappDrafts[key];
    if (draft) {
      return draft;
    }
  }

  const normalizedPhone = String(contact?.phone || '').trim();
  if (normalizedPhone) {
    const fallbackDraft = Object.values(pack.whatsappDrafts).find(
      (draft) => String(draft.phone || '').trim() === normalizedPhone
    );
    if (fallbackDraft) {
      return fallbackDraft;
    }
  }

  return null;
}

function upsertWhatsappDraftInPack(
  pack: OutreachPackContent | null,
  contact: ProspectContactData | null,
  draft: WhatsAppDraft
): OutreachPackContent | null {
  const keys = getWhatsappDraftStorageKeys(contact);
  if (!pack || keys.length === 0) {
    return pack;
  }

  const nextWhatsappDrafts = { ...(pack.whatsappDrafts ?? {}) };
  keys.forEach((key) => {
    nextWhatsappDrafts[key] = draft;
  });

  return {
    ...pack,
    whatsappDrafts: nextWhatsappDrafts,
  };
}

function normalizeProspectCompany(company: ProspectCompanyLike): ProspectCompanyView {
  return {
    ...company,
    matchReasons: normalizeMatchReasons(company.matchReasons),
  };
}

function applyProspectCompanyDossierStatus(company: ProspectCompanyView, dossierStatus: ProspectDossierStatus): ProspectCompanyView {
  return normalizeProspectCompany({
    ...company,
    dossierStatus,
  });
}

function applyProspectCompanyLatestDossierAt(
  company: ProspectCompanyView,
  latestDossierAt: string | null | undefined
): ProspectCompanyView {
  return normalizeProspectCompany({
    ...company,
    latestDossierAt: latestDossierAt || null,
  });
}

function decorateOutreachPack(
  value: unknown,
  options?: { id?: string; timestamp?: string }
): OutreachPackContent | null {
  return normalizeOutreachPackContent(value, options);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);

    promise
      .then((value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timeoutId);
        reject(error);
      });
  });
}

function normalizeSearchKeyword(value: string) {
  return value.trim().toLowerCase();
}

function formatProspectStatus(status: string | null) {
  switch (status) {
    case 'qualified':
      return '已回应';
    case 'contacted':
      return '已联系';
    case 'lost':
      return '已流失';
    case 'converted':
      return '已转化';
    case 'new':
    default:
      return '新跟进';
  }
}

function getProspectStatusBadgeClasses(status: string | null, emphasis: 'default' | 'strong' = 'default') {
  switch (status) {
    case 'qualified':
      return emphasis === 'strong'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
        : 'border-emerald-100 bg-emerald-50/80 text-emerald-700';
    case 'contacted':
      return emphasis === 'strong'
        ? 'border-amber-200 bg-amber-50 text-amber-700'
        : 'border-amber-100 bg-amber-50/80 text-amber-700';
    case 'lost':
      return emphasis === 'strong'
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : 'border-rose-100 bg-rose-50/80 text-rose-700';
    case 'converted':
      return emphasis === 'strong'
        ? 'border-violet-200 bg-violet-50 text-violet-700'
        : 'border-violet-100 bg-violet-50/80 text-violet-700';
    case 'new':
    default:
      return emphasis === 'strong'
        ? 'border-sky-200 bg-sky-50 text-sky-700'
        : 'border-sky-100 bg-sky-50/80 text-sky-700';
  }
}

function getProspectTierBadgeClasses(tier: string | null) {
  switch (tier) {
    case 'A':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'B':
      return 'border-orange-200 bg-orange-50 text-orange-700';
    case 'C':
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700';
  }
}

function formatProspectTaskCompletedAt(value: string | null | undefined): string {
  if (!value) {
    return '未开始';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '未开始';
  }

  return parsed.toLocaleString('zh-CN');
}

function getProspectContactCompletedAt(company: ProspectCompanyView): string | null {
  return company.lastEnrichedAt || null;
}

function getProspectDossierCompletedAt(company: ProspectCompanyView): string | null {
  return company.latestDossierAt || null;
}

function formatProspectTaskState(
  stage: OutreachProspectCompanyData['contactSearchStage'] | OutreachProspectCompanyData['dossierStage'],
  completedAt: string | null | undefined
): string {
  switch (stage) {
    case 'queued':
      return '排队中';
    case 'running':
      return '进行中';
    case 'failed':
      return '失败';
    case 'completed': {
      const formatted = formatProspectTaskCompletedAt(completedAt);
      return formatted === '未开始' ? '已完成' : formatted;
    }
    case 'pending':
    default:
      return '未开始';
  }
}

function getProspectTaskStateTextClasses(
  stage: OutreachProspectCompanyData['contactSearchStage'] | OutreachProspectCompanyData['dossierStage']
): string {
  switch (stage) {
    case 'queued':
    case 'running':
      return 'text-[#9A7A1C]';
    case 'failed':
      return 'text-rose-600';
    case 'completed':
      return 'text-[#0B1B2B]';
    case 'pending':
    default:
      return 'text-slate-500';
  }
}

function compactText(value: string | null | undefined, maxLength = 120) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function normalizeProspectIntelligenceText(value: string | null | undefined) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  if (!normalized || normalized === '数据待补充') {
    return null;
  }
  return normalized;
}

function renderProspectIntelEmptyState() {
  return <div className="mt-2 leading-6 text-slate-500">暂无数据</div>;
}

function summarizeDossierBlockingMessage(errorCode: string | null | undefined, message: string | null | undefined) {
  const normalized = String(message || '');

  if (normalized.includes('Too Many Requests') || normalized.includes('HTTP 429')) {
    if (errorCode === 'CANDIDATE_INTELLIGENCE_REQUIRED') {
      return '搜索服务当前被限流，公司联系方式抓取不完整，请稍后重新获取情报。';
    }
  }

  if (errorCode === 'CANDIDATE_INTELLIGENCE_REQUIRED') {
    return '当前公司情报还不完整，请稍后重新获取情报。';
  }
  if (errorCode === 'CANDIDATE_ACTIVITY_REQUIRED') {
    return '当前公司尚未生成活跃度，请重新获取情报后再试。';
  }
  if (errorCode === 'CANDIDATE_CONTEXT_REQUIRED') {
    return '当前公司缺少候选上下文数据，请先回到候选池重新获取情报。';
  }

  return compactText(normalized, 120) || '请先回到候选池，对该公司执行“获取情报”后再生成背调简报';
}

function isInlineOnlyDossierError(errorCode: string | null | undefined) {
  return errorCode === 'CONTACT_SEARCH_REQUIRED'
    || errorCode === 'CANDIDATE_INTELLIGENCE_REQUIRED'
    || errorCode === 'CANDIDATE_ACTIVITY_REQUIRED'
    || errorCode === 'CANDIDATE_CONTEXT_REQUIRED';
}

function summarizeBatchResults(results: ProspectEnrichmentItemResult[]) {
  return {
    total: results.length,
    succeeded: results.filter((item) => item.success).length,
    failed: results.filter((item) => !item.success).length,
    contactsFound: results.reduce((sum, item) => sum + item.personCount, 0),
    contactsCreated: results.reduce((sum, item) => sum + (item.createdCount ?? 0), 0),
  };
}

export default function RadarProspectsPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [companies, setCompanies] = useState<ProspectCompanyView[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedCompany, setSelectedCompany] = useState<ProspectCompanyView | null>(null);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<Set<string>>(new Set());
  const [batchEnrichment, setBatchEnrichment] = useState<BatchEnrichmentState>({
    isRunning: false,
    processed: 0,
    total: 0,
    currentLabel: null,
    results: [],
    summary: null,
  });
  
  // Outreach Pack state
  const [outreachStatus, setOutreachStatus] = useState<ProspectOutreachPackStatus | null>(null);
  const [outreachPack, setOutreachPack] = useState<OutreachPackContent | null>(null);
  const [activeTab, setActiveTab] = useState<'info' | 'contacts' | 'outreach' | 'dossier'>('info');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 联系人 state
  const [contacts, setContacts] = useState<ProspectContactData[]>([]);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [contactsLoadedCompanyId, setContactsLoadedCompanyId] = useState<string | null>(null);
  const [manualEnrichPendingCompanyId, setManualEnrichPendingCompanyId] = useState<string | null>(null);
  const [desktopMode, setDesktopMode] = useState<boolean | null>(null);
  const [overwriteContactsOnSearch, setOverwriteContactsOnSearch] = useState(false);
  const [showContactForm, setShowContactForm] = useState(false);
  const [editingContact, setEditingContact] = useState<ProspectContactData | null>(null);
  const [contactForm, setContactForm] = useState<Partial<CreateProspectContactInput>>({});

  // 背调简报 state
  const [dossierData, setDossierData] = useState<ProspectDossierData | null>(null);
  const [dossierStatus, setDossierStatus] = useState<ProspectDossierStatus | null>(null);
  const [isGeneratingDossier, setIsGeneratingDossier] = useState(false);
  const [isLoadingDossierWorkspace, setIsLoadingDossierWorkspace] = useState(false);
  const [dossierLoadedCompanyId, setDossierLoadedCompanyId] = useState<string | null>(null);
  const [isTriggeringCandidateEnrich, setIsTriggeringCandidateEnrich] = useState(false);
  const [isLoadingOutreachWorkspace, setIsLoadingOutreachWorkspace] = useState(false);
  const [outreachLoadedCompanyId, setOutreachLoadedCompanyId] = useState<string | null>(null);
  const dossierBlockingSummary = summarizeDossierBlockingMessage(dossierStatus?.errorCode, dossierStatus?.error);
  
  // 筛选条件
  const [filters, setFilters] = useState({
    status: '',
    tier: '',
    search: '',
    includeExcludedImported: false,
  });
  // 外联记录看板（P4）
  const [outreachRecords, setOutreachRecords] = useState<OutreachRecordItem[]>([]);
  const [outreachStats, setOutreachStats] = useState<OutreachStats | null>(null);
  const [outreachView, setOutreachView] = useState<'companies' | 'outreach'>('companies');
  const [outreachFilter, setOutreachFilter] = useState<'all' | 'noResponse' | 'replied' | 'pending'>('all');
  // 行内跟进草稿：key = recordId
  const [expandedRecord, setExpandedRecord] = useState<string | null>(null);
  const [isFollowingUp, setIsFollowingUp] = useState<string | null>(null);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, OutreachDraft>>({});

  const [enrichResult, setEnrichResult] = useState<{ count?: number; createdCount?: number; error?: string } | null>(null);

  // v2.0: LinkedIn DM 草稿（从候选池迁移）
  const [emailDraft, setEmailDraft] = useState<OutreachDraft | null>(null);
  const [isGeneratingEmail, setIsGeneratingEmail] = useState(false);
  const [emailGeneratingCompanyId, setEmailGeneratingCompanyId] = useState<string | null>(null);
  const [draftGenerationStatuses, setDraftGenerationStatuses] = useState<DraftGenerationStatusMap>(createEmptyDraftGenerationStatuses);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [linkedInDraft, setLinkedInDraft] = useState<LinkedInDraft | null>(null);
  const [isGeneratingLinkedIn, setIsGeneratingLinkedIn] = useState(false);
  const [linkedInGeneratingCompanyId, setLinkedInGeneratingCompanyId] = useState<string | null>(null);
  const [linkedInError, setLinkedInError] = useState<string | null>(null);
  const [whatsappDraft, setWhatsappDraft] = useState<WhatsAppDraft | null>(null);
  const [isGeneratingWhatsapp, setIsGeneratingWhatsapp] = useState(false);
  const [whatsappGeneratingCompanyId, setWhatsappGeneratingCompanyId] = useState<string | null>(null);
  const [whatsappError, setWhatsappError] = useState<string | null>(null);
  const [sourceCandidate, setSourceCandidate] = useState<RadarCandidate | null>(null);
  const emailRequestIdRef = useRef(0);
  const linkedInRequestIdRef = useRef(0);
  const whatsappRequestIdRef = useRef(0);
  const selectedCompanyIdRef = useRef<string | null>(null);
  const contactLoadRequestIdRef = useRef(0);
  const listLoadRequestIdRef = useRef(0);

  // v2.0: 邮件发送状态
  const [isSendingEmail, setIsSendingEmail] = useState<string | null>(null);
  const [emailSentId, setEmailSentId] = useState<string | null>(null);
  const [selectedOutreachContactId, setSelectedOutreachContactId] = useState<string | null>(null);
  const [pendingEmailSend, setPendingEmailSend] = useState<PendingEmailSend | null>(null);
  const [evidenceCache, setEvidenceCache] = useState<Record<string, EvidenceItem>>({});
  const [activeEvidenceId, setActiveEvidenceId] = useState<string | null>(null);
  const [isLoadingEvidence, setIsLoadingEvidence] = useState(false);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const selectedCompanyId = selectedCompany?.id ?? null;
  const isDossierContentStale = !doesDossierDataMatchStatus(dossierData, dossierStatus);
  const isOutreachContentStale = !doesOutreachPackMatchStatus(outreachPack, outreachStatus);
  const isContactContentStale = !doesContactsMatchStatus(contacts, selectedCompany, selectedCompany?.contactSearchStatus ?? null);
  const emailDraftStatus = draftGenerationStatuses.email;
  const linkedInDraftStatus = draftGenerationStatuses.linkedin;
  const whatsappDraftStatus = draftGenerationStatuses.whatsapp;
  const isGeneratingSelectedCompanyEmail = Boolean(
    (isGeneratingEmail && emailGeneratingCompanyId === selectedCompanyId)
    || (emailDraftStatus?.isRunning && emailDraftStatus.companyId === selectedCompanyId)
  );
  const isGeneratingSelectedCompanyLinkedIn = Boolean(
    (isGeneratingLinkedIn && linkedInGeneratingCompanyId === selectedCompanyId)
    || (linkedInDraftStatus?.isRunning && linkedInDraftStatus.companyId === selectedCompanyId)
  );
  const companyIntelligenceEmails = useMemo(
    () => dedupeDisplayValues([...(sourceCandidate?.emails ?? []), selectedCompany?.email]),
    [sourceCandidate?.emails, selectedCompany?.email]
  );
  const companyIntelligencePhones = useMemo(
    () => dedupeDisplayValues([...(sourceCandidate?.phones ?? []), selectedCompany?.phone]),
    [sourceCandidate?.phones, selectedCompany?.phone]
  );
  const companyOpportunityItems = useMemo(
    () => (Array.isArray(sourceCandidate?.opportunities)
      ? sourceCandidate.opportunities.filter((item) => item && String(item.title || '').trim())
      : []),
    [sourceCandidate?.opportunities]
  );
  const companyFundingSummary = normalizeProspectIntelligenceText(sourceCandidate?.intelligence?.fundingSummary);
  const companyNewsSummary = normalizeProspectIntelligenceText(sourceCandidate?.intelligence?.newsSummary);
  const companyCompetitorsSummary = normalizeProspectIntelligenceText(sourceCandidate?.intelligence?.competitorsSummary);
  const hasCompanyIntelligence = Boolean(sourceCandidate?.lastEnrichedAt);
  const isGeneratingSelectedCompanyWhatsapp = Boolean(
    (isGeneratingWhatsapp && whatsappGeneratingCompanyId === selectedCompanyId)
    || (whatsappDraftStatus?.isRunning && whatsappDraftStatus.companyId === selectedCompanyId)
  );
  const isGeneratingOutreach = Boolean(outreachStatus?.isRunning);
  const isEnriching = Boolean(selectedCompany?.contactSearchStatus?.isRunning || selectedCompany?.contactSearchStatus?.isQueued);
  const isManualEnrichingUi = Boolean(isEnriching || (selectedCompanyId && manualEnrichPendingCompanyId === selectedCompanyId));
  const isContactQueued = Boolean(selectedCompany?.contactSearchStatus?.isQueued);
  const isDossierQueued = Boolean(dossierStatus?.isQueued);
  const showOverwriteContactsSwitch = desktopMode === false;
  const selectedCompanyContactCount = contacts.length > 0 ? contacts.length : (selectedCompany?._count?.contacts ?? 0);
  const selectedMatchReasons = selectedCompany?.matchReasons ?? [];
  useEffect(() => {
    setDesktopMode(isDesktopShell());
  }, []);

  useEffect(() => {
    if (!selectedCompany?.sourceCandidateId) {
      setSourceCandidate(null);
      return;
    }

    let cancelled = false;
    void getRadarCandidate(selectedCompany.sourceCandidateId)
      .then((candidate) => {
        if (!cancelled) {
          setSourceCandidate(candidate);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSourceCandidate(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCompany?.sourceCandidateId]);

  const selectedOutreachContact = useMemo(
    () => contacts.find((contact) => contact.id === selectedOutreachContactId) ?? null,
    [contacts, selectedOutreachContactId]
  );
  const emailContacts = useMemo(() => {
    const baseContacts = contacts.filter((contact) => contactSupportsChannel(contact, 'email'));
    const companyChannelContacts = selectedCompany ? buildCompanyChannelContacts(selectedCompany, sourceCandidate, 'email') : [];
    if (companyChannelContacts.length === 0) {
      return baseContacts;
    }

    const existingEmails = new Set(baseContacts.map((contact) => contact.email).filter(Boolean));
    return [...baseContacts, ...companyChannelContacts.filter((contact) => contact.email && !existingEmails.has(contact.email))];
  }, [contacts, selectedCompany, sourceCandidate]);
  const whatsappContacts = useMemo(() => {
    const baseContacts = contacts.filter((contact) => contactSupportsChannel(contact, 'whatsapp'));
    const companyChannelContacts = selectedCompany ? buildCompanyChannelContacts(selectedCompany, sourceCandidate, 'whatsapp') : [];
    if (companyChannelContacts.length === 0) {
      return baseContacts;
    }

    const existingPhones = new Set(baseContacts.map((contact) => contact.phone).filter(Boolean));
    return [...baseContacts, ...companyChannelContacts.filter((contact) => contact.phone && !existingPhones.has(contact.phone))];
  }, [contacts, selectedCompany, sourceCandidate]);
  const selectedEmailContact = useMemo(
    () => emailContacts.find((contact) => contact.id === selectedOutreachContactId) ?? null,
    [emailContacts, selectedOutreachContactId]
  );
  const selectedWhatsappContact = useMemo(
    () => whatsappContacts.find((contact) => contact.id === selectedOutreachContactId) ?? null,
    [whatsappContacts, selectedOutreachContactId]
  );
  const selectedLinkedInContact = useMemo(
    () => (selectedOutreachContact && contactSupportsChannel(selectedOutreachContact, 'linkedin') ? selectedOutreachContact : null),
    [selectedOutreachContact]
  );
  const linkedInContacts = useMemo(
    () => contacts.filter((contact) => contactSupportsChannel(contact, 'linkedin')),
    [contacts]
  );
  const evidenceMetaMap = useMemo(() => {
    return new Map((outreachPack?.outreachPack.evidenceMap ?? []).map((item) => [item.evidenceId, item]));
  }, [outreachPack]);
  const referencedEvidenceIds = useMemo(() => {
    if (!outreachPack) {
      return [] as string[];
    }

    const evidenceIds = new Set<string>();
    outreachPack.outreachPack.openings.forEach((item) => item.evidenceIds.forEach((id) => evidenceIds.add(id)));
    outreachPack.outreachPack.emails.forEach((item) => item.evidenceIds.forEach((id) => evidenceIds.add(id)));
    outreachPack.outreachPack.whatsapps.forEach((item) => item.evidenceIds.forEach((id) => evidenceIds.add(id)));
    outreachPack.outreachPack.playbook.forEach((item) => item.evidenceIds.forEach((id) => evidenceIds.add(id)));

    return Array.from(evidenceIds).filter(Boolean);
  }, [outreachPack]);
  const normalizedSearchKeyword = normalizeSearchKeyword(filters.search);
  const statusSearchScopedCompanies = useMemo(() => {
    return companies.filter((company) => {
      if (filters.status && company.status !== filters.status) {
        return false;
      }

      if (!normalizedSearchKeyword) {
        return true;
      }

      const searchFields = [
        company.name,
        company.website,
        company.country,
        company.city,
        company.industry,
      ].filter((value): value is string => Boolean(value));

      return searchFields.some((value) => value.toLowerCase().includes(normalizedSearchKeyword));
    });
  }, [companies, filters.status, normalizedSearchKeyword]);
  const visibleCompanies = useMemo(() => {
    if (!filters.tier) {
      return statusSearchScopedCompanies;
    }

    return statusSearchScopedCompanies.filter((company) => company.tier === filters.tier);
  }, [statusSearchScopedCompanies, filters.tier]);
  const visibleTotal = visibleCompanies.length;
  const allVisibleCompaniesSelected = visibleCompanies.length > 0 && visibleCompanies.every((company) => selectedCompanyIds.has(company.id));
  const hasActiveCompanyFilters = Boolean(filters.search) || Boolean(filters.status) || Boolean(filters.tier) || filters.includeExcludedImported;
  const prospectStatusCounts = useMemo(() => {
    return PROSPECT_STATUS_OPTIONS.reduce<Record<string, number>>((acc, option) => {
      acc[option.value] = option.value === 'all'
        ? companies.length
        : companies.filter((company) => company.status === option.value).length;
      return acc;
    }, {});
  }, [companies]);
  const tierCounts = useMemo(() => ({
    A: statusSearchScopedCompanies.filter((company) => company.tier === 'A').length,
    B: statusSearchScopedCompanies.filter((company) => company.tier === 'B').length,
    C: statusSearchScopedCompanies.filter((company) => company.tier === 'C').length,
  }), [statusSearchScopedCompanies]);
  const hasRunningCompanyTask = useMemo(() => {
    return companies.some((company) => (
      company.contactSearchStatus?.isRunning
      || company.contactSearchStatus?.isQueued
      || company.dossierStatus?.isRunning
      || company.dossierStatus?.isQueued
      || company.outreachPackStatus?.isRunning
    ));
  }, [companies]);

  useEffect(() => {
    selectedCompanyIdRef.current = selectedCompanyId;
  }, [selectedCompanyId]);

  const setDraftGenerationStatusForChannel = useCallback(
    (channel: 'email' | 'linkedin' | 'whatsapp', status: ProspectDraftGenerationStatus | null) => {
      setDraftGenerationStatuses((current) => ({
        ...current,
        [channel]: status,
      }));
    },
    []
  );

  const loadContactsForCompany = useCallback(async (companyId: string) => {
    const requestId = ++contactLoadRequestIdRef.current;
    setIsLoadingContacts(true);

    try {
      const [nextContacts, nextStatus] = await Promise.all([
        getProspectContacts(companyId).catch(() => [] as ProspectContactData[]),
        getProspectContactSearchStatus(companyId).catch(() => null),
      ]);
      if (contactLoadRequestIdRef.current !== requestId || selectedCompanyIdRef.current !== companyId) {
        return;
      }

      setContacts(nextContacts);
      setContactsLoadedCompanyId(companyId);

      if (nextStatus) {
        setCompanies((current) => current.map((company) => (
          company.id === companyId
            ? normalizeProspectCompany({ ...company, contactSearchStatus: nextStatus })
            : company
        )));
        setSelectedCompany((current) => {
          if (!current || current.id !== companyId) {
            return current;
          }
          return normalizeProspectCompany({ ...current, contactSearchStatus: nextStatus });
        });
      }
    } catch {
      if (contactLoadRequestIdRef.current !== requestId || selectedCompanyIdRef.current !== companyId) {
        return;
      }

      setContacts([]);
      setContactsLoadedCompanyId(companyId);
    } finally {
      if (contactLoadRequestIdRef.current === requestId && selectedCompanyIdRef.current === companyId) {
        setIsLoadingContacts(false);
      }
    }
  }, []);

  const handleTabChange = useCallback((nextTab: 'info' | 'contacts' | 'outreach' | 'dossier') => {
    setActiveTab(nextTab);

    if (!selectedCompanyIdRef.current) {
      return;
    }

    const currentCompanyId = selectedCompanyIdRef.current;

    if ((nextTab === 'contacts' || nextTab === 'outreach') && contactsLoadedCompanyId !== currentCompanyId) {
      setIsLoadingContacts(true);
    }

    if (nextTab === 'dossier' && (dossierLoadedCompanyId !== currentCompanyId || isDossierContentStale)) {
      setIsLoadingDossierWorkspace(true);
    }

    if (nextTab === 'outreach' && (outreachLoadedCompanyId !== currentCompanyId || isOutreachContentStale)) {
      setIsLoadingOutreachWorkspace(true);
    }
  }, [contactsLoadedCompanyId, dossierLoadedCompanyId, isDossierContentStale, isOutreachContentStale, outreachLoadedCompanyId]);

  const handleManualEnrich = async () => {
    if (!selectedCompany || isManualEnrichingUi) return;
    const companyId = selectedCompany.id;
    setEnrichResult(null);
    setManualEnrichPendingCompanyId(companyId);
    try {
      const res = await enrichProspectCompanyAction(companyId, {
        overwriteExisting: overwriteContactsOnSearch,
      });
      if (!res.success) {
        setEnrichResult({ error: '富化失败' });
        return;
      }

      const normalizedCompany = normalizeProspectCompany({
        ...res.company,
        contactSearchStatus: res.status,
      });
      setCompanies((current) => current.map((company) => (company.id === companyId ? normalizedCompany : company)));
      setSelectedCompany((current) => (current?.id === companyId ? normalizedCompany : current));

      if (res.status.error) {
        setEnrichResult({ error: res.status.error });
        return;
      }

      if (res.accepted) {
        toast.success('已开始寻找联系人', {
          description: overwriteContactsOnSearch
            ? '后台正在执行，完成后将覆盖当前联系人列表。'
            : '后台正在执行，完成后会自动增量刷新联系人列表。',
        });
      } else if (res.alreadyRunning) {
        toast.info('联系人正在寻找中', {
          description: '当前公司已有任务在运行，本次不会重复提交。',
        });
      }

      void loadData({ refreshOnly: true, silent: true }).catch((error) => {
        console.error('Failed to refresh prospect list after contact enrich start:', error);
      });
    } catch (err) {
      setEnrichResult({ error: String(err) });
    } finally {
      setManualEnrichPendingCompanyId(null);
    }
  };

  const toggleCompanySelection = (companyId: string) => {
    setSelectedCompanyIds((prev) => {
      const next = new Set(prev);
      if (next.has(companyId)) {
        next.delete(companyId);
      } else {
        next.add(companyId);
      }
      return next;
    });
  };

  const toggleSelectAllCompanies = (checked: boolean) => {
    if (!checked) {
      setSelectedCompanyIds(new Set());
      return;
    }
    setSelectedCompanyIds(new Set(visibleCompanies.map((company) => company.id)));
  };

  const clearSelectedCompanies = useCallback(() => {
    setSelectedCompanyIds(new Set());
  }, []);

  const handleSearchCompanies = useCallback((query: string) => {
    setFilters((prev) => ({ ...prev, search: query.trim() }));
  }, []);

  const handleClearCompanyFilters = useCallback(() => {
    setFilters({
      status: '',
      tier: '',
      search: '',
      includeExcludedImported: false,
    });
    setSelectedCompanyIds(new Set());
  }, []);

  const openProspectDetail = useCallback((company: ProspectCompanyView) => {
    setSelectedCompany(company);
    setOutreachStatus(null);
    setOutreachPack(null);
    setActiveTab('info');
    setContacts([]);
    setContactsLoadedCompanyId(null);
    setIsLoadingContacts(false);
    setManualEnrichPendingCompanyId(null);
    setDossierData(null);
    setDossierStatus(null);
    setIsGeneratingDossier(false);
    setIsLoadingDossierWorkspace(false);
    setDossierLoadedCompanyId(null);
    setIsLoadingOutreachWorkspace(false);
    setOutreachLoadedCompanyId(null);
    setShowContactForm(false);
    setEditingContact(null);
    setContactForm({});
    setEmailDraft(null);
    setIsGeneratingEmail(false);
    setEmailGeneratingCompanyId(null);
    setDraftGenerationStatuses(createEmptyDraftGenerationStatuses());
    setEmailError(null);
    setLinkedInDraft(null);
    setIsGeneratingLinkedIn(false);
    setLinkedInGeneratingCompanyId(null);
    setLinkedInError(null);
    setWhatsappDraft(null);
    setIsGeneratingWhatsapp(false);
    setWhatsappGeneratingCompanyId(null);
    setWhatsappError(null);
    setSelectedOutreachContactId(null);
    setCopiedId(null);
    setEnrichResult(null);
    setActiveEvidenceId(null);
    setEvidenceError(null);
  }, []);

  useEffect(() => {
    const selectableContactIds = new Set([
      ...contacts.map((contact) => contact.id),
      ...emailContacts.map((contact) => contact.id),
      ...whatsappContacts.map((contact) => contact.id),
      ...linkedInContacts.map((contact) => contact.id),
    ]);

    if (selectedOutreachContactId && !selectableContactIds.has(selectedOutreachContactId)) {
      setSelectedOutreachContactId(null);
    }
  }, [contacts, emailContacts, whatsappContacts, linkedInContacts, selectedOutreachContactId]);

  useEffect(() => {
    setEmailError(null);
    setEmailDraft(getPersistedEmailDraft(outreachPack, selectedEmailContact));
  }, [outreachPack, selectedEmailContact]);

  useEffect(() => {
    setLinkedInError(null);
    setLinkedInDraft(getPersistedLinkedInDraft(outreachPack, selectedLinkedInContact));
  }, [outreachPack, selectedLinkedInContact]);

  useEffect(() => {
    setWhatsappError(null);
    setWhatsappDraft(getPersistedWhatsappDraft(outreachPack, selectedWhatsappContact));
  }, [outreachPack, selectedWhatsappContact]);

  useEffect(() => {
    let cancelled = false;
    const missingIds = referencedEvidenceIds.filter((id) => !evidenceCache[id]);
    if (missingIds.length === 0) {
      return;
    }

    void Promise.all(missingIds.map((id) => getKnowledgeEvidence(id).then((item) => ({ id, item })).catch(() => null))).then((results) => {
      if (cancelled) {
        return;
      }

      const nextEntries = results.filter((entry): entry is { id: string; item: EvidenceItem } => Boolean(entry));
      if (nextEntries.length === 0) {
        return;
      }

      setEvidenceCache((current) => {
        const updated = { ...current };
        nextEntries.forEach(({ id, item }) => {
          updated[id] = item;
        });
        return updated;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [evidenceCache, referencedEvidenceIds]);

  const handleOpenEvidence = useCallback(async (evidenceId: string) => {
    setActiveEvidenceId(evidenceId);
    setEvidenceError(null);
    if (evidenceCache[evidenceId]) {
      return;
    }

    setIsLoadingEvidence(true);
    try {
      const item = await getKnowledgeEvidence(evidenceId);
      setEvidenceCache((current) => ({ ...current, [evidenceId]: item }));
    } catch (err) {
      setEvidenceError(err instanceof Error ? err.message : '加载证据详情失败');
    } finally {
      setIsLoadingEvidence(false);
    }
  }, [evidenceCache]);

  const runBatchEnrichment = async (companyIds: string[]) => {
    const ids = Array.from(new Set(companyIds.filter(Boolean)));
    if (ids.length === 0) {
      return;
    }

    setBatchEnrichment({
      isRunning: true,
      processed: 0,
      total: ids.length,
      currentLabel: null,
      results: [],
      summary: null,
    });

    const companyMap = new Map(companies.map((company) => [company.id, company.name]));
    const aggregatedResults: ProspectEnrichmentItemResult[] = [];

    try {
      for (let index = 0; index < ids.length; index += 3) {
        const chunk = ids.slice(index, index + 3);
        const label = chunk.map((id) => companyMap.get(id)).filter(Boolean).join(' / ');

        setBatchEnrichment((prev) => ({
          ...prev,
          currentLabel: label || null,
        }));

        const response = await enrichProspectCompaniesBatchAction(chunk);
        aggregatedResults.push(...response.results);

        setBatchEnrichment({
          isRunning: true,
          processed: Math.min(ids.length, index + chunk.length),
          total: ids.length,
          currentLabel: label || null,
          results: [...aggregatedResults],
          summary: summarizeBatchResults(aggregatedResults),
        });
      }

      await loadData();

      if (selectedCompanyId && ids.includes(selectedCompanyId)) {
        const refreshedContacts = await getProspectContacts(selectedCompanyId).catch(() => []);
        setContacts(refreshedContacts);
      }

      const summary = summarizeBatchResults(aggregatedResults);
      toast.success('批量富化完成', {
        description: `成功 ${summary.succeeded}/${summary.total} 条，识别 ${summary.contactsFound} 位，新增 ${summary.contactsCreated} 位联系人。`,
      });

      setSelectedCompanyIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '批量富化失败';
      setError(message);
      toast.error(message);
    } finally {
      setBatchEnrichment((prev) => ({
        ...prev,
        isRunning: false,
        currentLabel: null,
        summary: prev.summary ?? summarizeBatchResults(prev.results),
      }));
    }
  };

  const handleBatchEnrichSelected = async () => {
    await runBatchEnrichment(Array.from(selectedCompanyIds));
  };

  const handleRetryFailedEnrichment = async () => {
    const failedIds = batchEnrichment.results.filter((item) => !item.success).map((item) => item.companyId);
    await runBatchEnrichment(failedIds);
  };

  // 加载数据
  const loadData = useCallback(async (options?: { refreshOnly?: boolean; silent?: boolean }) => {
    const requestId = ++listLoadRequestIdRef.current;
    const refreshOnly = options?.refreshOnly ?? companies.length > 0;
    const silent = options?.silent ?? false;
    const refreshDelay = refreshOnly
      && !silent
      ? new Promise((resolve) => window.setTimeout(resolve, LIST_REFRESH_MIN_DURATION_MS))
      : null;

    if (refreshOnly) {
      if (!silent) {
        setIsRefreshing(true);
      }
    } else {
      setIsLoading(true);
    }
    setError(null);
    try {
      const dataPromise = Promise.all([
        listOutreachProspectCompanies({
          limit: 100,
          includeExcludedImported: filters.includeExcludedImported,
        }),
        getOutreachRecords({ limit: 100, filter: outreachFilter }).catch(() => null),
      ]);

      const [result] = await Promise.all([
        dataPromise,
        refreshDelay,
      ]);

      const [companyResult, outreachResult] = result;
      if (listLoadRequestIdRef.current !== requestId) {
        return;
      }

      const normalizedCompanies = companyResult.companies.map(normalizeProspectCompany);
      setCompanies(normalizedCompanies);
      setTotal(companyResult.total);
      setSelectedCompany((current) => {
        if (!current) {
          return current;
        }

        return normalizedCompanies.find((company) => company.id === current.id) ?? current;
      });
      if (outreachResult) {
        setOutreachRecords(outreachResult.records);
        setOutreachStats(outreachResult.stats);
      }
    } catch (err) {
      if (listLoadRequestIdRef.current !== requestId) {
        return;
      }

      setError(err instanceof Error ? err.message : '加载数据失败');
    } finally {
      if (listLoadRequestIdRef.current === requestId) {
        setIsLoading(false);
        if (!silent) {
          setIsRefreshing(false);
        }
      }
    }
  }, [filters.includeExcludedImported, outreachFilter, companies.length]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!hasRunningCompanyTask) {
      return;
    }

    const intervalId = window.setInterval(() => {
      void loadData({ refreshOnly: true, silent: true }).catch((error) => {
        console.error('Failed to refresh running company tasks:', error);
      });
    }, 3000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [hasRunningCompanyTask, loadData]);

  useEffect(() => {
    setSelectedCompanyIds((prev) => {
      const nextIds = visibleCompanies.filter((company) => prev.has(company.id)).map((company) => company.id);
      const next = new Set(nextIds);
      const unchanged = next.size === prev.size && nextIds.every((id) => prev.has(id));
      return unchanged ? prev : next;
    });

    if (selectedCompany && !visibleCompanies.some((company) => company.id === selectedCompany.id)) {
      setSelectedCompany(null);
    }
  }, [visibleCompanies, selectedCompany]);

  // 加载联系人（contacts / outreach tab 都需要）
  useEffect(() => {
    if (
      !selectedCompanyId
      || (activeTab !== 'contacts' && activeTab !== 'outreach')
      || contactsLoadedCompanyId === selectedCompanyId
    ) {
      return;
    }

    void loadContactsForCompany(selectedCompanyId);
  }, [selectedCompanyId, activeTab, contactsLoadedCompanyId, loadContactsForCompany]);

  useEffect(() => {
    if (!selectedCompanyId || (activeTab !== 'contacts' && activeTab !== 'outreach')) {
      return;
    }

    const shouldPollContacts = Boolean(
      selectedCompany?.contactSearchStatus?.isQueued
      || selectedCompany?.contactSearchStatus?.isRunning
      || isContactContentStale
    );

    if (!shouldPollContacts) {
      return;
    }

    let disposed = false;

    const applyStatus = async () => {
      try {
        const nextStatus = await getProspectContactSearchStatus(selectedCompanyId);
        if (disposed) {
          return;
        }

        setCompanies((current) => current.map((company) => (
          company.id === selectedCompanyId
            ? normalizeProspectCompany({ ...company, contactSearchStatus: nextStatus })
            : company
        )));
        setSelectedCompany((current) => {
          if (!current || current.id !== selectedCompanyId) {
            return current;
          }
          return normalizeProspectCompany({ ...current, contactSearchStatus: nextStatus });
        });

        if (nextStatus.isRunning || nextStatus.isQueued) {
          return;
        }

        if (nextStatus.error) {
          setEnrichResult({ error: nextStatus.error });
          toast.error('联系人寻找失败', { description: nextStatus.error });
          return;
        }

        await loadData({ refreshOnly: true, silent: true }).catch((error) => {
          console.error('Failed to refresh prospect list after contact enrich completion:', error);
        });
        if (disposed) {
          return;
        }

        const latestContacts = await getProspectContacts(selectedCompanyId).catch(() => null);
        if (disposed || !latestContacts) {
          return;
        }

        setContacts(latestContacts);
        setContactsLoadedCompanyId(selectedCompanyId);

        if (!doesContactsMatchStatus(latestContacts, null, nextStatus)) {
          return;
        }

        setEnrichResult({
          count: nextStatus.personCount ?? 0,
          createdCount: nextStatus.createdCount ?? 0,
        });
        toast.success('联系人寻找完成', {
          description: `识别 ${nextStatus.personCount ?? 0} 位，新增 ${nextStatus.createdCount ?? 0} 位联系人。`,
        });
      } catch (error) {
        if (!disposed) {
          console.error('Failed to poll contact enrich status:', error);
        }
      }
    };

    void applyStatus();
    const intervalId = window.setInterval(() => {
      void applyStatus();
    }, 3000);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
    };
  }, [selectedCompanyId, selectedCompany?.contactSearchStatus?.isQueued, selectedCompany?.contactSearchStatus?.isRunning, activeTab, isContactContentStale, loadData]);

  // 加载背调简报（懒加载）
  useEffect(() => {
    if (!selectedCompanyId || activeTab !== 'dossier') {
      return;
    }

    let cancelled = false;

    const loadDossierWorkspace = async () => {
      setIsLoadingDossierWorkspace(true);
      try {
        const [latest, status] = await Promise.all([
          getLatestProspectDossier(selectedCompanyId).catch(() => null),
          getProspectDossierStatus(selectedCompanyId).catch(() => null),
        ]);
        if (cancelled) {
          return;
        }
        setDossierData(latest);
        setDossierStatus(status);
        setIsGeneratingDossier(Boolean(status?.isRunning || !doesDossierDataMatchStatus(latest, status)));
        setDossierLoadedCompanyId(selectedCompanyId);
        if (status) {
          setCompanies((current) => current.map((company) => (
            company.id === selectedCompanyId ? applyProspectCompanyDossierStatus(company, status) : company
          )));
          setSelectedCompany((current) => (
            current?.id === selectedCompanyId ? applyProspectCompanyDossierStatus(current, status) : current
          ));
        }
        if (status?.error) {
          if (isInlineOnlyDossierError(status.errorCode)) {
            setError(null);
          } else {
            setError(status.error);
          }
        }
      } catch {
        if (cancelled) {
          return;
        }
        setDossierData(null);
        setDossierStatus(null);
        setIsGeneratingDossier(false);
        setDossierLoadedCompanyId(selectedCompanyId);
      } finally {
        if (!cancelled) {
          setIsLoadingDossierWorkspace(false);
        }
      }
    };

    void loadDossierWorkspace();

    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId, activeTab]);

  useEffect(() => {
    if (!selectedCompanyId || activeTab !== 'dossier') {
      return;
    }

    const shouldPollDossier = Boolean(
      dossierStatus?.isQueued
      || dossierStatus?.isRunning
      || (hasDossierArtifactExpectation(dossierStatus) && !doesDossierDataMatchStatus(dossierData, dossierStatus))
      || (!dossierData?.content && hasDossierArtifactExpectation(dossierStatus))
    );

    if (!shouldPollDossier) {
      return;
    }

    let disposed = false;

    const pollDossierStatus = async () => {
      try {
        const nextStatus = await getProspectDossierStatus(selectedCompanyId);
        if (disposed) {
          return;
        }

        setDossierStatus(nextStatus);
        setIsGeneratingDossier(nextStatus.isRunning);
        setCompanies((current) => current.map((company) => (
          company.id === selectedCompanyId ? applyProspectCompanyDossierStatus(company, nextStatus) : company
        )));
        setSelectedCompany((current) => (
          current?.id === selectedCompanyId ? applyProspectCompanyDossierStatus(current, nextStatus) : current
        ));

        if (nextStatus.isRunning || nextStatus.isQueued) {
          return;
        }

        if (nextStatus.error) {
          if (isInlineOnlyDossierError(nextStatus.errorCode)) {
            setError(null);
          } else {
            setError(nextStatus.error);
            toast.error('背调简报生成失败', {
              description: nextStatus.error,
            });
          }
          return;
        }

        const latest = await getLatestProspectDossier(selectedCompanyId).catch(() => null);
        if (disposed) {
          return;
        }

        if (!doesDossierDataMatchStatus(latest, nextStatus)) {
          setIsGeneratingDossier(true);
          return;
        }

        setDossierData(latest);
        if (latest?.createdAt) {
          setCompanies((current) => current.map((company) => (
            company.id === selectedCompanyId ? applyProspectCompanyLatestDossierAt(company, latest.createdAt.toISOString()) : company
          )));
          setSelectedCompany((current) => (
            current?.id === selectedCompanyId ? applyProspectCompanyLatestDossierAt(current, latest.createdAt.toISOString()) : current
          ));
        }
        setIsGeneratingDossier(false);
        setDossierLoadedCompanyId(selectedCompanyId);

        if (latest) {
          toast.success('背调简报已生成');
        }

        void loadData({ refreshOnly: true, silent: true }).catch((pollError) => {
          console.error('Failed to refresh prospect list after dossier completion:', pollError);
        });
      } catch (pollError) {
        if (!disposed) {
          console.error('Failed to poll dossier status:', pollError);
        }
      }
    };

    void pollDossierStatus();
    const intervalId = window.setInterval(() => {
      void pollDossierStatus();
    }, 3000);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
    };
  }, [selectedCompanyId, activeTab, dossierData, dossierStatus, loadData]);

  const loadOutreachWorkspace = useCallback(async (companyId: string) => {
    setIsLoadingOutreachWorkspace(true);
    try {
      const [currentPack, status, draftStatuses] = await Promise.all([
        getCurrentOutreachPack(companyId).catch(() => null),
        getOutreachPackStatus(companyId).catch(() => null),
        getProspectDraftGenerationStatuses(companyId).catch(() => null),
      ]);

      setOutreachLoadedCompanyId(companyId);
      setOutreachStatus(status);
      setDraftGenerationStatuses(normalizeDraftGenerationStatuses(draftStatuses));
      setOutreachPack(
        currentPack
          ? decorateOutreachPack(currentPack.content, {
              id: currentPack.id,
              timestamp: toIsoTimestamp(currentPack.updatedAt),
            })
          : null
      );
    } catch (err) {
      console.error('Failed to load outreach workspace:', err);
      setOutreachLoadedCompanyId(companyId);
    } finally {
      setIsLoadingOutreachWorkspace(false);
    }
  }, []);

  // 加载当前外联方案
  useEffect(() => {
    if (!selectedCompanyId || activeTab !== 'outreach') {
      return;
    }

    let cancelled = false;

    const run = async () => {
      await loadOutreachWorkspace(selectedCompanyId);
      if (cancelled) {
        return;
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId, activeTab, loadOutreachWorkspace]);

  useEffect(() => {
    if (!selectedCompanyId || activeTab !== 'outreach') {
      return;
    }

    let cancelled = false;

    const pollDraftGenerationStatuses = async () => {
      try {
        const statuses = await getProspectDraftGenerationStatuses(selectedCompanyId);
        if (cancelled || selectedCompanyIdRef.current !== selectedCompanyId) {
          return;
        }
        setDraftGenerationStatuses(normalizeDraftGenerationStatuses(statuses));
      } catch {
        if (!cancelled && selectedCompanyIdRef.current === selectedCompanyId) {
          setDraftGenerationStatuses(createEmptyDraftGenerationStatuses());
        }
      }
    };

    void pollDraftGenerationStatuses();
    const intervalId = window.setInterval(() => {
      void pollDraftGenerationStatuses();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [selectedCompanyId, activeTab]);

  useEffect(() => {
    if (!selectedCompanyId || activeTab !== 'outreach') {
      return;
    }
  }, [selectedCompanyId, activeTab, loadOutreachWorkspace]);

  useEffect(() => {
    if (!selectedCompanyId || activeTab !== 'outreach') {
      return;
    }

    const shouldPollOutreach = Boolean(
      outreachStatus?.isRunning
      || (hasOutreachArtifactExpectation(outreachStatus) && !doesOutreachPackMatchStatus(outreachPack, outreachStatus))
      || (!outreachPack && hasOutreachArtifactExpectation(outreachStatus))
    );

    if (!shouldPollOutreach) {
      return;
    }

    let disposed = false;

    const pollOutreachStatus = async () => {
      try {
        const nextStatus = await getOutreachPackStatus(selectedCompanyId);
        if (disposed) {
          return;
        }

        setOutreachStatus(nextStatus);
        setCompanies((current) => current.map((company) => (
          company.id === selectedCompanyId
            ? normalizeProspectCompany({ ...company, outreachPackStatus: nextStatus })
            : company
        )));
        setSelectedCompany((current) => {
          if (!current || current.id !== selectedCompanyId) {
            return current;
          }
          return normalizeProspectCompany({ ...current, outreachPackStatus: nextStatus });
        });

        if (nextStatus.isRunning) {
          return;
        }

        if (nextStatus.error) {
          setError(nextStatus.error);
          toast.error('外联方案生成失败', {
            description: nextStatus.error,
          });
          return;
        }

        await loadOutreachWorkspace(selectedCompanyId);
        if (disposed || selectedCompanyIdRef.current !== selectedCompanyId) {
          return;
        }

        const latestPackVisible = doesOutreachPackMatchStatus(outreachPack, nextStatus)
          ? outreachPack
          : null;

        if (latestPackVisible) {
          toast.success('外联方案已生成', {
            description: '已刷新为当前公司最新外联方案。',
          });
        }

        void loadData({ refreshOnly: true, silent: true }).catch((pollError) => {
          console.error('Failed to refresh prospect list after outreach completion:', pollError);
        });
      } catch (pollError) {
        if (!disposed) {
          console.error('Failed to poll outreach status:', pollError);
        }
      }
    };

    void pollOutreachStatus();
    const intervalId = window.setInterval(() => {
      void pollOutreachStatus();
    }, 3000);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
    };
  }, [selectedCompanyId, activeTab, outreachPack, outreachStatus, loadData, loadOutreachWorkspace]);

  // 联系人 CRUD 操作
  const handleCreateContact = async () => {
    if (!selectedCompany || !contactForm.name) return;
    try {
      await createProspectContact({ ...contactForm, companyId: selectedCompany.id, name: contactForm.name! });
      setShowContactForm(false);
      setContactForm({});
      const updated = await getProspectContacts(selectedCompany.id);
      setContacts(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建联系人失败');
    }
  };

  const handleUpdateContact = async () => {
    if (!editingContact || !contactForm.name) return;
    try {
      await updateProspectContact(editingContact.id, contactForm);
      setEditingContact(null);
      setShowContactForm(false);
      setContactForm({});
      if (selectedCompany) {
        const updated = await getProspectContacts(selectedCompany.id);
        setContacts(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新联系人失败');
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    try {
      await deleteProspectContact(contactId);
      if (selectedCompany) {
        const updated = await getProspectContacts(selectedCompany.id);
        setContacts(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除联系人失败');
    }
  };

  const openEditForm = (contact: ProspectContactData) => {
    setEditingContact(contact);
    setContactForm({
      name: contact.name,
      email: contact.email || '',
      phone: contact.phone || '',
      role: contact.role || '',
      department: contact.department || '',
      seniority: contact.seniority || '',
      linkedInUrl: contact.linkedInUrl || '',
      notes: contact.notes || '',
    });
    setShowContactForm(true);
  };

  const openCreateForm = () => {
    setEditingContact(null);
    setContactForm({});
    setShowContactForm(true);
  };

  // 生成背调简报
  const handleGenerateDossier = async () => {
    if (!selectedCompany || isGeneratingDossier) return;
    const companyId = selectedCompany.id;
    setIsGeneratingDossier(true);
    setError(null);
    try {
      const result = await generateProspectDossier(companyId);
      setDossierStatus(result.status);
      setIsGeneratingDossier(result.status.isRunning);
      setCompanies((current) => current.map((company) => (
        company.id === companyId ? applyProspectCompanyDossierStatus(company, result.status) : company
      )));
      setSelectedCompany((current) => (
        current?.id === companyId ? applyProspectCompanyDossierStatus(current, result.status) : current
      ));

      if (result.latest) {
        const nextDossierData = {
          id: result.latest.id,
          content: result.latest.content,
          createdAt: new Date(result.latest.createdAt),
        };
        setCompanies((current) => current.map((company) => (
          company.id === companyId ? applyProspectCompanyLatestDossierAt(company, result.latest?.createdAt) : company
        )));
        setSelectedCompany((current) => (
          current?.id === companyId ? applyProspectCompanyLatestDossierAt(current, result.latest?.createdAt) : current
        ));
        if (doesDossierDataMatchStatus(nextDossierData, result.status)) {
          setDossierData(nextDossierData);
        }
      }

      if (result.accepted) {
        toast.success('已完成生成背调简报');
      } else if (result.alreadyRunning) {
        toast.info('背调简报正在生成中', {
          description: '当前公司已有任务在运行，本次不会重复提交。',
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '生成简报失败';
      if (err instanceof OutreachApiError) {
        if (err.code === 'CONTACT_SEARCH_REQUIRED') {
          setDossierStatus({
            companyId: selectedCompany.id,
            isQueued: false,
            isRunning: false,
            queuedAt: null,
            startedAt: null,
            expiresAt: null,
            finishedAt: null,
            error: message,
            errorCode: err.code,
            requestId: null,
            taskId: null,
            createdAt: null,
          });
          setError(null);
          setIsGeneratingDossier(false);
          return;
        } else if (err.code === 'CANDIDATE_INTELLIGENCE_REQUIRED' || err.code === 'CANDIDATE_ACTIVITY_REQUIRED' || err.code === 'CANDIDATE_CONTEXT_REQUIRED') {
          const summary = summarizeDossierBlockingMessage(err.code, message);
          setDossierStatus({
            companyId: selectedCompany.id,
            isQueued: false,
            isRunning: false,
            queuedAt: null,
            startedAt: null,
            expiresAt: null,
            finishedAt: null,
            error: summary,
            errorCode: err.code,
            requestId: null,
            taskId: null,
            createdAt: null,
          });
          setIsGeneratingDossier(false);
          return;
        }
      }
      setError(message);
      setIsGeneratingDossier(false);
    }
  };

  const handleTriggerCandidateIntelligence = async () => {
    if (!selectedCompany?.sourceCandidateId || isTriggeringCandidateEnrich) {
      return;
    }

    setIsTriggeringCandidateEnrich(true);
    try {
      const result = await enrichRadarCandidate(selectedCompany.sourceCandidateId);
      if (result.accepted) {
        toast.success('已触发获取情报');
      } else if (result.alreadyRunning) {
        toast.info('候选情报获取中', {
          description: '该候选当前已有获取情报任务在运行。',
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '触发获取情报失败';
      toast.error('触发获取情报失败', {
        description: message,
      });
    } finally {
      setIsTriggeringCandidateEnrich(false);
    }
  };

  // 职级标签颜色
  const getSeniorityStyle = (seniority: string | null) => {
    const map: Record<string, string> = {
      'C-level': 'bg-emerald-100 text-emerald-700',
      'VP': 'bg-blue-100 text-blue-700',
      'Director': 'bg-amber-100 text-amber-700',
      'Manager': 'bg-slate-100 text-slate-700',
      'Staff': 'bg-gray-100 text-gray-600',
    };
    return map[seniority || ''] || 'bg-slate-100 text-slate-600';
  };

  // 生成外联包
  const handleGenerateOutreach = async (company: ProspectCompanyView) => {
    if (outreachStatus?.isRunning && outreachStatus.companyId === company.id) {
      return;
    }

    setError(null);
    setActiveTab('outreach');

    try {
      const result = await generateOutreachPack(company.id);
      setOutreachStatus(result.status);
      setOutreachLoadedCompanyId(company.id);
      setCompanies((current) => current.map((item) => (
        item.id === company.id
          ? normalizeProspectCompany({ ...item, outreachPackStatus: result.status })
          : item
      )));
      setSelectedCompany((current) => {
        if (!current || current.id !== company.id) {
          return current;
        }
        return normalizeProspectCompany({ ...current, outreachPackStatus: result.status });
      });

      if (result.pack) {
        const nextPack = decorateOutreachPack(result.pack.content, {
          id: result.pack.id,
          timestamp: toIsoTimestamp(result.pack.updatedAt),
        });
        if (doesOutreachPackMatchStatus(nextPack, result.status)) {
          setOutreachPack(nextPack);
        }
      }

      if (result.accepted) {
        toast.success('已开始生成外联方案', {
          description: '后台正在执行，完成后会自动刷新当前公司内容。',
        });
        void loadData({ refreshOnly: true, silent: true }).catch((pollError) => {
          console.error('Failed to refresh prospect list after outreach generation start:', pollError);
        });
      } else if (result.alreadyRunning) {
        toast.info('外联方案正在生成中', {
          description: '当前公司已有任务在运行，本次不会重复提交。',
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '生成外联包失败';
      if (err instanceof OutreachApiError) {
        if (err.code === 'CONTACT_SEARCH_REQUIRED') {
          toast.info('请先生成联系人', {
            description: message,
          });
          setError(message);
          return;
        }
      }
      setError(message);
    }
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error('复制失败:', err);
    }
  };

  const buildMailtoHref = useCallback(
    (email: { subject: string; body: string }, recipient: ProspectContactData | null) => {
      if (!recipient?.email) {
        return '#';
      }

      const params = new URLSearchParams({
        subject: email.subject,
        body: MAILTO_BODY_HINT,
      });

      return `mailto:${recipient.email}?${params.toString()}`;
    },
    []
  );

  const confirmSendEmail = useCallback(async () => {
    if (!pendingEmailSend) {
      return;
    }

    setIsSendingEmail(pendingEmailSend.id);
    try {
      const result = await sendOutreachDraft({
        subject: pendingEmailSend.subject,
        body: pendingEmailSend.body,
        toEmail: pendingEmailSend.toEmail,
        toName: pendingEmailSend.toName,
        prospectCompanyId: pendingEmailSend.prospectCompanyId,
      });
      if (result.success) {
        setEmailSentId(pendingEmailSend.id);
        setTimeout(() => setEmailSentId(null), 3000);
        setPendingEmailSend(null);
      } else {
        setError(result.error || '发送失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败');
    } finally {
      setIsSendingEmail(null);
    }
  }, [pendingEmailSend]);

  // 获取状态标签
  const getStatusLabel = (status: string | null) => {
    const map: Record<string, { label: string; color: string }> = {
      new: { label: '新跟进', color: 'bg-blue-50 text-blue-600' },
      contacted: { label: '已联系', color: 'bg-amber-50 text-amber-600' },
      qualified: { label: '已回应', color: 'bg-emerald-50 text-emerald-600' },
      converted: { label: '已转化', color: 'bg-purple-50 text-purple-600' },
      lost: { label: '已流失', color: 'bg-red-50 text-red-600' },
    };
    return map[status || 'new'] || { label: status || '未知', color: 'bg-slate-50 text-slate-600' };
  };

  // 获取层级颜色
  const getTierStyle = (tier: string | null) => {
    const map: Record<string, string> = {
      A: 'bg-emerald-100 text-emerald-700',
      B: 'bg-amber-100 text-amber-700',
      C: 'bg-slate-100 text-slate-700',
    };
    return map[tier || ''] || 'bg-slate-100 text-slate-700';
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-[#D4AF37] animate-spin" />
      </div>
    );
  }

  // 生成行内跟进草稿
  const handleFollowUp = async (record: OutreachRecordItem) => {
    if (!record.candidateId) return;
    setExpandedRecord(record.id);
    if (inlineDrafts[record.id]) return; // 已有草稿，只展开
    setIsFollowingUp(record.id);
    try {
      const result = await generateOutreachDraft(record.candidateId, record.toEmail);
      if (result.success && result.draft) {
        setInlineDrafts(prev => ({ ...prev, [record.id]: result.draft! }));
      } else {
        setError(result.error || '生成草稿失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成草稿失败');
    } finally {
      setIsFollowingUp(null);
    }
  };

  // 发送行内跟进草稿
  const handleSendFollowUp = async (recordId: string) => {
    const draft = inlineDrafts[recordId];
    if (!draft) return;
    try {
      const result = await sendOutreachDraft(draft);
      if (result.success) {
        setInlineDrafts(prev => { const n = { ...prev }; delete n[recordId]; return n; });
        setExpandedRecord(null);
        loadData();
      } else {
        setError(result.error || '发送失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败');
    }
  };

  // 更新行内草稿内容
  const updateInlineDraft = (recordId: string, field: 'subject' | 'body', value: string) => {
    setInlineDrafts(prev => ({
      ...prev,
      [recordId]: { ...prev[recordId], [field]: value },
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header - 深蓝舞台指令台 */}
      <div className="relative rounded-2xl overflow-hidden" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
        <div className="relative flex items-center justify-between px-6 py-5">
          <div>
            <h1 className="text-2xl font-bold text-white">外联库</h1>
            <p className="text-sm text-slate-400 mt-1">管理已导入的潜在客户，生成个性化外联方案</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadData({ refreshOnly: true })}
              className="rounded-lg border border-[#E8E0D0]/20 bg-white/5 p-2 text-slate-400 transition-colors hover:border-[#D4AF37]/30 hover:text-[#D4AF37]"
              title="刷新列表"
            >
              <RefreshCw size={18} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3">
          <AlertCircle className="text-red-500 shrink-0" size={20} />
          <p className="text-sm text-red-700">{error}</p>
          <button onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-600">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Tab 切换 */}
      <div className="flex gap-1 bg-[#F0EBD8] rounded-xl p-1 w-full">
        <button
          onClick={() => setOutreachView('companies')}
          className={`flex-1 min-w-0 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all truncate ${
            outreachView === 'companies'
              ? 'bg-white text-[#0B1B2B] shadow-sm'
              : 'text-slate-500 hover:text-[#0B1B2B]'
          }`}
        >
          <Users size={14} />
          外联库 ({total})
        </button>
        <button
          onClick={() => setOutreachView('outreach')}
          className={`flex-1 min-w-0 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all truncate ${
            outreachView === 'outreach'
              ? 'bg-white text-[#0B1B2B] shadow-sm'
              : 'text-slate-500 hover:text-[#0B1B2B]'
          }`}
        >
          <Send size={14} />
          外联跟踪
          {outreachStats && outreachStats.noResponse > 0 && (
            <span className="w-5 h-5 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center">
              {outreachStats.noResponse}
            </span>
          )}
        </button>
      </div>

      {/* 外联跟踪看板（P4）*/}
      {outreachView === 'outreach' && (
        <div className="space-y-4">
          {/* 统计卡 */}
          {outreachStats && (
            <div className="grid grid-cols-4 gap-3">
              {[
                { label: '已发送', value: outreachStats.sent, color: 'text-[#0B1B2B]' },
                { label: '回复率', value: `${outreachStats.replyRate}%`, color: 'text-blue-600' },
                {
                  label: '平均回复',
                  value: outreachStats.avgReplyDays != null ? `${outreachStats.avgReplyDays}天` : '—',
                  color: 'text-emerald-600',
                },
                { label: '7天无响应', value: outreachStats.noResponse, color: 'text-red-500' },
              ].map(({ label, value, color }) => (
                <div key={label} className="bg-[#F7F3E8] rounded-xl border border-[#E8E0D0] p-4 text-center">
                  <div className={`text-2xl font-bold ${color}`}>{value}</div>
                  <div className="text-xs text-slate-500 mt-1">{label}</div>
                </div>
              ))}
            </div>
          )}

          {/* 子 Tab：过滤器 */}
          <div className="flex gap-1 bg-[#F0EBD8] rounded-xl p-1 w-full">
            {([
              { key: 'all', label: '全部' },
              { key: 'pending', label: '待跟进' },
              { key: 'replied', label: '已回复' },
              { key: 'noResponse', label: '无响应', badge: outreachStats?.noResponse },
            ] as const).map((item) => {
              const { key, label } = item;
              const badge = 'badge' in item ? item.badge : undefined;
              return (
                <button
                  key={key}
                  onClick={() => setOutreachFilter(key)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  outreachFilter === key
                    ? 'bg-white text-[#0B1B2B] shadow-sm'
                    : 'text-slate-500 hover:text-[#0B1B2B]'
                }`}
              >
                {label}
                {badge != null && badge > 0 && (
                  <span className="w-4 h-4 rounded-full bg-red-500 text-white text-[9px] flex items-center justify-center">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            )})}
          </div>

          {/* 外联记录列表 */}
          {outreachRecords.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm">
              {outreachFilter === 'all' ? '暂无外联记录，去候选池发送开发信吧' : '该分类暂无记录'}
            </div>
          ) : (
            <div className="space-y-2">
              {outreachRecords.map(record => {
                const isNoResponse = record.sentAt && !record.openedAt &&
                  new Date(record.sentAt) < new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
                const isExpanded = expandedRecord === record.id;
                const draft = inlineDrafts[record.id];

                return (
                  <div
                    key={record.id}
                    className={`rounded-xl border transition-all ${
                      isNoResponse
                        ? 'bg-red-50/60 border-red-200'
                        : 'bg-[#F7F3E8] border-[#E8E0D0]'
                    }`}
                  >
                    {/* 记录行 */}
                    <div className="flex items-start gap-3 p-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm font-medium text-[#0B1B2B] truncate">
                            {record.candidateName || record.toName || record.toEmail}
                          </span>
                          {record.candidateCountry && (
                            <span className="text-[10px] text-slate-400 shrink-0">{record.candidateCountry}</span>
                          )}
                          <span className={`ml-auto text-[10px] px-2 py-0.5 rounded-full shrink-0 font-medium ${
                            record.status === 'opened' ? 'bg-emerald-100 text-emerald-700' :
                            record.status === 'replied' ? 'bg-blue-100 text-blue-700' :
                            record.status === 'bounced' ? 'bg-red-100 text-red-600' :
                            'bg-slate-100 text-slate-500'
                          }`}>
                            {record.status === 'opened' ? '已打开' :
                             record.status === 'replied' ? '已回复' :
                             record.status === 'bounced' ? '退信' :
                             record.status === 'sent' ? '已发送' : record.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{record.subject}</div>
                        <div className="flex items-center gap-3 mt-2 text-[10px] text-slate-400">
                          <span>{record.toEmail}</span>
                          {record.sentAt && (
                            <span className="flex items-center gap-1">
                              <Clock size={10} />
                              {new Date(record.sentAt).toLocaleDateString('zh-CN')}
                            </span>
                          )}
                          {isNoResponse && (
                            <span className="text-red-500 font-semibold">· 7天无响应</span>
                          )}
                        </div>
                      </div>
                      {record.candidateId && record.status !== 'replied' && (
                        <button
                          onClick={() => handleFollowUp(record)}
                          disabled={isFollowingUp === record.id}
                          className={`shrink-0 px-3 py-1.5 text-[11px] rounded-lg transition-colors disabled:opacity-50 ${
                            isNoResponse
                              ? 'bg-red-500 text-white hover:bg-red-600'
                              : 'border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10'
                          }`}
                        >
                          {isFollowingUp === record.id ? (
                            <span className="flex items-center gap-1"><Loader2 size={10} className="animate-spin" />生成中</span>
                          ) : '发跟进'}
                        </button>
                      )}
                    </div>

                    {/* 行内草稿展开区 */}
                    {isExpanded && (
                      <div className="border-t border-[#E8E0D0] px-4 pb-4 pt-3 space-y-2">
                        {draft ? (
                          <>
                            <div className="text-[10px] text-slate-400 mb-1">
                              收件人：<span className="text-slate-600">{draft.toEmail}</span>
                            </div>
                            <input
                              value={draft.subject}
                              onChange={e => updateInlineDraft(record.id, 'subject', e.target.value)}
                              className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                              placeholder="邮件主题"
                            />
                            <textarea
                              value={draft.body}
                              onChange={e => updateInlineDraft(record.id, 'body', e.target.value)}
                              rows={5}
                              className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs leading-relaxed resize-none focus:outline-none focus:border-[#D4AF37] bg-white"
                            />
                            <div className="flex gap-2">
                              <button
                                onClick={() => handleSendFollowUp(record.id)}
                                className="flex-1 py-2 bg-[#D4AF37] text-[#0B1B2B] rounded-xl text-xs font-medium hover:bg-[#C5A030] transition-colors flex items-center justify-center gap-1.5"
                              >
                                <Send size={11} />
                                发送跟进邮件
                              </button>
                              <button
                                onClick={() => setExpandedRecord(null)}
                                className="px-3 py-2 border border-[#E8E0D0] rounded-xl text-xs text-slate-500 hover:text-slate-700 transition-colors"
                              >
                                收起
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center justify-center py-3">
                            <Loader2 size={16} className="animate-spin text-[#D4AF37]" />
                            <span className="text-xs text-slate-400 ml-2">AI 生成跟进草稿中...</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 线索库（原内容，切换显示）*/}
      {outreachView === 'companies' && (
      <>
      <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.35)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="w-full xl:w-[320px] xl:min-w-[320px]">
            <ContentSearchBar
              onSearch={handleSearchCompanies}
              placeholder="搜索公司名、网址或行业"
              debounceMs={400}
              initialValue={filters.search}
            />
          </div>

          <div className="flex-1 space-y-2 overflow-x-auto pb-1 xl:pb-0">
            <div className="flex gap-2">
              {PROSPECT_STATUS_OPTIONS.map((option) => {
                const isActive = (filters.status || 'all') === option.value;
                const showStatusCount = option.value !== 'all';
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, status: option.value === 'all' ? '' : option.value }))}
                    className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'border-[#D4AF37]/35 bg-[#0B1220] text-[#D4AF37] shadow-[0_1px_4px_rgba(0,0,0,0.18)]'
                        : 'border-transparent bg-transparent text-[#4A5568] hover:border-[#E8E0D0] hover:bg-[#FCFAF7]'
                    }`}
                  >
                    <span>{option.label}</span>
                    {showStatusCount ? (
                      <span className={`text-[11px] font-semibold ${isActive ? 'text-[#D4AF37]' : 'text-slate-500'}`}>
                        {prospectStatusCounts[option.value] ?? 0}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {PROSPECT_TIER_FILTER_OPTIONS.map((option) => {
                const isActive = (filters.tier || 'all') === option.value;
                const tierStyle = PROSPECT_TIER_FILTER_STYLES[option.value];
                const showTierMeta = option.value !== 'all';
                const count = showTierMeta ? tierCounts[option.value] : null;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, tier: option.value === 'all' ? '' : option.value }))}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'border-[#D4AF37]/35 bg-[#FFF7E0] text-[#9A7A1C] shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                        : 'border-[#E8E0D0] bg-[#FFFCF7] text-[#718096] hover:border-[#D4AF37]/25 hover:bg-[#FFF8E8]'
                    }`}
                  >
                    {showTierMeta ? <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${tierStyle.dotClassName}`} /> : null}
                    <span className="inline-flex h-4 items-center leading-none">{option.label}</span>
                    {count !== null ? (
                      <span className={`inline-flex h-4 min-w-[1rem] items-center justify-center text-xs font-semibold tabular-nums leading-none ${isActive ? 'text-[#9A7A1C]' : tierStyle.countClassName}`}>
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ml-auto flex w-full items-center justify-end gap-2 xl:w-auto">
            {hasActiveCompanyFilters ? (
              <button
                type="button"
                onClick={handleClearCompanyFilters}
                className="rounded-lg px-3 py-1.5 text-xs transition-colors"
                style={{ border: '1px solid #E8E0D0', color: '#718096', background: '#FFFCF7' }}
              >
                清除筛选
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => toggleSelectAllCompanies(!allVisibleCompaniesSelected)}
              disabled={visibleCompanies.length === 0}
              className="rounded-lg px-3 py-1.5 text-xs transition-colors disabled:opacity-50"
              style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
            >
              {allVisibleCompaniesSelected ? '取消全选' : '全选'}
            </button>
            {selectedCompanyIds.size > 0 ? (
              <span className="text-xs whitespace-nowrap" style={{ color: '#718096' }}>
                已选 <strong style={{ color: '#0B1B2B' }}>{selectedCompanyIds.size}</strong> 项
              </span>
            ) : null}
            <span className="text-xs whitespace-nowrap mr-1" style={{ color: '#718096' }}>
              全部 <strong style={{ color: '#0B1B2B' }}>{visibleTotal}</strong> 个结果
            </span>
            <button
              type="button"
              onClick={() => void loadData({ refreshOnly: true })}
              className="rounded-lg p-2 transition-colors"
              style={{ color: '#718096', border: '1px solid #E8E0D0', background: '#FFFCF7' }}
              title="刷新列表"
            >
              <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {selectedCompanyIds.size > 0 ? (
          <div className="mt-4 flex flex-col gap-3 rounded-[24px] border border-[#E8E0D0] bg-[#FCFAF7] px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="text-sm text-slate-600">
                已选 <span className="font-semibold text-[#0B1B2B]">{selectedCompanyIds.size}</span> 项，可批量富化联系人或重试失败项。
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  onClick={handleBatchEnrichSelected}
                  disabled={selectedCompanyIds.size === 0 || batchEnrichment.isRunning}
                  className="border-[#D7EEDB] bg-emerald-50/55 text-[#166534] transition-colors hover:border-[#BFE3C8] hover:bg-emerald-100 hover:text-[#14532D]"
                >
                  <Sparkles className="h-4 w-4" />
                  {batchEnrichment.isRunning ? '富化中...' : '批量富化联系人'}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleRetryFailedEnrichment}
                  disabled={batchEnrichment.isRunning || !batchEnrichment.results.some((item) => !item.success)}
                  className="border-[#F3D7C9] bg-orange-50/60 text-[#C2410C] transition-colors hover:border-[#EAB8A0] hover:bg-orange-100 hover:text-[#9A3412]"
                >
                  <RefreshCw className="h-4 w-4" /> 重试失败项
                </Button>
                <Button variant="ghost" onClick={clearSelectedCompanies} disabled={batchEnrichment.isRunning}>取消</Button>
              </div>
            </div>
        ) : null}

        {(batchEnrichment.isRunning || batchEnrichment.summary) && (
          <div className="mt-4 rounded-[20px] border border-[#E8E0D0] bg-[#FCFAF7] px-4 py-4 text-sm text-slate-600">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium text-[#0B1B2B]">
                  {batchEnrichment.isRunning
                    ? `进行中 ${batchEnrichment.processed}/${batchEnrichment.total}`
                    : `已完成 ${batchEnrichment.summary?.succeeded || 0}/${batchEnrichment.summary?.total || 0}`}
                </p>
                {batchEnrichment.currentLabel && (
                  <p className="mt-1 text-xs text-slate-500 truncate">{batchEnrichment.currentLabel}</p>
                )}
              </div>
              {batchEnrichment.summary && (
                <div className="text-right text-xs text-slate-500">
                  <p>识别 {batchEnrichment.summary.contactsFound} 位，新增 {batchEnrichment.summary.contactsCreated} 位联系人</p>
                  <p>失败 {batchEnrichment.summary.failed} 条</p>
                </div>
              )}
            </div>
            {batchEnrichment.results.some((item) => !item.success) && !batchEnrichment.isRunning && (
              <div className="mt-3 space-y-1">
                {batchEnrichment.results.filter((item) => !item.success).slice(0, 3).map((item) => (
                  <p key={item.companyId} className="text-[11px] text-red-500">
                    {item.companyName}: {item.error || '富化失败'}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.35)]">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h3 className="text-xl font-bold text-[#0B1B2B]">跟进列表</h3>
          <label className="inline-flex items-center gap-2 whitespace-nowrap text-sm text-slate-500">
            <Checkbox
              checked={filters.includeExcludedImported}
              onCheckedChange={(checked) => setFilters((prev) => ({ ...prev, includeExcludedImported: checked === true }))}
              aria-label="显示已排除的"
            />
            显示已排除的
          </label>
        </div>

        <div className="relative">
        {isRefreshing && visibleCompanies.length ? (
          <div className="absolute inset-0 z-10 flex items-start justify-center rounded-[24px] bg-white/65 pt-5 backdrop-blur-[1px]">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-white px-3 py-1.5 text-xs text-slate-600 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
              列表刷新中
            </div>
          </div>
        ) : null}

        {visibleCompanies.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-4 py-12 text-center text-sm text-slate-500">
            {companies.length === 0 ? (
              <>
                <p>暂无线索数据，前往候选池导入线索。</p>
                <Link to="/customer/radar/candidates" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[#D4AF37]/25 bg-[#FFF8E8] px-4 py-2 text-sm font-medium text-[#9A7A1C] hover:border-[#D4AF37]/35 hover:bg-[#FFF3D1]">
                  前往候选池
                  <ChevronRight size={14} />
                </Link>
              </>
            ) : (
              <>
                <p>当前筛选下没有跟进公司。</p>
                <button
                  type="button"
                  onClick={handleClearCompanyFilters}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[#D4AF37]/25 bg-[#FFF8E8] px-4 py-2 text-sm font-medium text-[#9A7A1C] hover:border-[#D4AF37]/35 hover:bg-[#FFF3D1]"
                >
                  清除筛选
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleCompanies.map((company) => {
              const isSelected = selectedCompany?.id === company.id;
              const isChecked = selectedCompanyIds.has(company.id);
              const contactCount = company._count?.contacts ?? 0;
              const isCompanyEnriching = Boolean(company.contactSearchStatus?.isRunning || company.contactSearchStatus?.isQueued);
              const isCompanyGeneratingDossier = Boolean(company.dossierStatus?.isRunning);
              const isCompanyGeneratingOutreach = Boolean(company.outreachPackStatus?.isRunning);
              const normalizedWebsite = company.website?.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || '官网待补全';
              const locationSummary = [company.country, company.city, company.industry].filter(Boolean).join(' / ') || '地区与行业待补全';
              const matchReasons = company.matchReasons || [];

              return (
                <div
                  key={company.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openProspectDetail(company)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openProspectDetail(company);
                    }
                  }}
                  className={`block w-full cursor-pointer rounded-[24px] border px-5 py-4 text-left transition-colors ${
                    isSelected
                      ? 'border-[#D4AF37]/40 bg-[#FFF8E6]'
                      : isChecked
                        ? 'border-[#D4AF37]/30 bg-[#FFFDF8]'
                        : 'border-[#E8E0D0] bg-[#FCFAF7] hover:border-[#D4AF37]/25 hover:bg-[#FFFDF8]'
                  }`}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:justify-between">
                    <div className="flex min-w-0 flex-1 gap-3">
                      <div className="pt-0.5" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => toggleCompanySelection(company.id)}
                          aria-label={`勾选 ${company.name}`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-[15px] font-semibold text-[#0B1B2B]">{company.name}</div>
                            <div className="mt-1 text-sm text-slate-500">{locationSummary}</div>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {company.tier ? (
                            <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${getProspectTierBadgeClasses(company.tier)}`}>
                              Tier {company.tier}
                            </span>
                          ) : null}
                          {isCompanyEnriching ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#D4AF37]/30 bg-[#FFF8E8] px-2.5 py-1 text-[11px] font-medium text-[#9A7A1C]">
                              <Loader2 size={11} className="animate-spin" />
                              联系人寻找中
                            </span>
                          ) : null}
                          {isCompanyGeneratingDossier ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#D4AF37]/30 bg-[#FFF8E8] px-2.5 py-1 text-[11px] font-medium text-[#9A7A1C]">
                              <Loader2 size={11} className="animate-spin" />
                              简报生成中
                            </span>
                          ) : null}
                          {isCompanyGeneratingOutreach ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#D4AF37]/30 bg-[#FFF8E8] px-2.5 py-1 text-[11px] font-medium text-[#9A7A1C]">
                              <Loader2 size={11} className="animate-spin" />
                              外联生成中
                            </span>
                          ) : null}
                          <span className="max-w-[220px] truncate rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1 text-[11px] text-slate-500">
                            {normalizedWebsite}
                          </span>
                        </div>

                        <div className="mt-3 line-clamp-2 text-sm leading-6 text-slate-500">
                          {company.description || '暂无描述'}
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                          {matchReasons.length ? matchReasons.slice(0, 3).map((reason) => (
                            <span key={reason} className="rounded-full border border-[#E8E0D0] bg-white px-3 py-1 text-xs text-slate-600">
                              {reason}
                            </span>
                          )) : (
                            <span className="text-xs text-slate-400">暂无匹配理由，建议先补充洞察再推进外联。</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-start gap-3 lg:w-[180px] lg:items-end lg:self-stretch lg:justify-between">
                      <span className={`inline-flex min-w-[92px] justify-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${getProspectStatusBadgeClasses(company.status, 'strong')}`}>
                        {formatProspectStatus(company.status)}
                      </span>
                      <div className="grid gap-1.5 text-xs text-slate-400 lg:min-w-[170px] lg:pt-6">
                        <div className="grid grid-cols-[56px_1fr] items-center gap-2">
                          <span className="font-semibold text-slate-500 whitespace-nowrap">联系人</span>
                          <span className="font-semibold text-[#0B1B2B] lg:text-right">{contactCount} 人</span>
                        </div>
                        <div className="grid grid-cols-[56px_1fr] items-center gap-2">
                          <span className="font-semibold text-slate-500 whitespace-nowrap">寻找联系人</span>
                          <span className={`font-semibold lg:text-right ${getProspectTaskStateTextClasses(company.contactSearchStage)}`}>
                            {formatProspectTaskState(company.contactSearchStage, getProspectContactCompletedAt(company))}
                          </span>
                        </div>
                        <div className="grid grid-cols-[56px_1fr] items-center gap-2">
                          <span className="text-slate-500 whitespace-nowrap">背调简报</span>
                          <span className={`lg:text-right ${getProspectTaskStateTextClasses(company.dossierStage)}`}>
                            {formatProspectTaskState(company.dossierStage, getProspectDossierCompletedAt(company))}
                          </span>
                        </div>
                      </div>
                    </div>

                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>

      <Sheet
        open={Boolean(selectedCompany)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedCompany(null);
          }
        }}
      >
        <SheetContent className="w-full overflow-y-scroll border-l border-[#E8E0D0] bg-[#FFFDF8] px-0 [scrollbar-gutter:stable] sm:max-w-[880px] [&_button:not(:disabled)]:cursor-pointer" showCloseButton>
          <SheetHeader className="border-b border-[#E8E0D0] px-6 pb-3 pr-14 pt-6 text-left">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9A7A1C]">外联方案</div>
              <SheetTitle className="mt-1 text-[24px] font-bold tracking-tight text-[#0B1B2B]">
                {selectedCompany?.name || '跟进详情'}
              </SheetTitle>
              <SheetDescription className="mt-2 text-sm text-slate-500">
                {selectedCompany ? [selectedCompany.country, selectedCompany.city, selectedCompany.industry].filter(Boolean).join(' / ') || '查看客户画像、联系人和外联内容。' : '查看客户画像、联系人和外联内容。'}
              </SheetDescription>
            </div>
          </SheetHeader>

          {selectedCompany ? (
            <div className="space-y-3 px-6 pb-6 pt-2">
              <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-2 flex gap-1 w-full">
                <button
                  onClick={() => setActiveTab('info')}
                  className={`flex-1 min-w-0 py-2 rounded-xl text-sm font-medium transition-all truncate ${
                    activeTab === 'info'
                      ? 'bg-[#0B1220] text-[#D4AF37]'
                      : 'text-[#4A5568] hover:text-[#0B1B2B]'
                  }`}
                >
                  基本信息
                </button>
                <button
                  onClick={() => handleTabChange('contacts')}
                  className={`flex-1 min-w-0 py-2 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-1.5 truncate ${
                    activeTab === 'contacts'
                      ? 'bg-[#0B1220] text-[#D4AF37]'
                      : 'text-[#4A5568] hover:text-[#0B1B2B]'
                  }`}
                >
                  <Users size={13} />
                  联系人
                  {selectedCompanyContactCount > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                      activeTab === 'contacts' ? 'bg-[#D4AF37]/20 text-[#D4AF37]' : 'bg-slate-200 text-slate-500'
                    }`}>{selectedCompanyContactCount}</span>
                  )}
                </button>
                <button
                  onClick={() => handleTabChange('dossier')}
                  className={`flex-1 min-w-0 py-2 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-1.5 truncate ${
                    activeTab === 'dossier'
                      ? 'bg-[#0B1220] text-[#D4AF37]'
                      : 'text-[#4A5568] hover:text-[#0B1B2B]'
                  }`}
                >
                  <Shield size={13} />
                  背调简报
                </button>
                <button
                  onClick={() => handleTabChange('outreach')}
                  className={`flex-1 min-w-0 py-2 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-1.5 truncate ${
                    activeTab === 'outreach'
                      ? 'bg-[#0B1220] text-[#D4AF37]'
                      : 'text-[#4A5568] hover:text-[#0B1B2B]'
                  }`}
                >
                  <Sparkles size={13} />
                  外联方案
                </button>
              </div>

              {activeTab === 'info' && (
                /* Basic Info Tab */
                <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="w-12 h-12 bg-gradient-to-br from-[#D4AF37] to-[#D4AF37]/80 rounded-xl flex items-center justify-center">
                      <Building2 size={24} className="text-[#0B1B2B]" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-bold text-[#0B1B2B] text-lg">{selectedCompany.name}</h3>
                      <div className="flex items-center gap-2 mt-1">
                        {selectedCompany.tier && (
                          <span className={`text-xs px-2 py-0.5 rounded font-medium ${getTierStyle(selectedCompany.tier)}`}>
                            Tier {selectedCompany.tier}
                          </span>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded ${getStatusLabel(selectedCompany.status).color}`}>
                          {getStatusLabel(selectedCompany.status).label}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Task #140: AI Matching Insights */}
                  {(selectedMatchReasons.length > 0 || selectedCompany.approachAngle) && (
                    <div className="mb-6 p-4 bg-[#0B1220] rounded-xl border border-[#D4AF37]/30 shadow-[0_0_15px_rgba(212,175,55,0.05)]">
                      <div className="flex items-center gap-2 mb-3">
                        <Sparkles size={14} className="text-[#D4AF37]" />
                        <span className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider">AI 匹配洞察</span>
                      </div>
                      
                      {selectedMatchReasons.length > 0 && (
                        <div className="space-y-2 mb-4">
                          <p className="text-[10px] text-slate-400 font-medium uppercase tracking-tight">核心匹配理由:</p>
                          <div className="flex flex-wrap gap-2">
                            {selectedMatchReasons.map((reason, idx) => (
                              <div key={idx} className="flex items-center gap-1.5 bg-[#D4AF37]/10 border border-[#D4AF37]/20 px-2 py-1 rounded-md">
                                <Check size={10} className="text-[#D4AF37]" />
                                <span className="text-xs text-slate-200">{reason}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {selectedCompany.approachAngle && (
                        <div className="pt-3 border-t border-white/5">
                          <p className="text-[10px] text-slate-400 font-medium uppercase tracking-tight mb-1.5">建议切入点:</p>
                          <p className="text-xs text-slate-300 leading-relaxed italic">
                            &ldquo;{selectedCompany.approachAngle}&rdquo;
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Info Grid - 核心字段卡片 */}
                  <div className="space-y-3 mb-4">
                    {/* 网站 */}
                    {selectedCompany.website && (
                      <div className="flex items-start gap-3 p-3 bg-white rounded-lg border border-[#E8E0D0]">
                        <Globe size={16} className="text-[#D4AF37] mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] text-slate-400 mb-0.5">公司网站</p>
                          <a 
                            href={selectedCompany.website.startsWith('http') ? selectedCompany.website : `https://${selectedCompany.website}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-[#0B1B2B] hover:text-[#D4AF37] break-all"
                          >
                            {selectedCompany.website}
                          </a>
                        </div>
                      </div>
                    )}

                    {/* 国家 */}
                    {selectedCompany.country && (
                      <div className="flex items-start gap-3 p-3 bg-white rounded-lg border border-[#E8E0D0]">
                        <Globe size={16} className="text-[#D4AF37] mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] text-slate-400 mb-0.5">所在国家</p>
                          <p className="text-sm text-[#0B1B2B] font-medium">{selectedCompany.country}</p>
                        </div>
                      </div>
                    )}

                    {/* 联系人数量 */}
                    {(selectedCompany._count?.contacts ?? 0) > 0 && (
                      <div className="flex items-start gap-3 p-3 bg-white rounded-lg border border-[#E8E0D0]">
                        <Users size={16} className="text-[#D4AF37] mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] text-slate-400 mb-0.5">联系人</p>
                          <p className="text-sm text-[#0B1B2B] font-medium">{selectedCompany._count!.contacts} 人</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Industry + Description */}
                  {(selectedCompany.industry || selectedCompany.description) && (
                    <div className="mt-4 pt-4 border-t border-[#E8E0D0]">
                      {selectedCompany.industry && (
                        <div className={selectedCompany.description ? 'mb-5' : ''}>
                          <h4 className="text-xs text-slate-500 mb-2">行业</h4>
                          <p className="text-sm text-slate-600 leading-relaxed">
                            {selectedCompany.industry}
                          </p>
                        </div>
                      )}
                      {selectedCompany.description && (
                        <div>
                          <h4 className="text-xs text-slate-500 mb-2">公司简介</h4>
                          <p className="text-sm text-slate-600 leading-relaxed">
                            {selectedCompany.description}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {hasCompanyIntelligence && sourceCandidate ? (
                    <div className="mt-5 pt-5 border-t border-[#E8E0D0]">
                      <div className="flex items-center justify-between gap-3 mb-4">
                        <div>
                          <h4 className="text-base font-semibold text-[#0B1B2B]">公司情报</h4>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 sm:gap-5 pb-4 border-b border-[#EEE5D6]">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">最近发现</div>
                          <div className="mt-1 text-sm font-medium leading-5 text-[#27405D]">
                            {formatProspectTaskCompletedAt(sourceCandidate.lastDiscoveredAt)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">最近获取</div>
                          <div className="mt-1 text-sm font-medium leading-5 text-[#27405D]">
                            {formatProspectTaskCompletedAt(sourceCandidate.lastEnrichedAt)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FFFDF9] px-3.5 py-1.5 text-[13px] text-slate-600">
                          <span className="text-slate-400">来源渠道</span>
                          <span className="font-semibold text-[#0B1B2B]">{sourceCandidate.source || 'discovery'}</span>
                        </span>
                        {sourceCandidate.sourceUrl ? (
                          <a
                            href={sourceCandidate.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/35 bg-[#FFF8E8] px-3.5 py-1.5 text-[13px] text-[#9A7A1C] transition-colors hover:bg-[#FFF3D1]"
                          >
                            <span>查看源链接</span>
                            <ExternalLink size={13} />
                          </a>
                        ) : null}
                      </div>

                      <div className="mt-4 space-y-3">
                        <div>
                          <div className="flex items-center gap-2 text-sm text-slate-500 mb-2">
                            <Mail size={14} className="text-slate-400" />
                            <span>邮箱</span>
                          </div>
                          <div className="space-y-2">
                            {companyIntelligenceEmails.length > 0 ? (
                              companyIntelligenceEmails.map((email) => (
                                <div key={email} className="rounded-2xl border border-[#E8E0D0] bg-white px-4 py-3 text-[#0B1B2B]">
                                  {email}
                                </div>
                              ))
                            ) : renderProspectIntelEmptyState()}
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center gap-2 text-sm text-slate-500 mb-2">
                            <Phone size={14} className="text-slate-400" />
                            <span>电话</span>
                          </div>
                          <div className="space-y-2">
                            {companyIntelligencePhones.length > 0 ? (
                              companyIntelligencePhones.map((phone) => (
                                <div key={phone} className="rounded-2xl border border-[#E8E0D0] bg-white px-4 py-3 text-[#0B1B2B]">
                                  {phone}
                                </div>
                              ))
                            ) : renderProspectIntelEmptyState()}
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">商业机会</div>
                          {companyOpportunityItems.length > 0 ? (
                            <div className="mt-2 space-y-2">
                              {companyOpportunityItems.map((opp, index) => (
                                <div key={`${opp.title || 'opportunity'}-${index}`} className="rounded-2xl border border-[#E8E0D0] bg-white px-4 py-3 text-[#0B1B2B]">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-medium">{opp.title}</span>
                                    {opp.stage ? <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-600">{opp.stage}</span> : null}
                                  </div>
                                  {(opp.value || opp.deadline) ? (
                                    <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                                      {opp.value ? <span>价值: {opp.value}</span> : null}
                                      {opp.deadline ? <span>截止: {opp.deadline}</span> : null}
                                    </div>
                                  ) : null}
                                  {opp.relevance ? <p className="mt-1 text-xs leading-relaxed text-slate-600">{opp.relevance}</p> : null}
                                  {opp.sourceUrl ? (
                                    <div className="mt-2">
                                      <a
                                        href={opp.sourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A7A1C] hover:text-[#7D6217]"
                                      >
                                        <span>来源链接</span>
                                        <ExternalLink size={12} />
                                      </a>
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : renderProspectIntelEmptyState()}
                        </div>

                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">融资动态</div>
                          {companyFundingSummary ? (
                            <div className="mt-2 leading-6 text-slate-700">{companyFundingSummary}</div>
                          ) : renderProspectIntelEmptyState()}
                        </div>

                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">新闻舆情</div>
                          {companyNewsSummary ? (
                            <div className="mt-2 leading-6 text-slate-700">{companyNewsSummary}</div>
                          ) : renderProspectIntelEmptyState()}
                        </div>

                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">竞品态势</div>
                          {companyCompetitorsSummary ? (
                            <div className="mt-2 leading-6 text-slate-700">{companyCompetitorsSummary}</div>
                          ) : renderProspectIntelEmptyState()}
                        </div>
                      </div>
                    </div>
                  ) : null}

                </div>
              )}

              {activeTab === 'contacts' && (
                /* Contacts Tab */
                <div className="space-y-4">
                  {selectedCompany?.lastEnrichedAt ? (
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Users size={14} className="text-[#D4AF37]" />
                        <span>{new Date(selectedCompany.lastEnrichedAt).toLocaleString('zh-CN')}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        {showOverwriteContactsSwitch ? (
                          <label className="flex items-center gap-2 text-xs text-slate-500">
                            <Switch
                              checked={overwriteContactsOnSearch}
                              onCheckedChange={setOverwriteContactsOnSearch}
                              disabled={isManualEnrichingUi}
                            />
                            <span>覆盖联系人</span>
                          </label>
                        ) : null}
                        <button
                          type="button"
                          onClick={handleManualEnrich}
                          disabled={isManualEnrichingUi}
                          className="flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37] text-[#D4AF37] rounded-lg text-xs font-medium hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-50"
                        >
                          {isManualEnrichingUi ? (
                            <><Loader2 size={12} className="animate-spin" />寻找中</>
                          ) : (
                            <><RefreshCw size={12} />重新寻找</>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Users size={18} className="text-[#D4AF37]" />
                        <h4 className="font-bold text-[#0B1B2B]">联系人</h4>
                        <span className="text-xs text-slate-400">{selectedCompanyContactCount} 人</span>
                      </div>
                      <button
                        type="button"
                        onClick={openCreateForm}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#0B1220] rounded-lg text-xs font-medium hover:bg-[#C5A030] transition-colors"
                      >
                        <Plus size={13} />
                        添加联系人
                      </button>
                    </div>

                    {isLoadingContacts && (contactsLoadedCompanyId !== selectedCompanyId || isContactContentStale) ? (
                      <div className="flex items-center justify-center py-12">
                        <Loader2 size={20} className="animate-spin text-[#D4AF37]" />
                        <span className="text-xs text-slate-400 ml-2">正在加载联系人信息...</span>
                      </div>
                    ) : isManualEnrichingUi || isContactContentStale ? (
                      <div className="relative rounded-2xl overflow-hidden py-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)' }}>
                        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                        <div className="relative">
                          <Loader2 size={20} className="animate-spin text-[#D4AF37] mx-auto" />
                          <p className="mt-3 text-slate-300 text-sm">AI 正在为 {selectedCompany.name} 寻找联系人...</p>
                          <p className="text-xs text-slate-500 mt-1">完成后会自动刷新当前公司联系人列表</p>
                        </div>
                      </div>
                    ) : (
                    <>
                    {/* Contact Form */}
                    {showContactForm && (
                      <div className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-4 mb-4">
                      <h5 className="text-sm font-medium text-[#0B1B2B] mb-3">
                        {editingContact ? '编辑联系人' : '新增联系人'}
                      </h5>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] text-slate-500 mb-1 block">姓名 *</label>
                          <input
                            value={contactForm.name || ''}
                            onChange={e => setContactForm({ ...contactForm, name: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                            placeholder="联系人姓名"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 mb-1 block">职位</label>
                          <input
                            value={contactForm.role || ''}
                            onChange={e => setContactForm({ ...contactForm, role: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                            placeholder="如 VP of Sales"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 mb-1 block">邮箱</label>
                          <input
                            value={contactForm.email || ''}
                            onChange={e => setContactForm({ ...contactForm, email: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                            placeholder="email@example.com"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 mb-1 block">电话</label>
                          <input
                            value={contactForm.phone || ''}
                            onChange={e => setContactForm({ ...contactForm, phone: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                            placeholder="+1 xxx-xxx-xxxx"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 mb-1 block">部门</label>
                          <input
                            value={contactForm.department || ''}
                            onChange={e => setContactForm({ ...contactForm, department: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                            placeholder="如 Engineering"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 mb-1 block">职级</label>
                          <select
                            value={contactForm.seniority || ''}
                            onChange={e => setContactForm({ ...contactForm, seniority: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                          >
                            <option value="">选择职级</option>
                            <option value="C-level">C-level</option>
                            <option value="VP">VP</option>
                            <option value="Director">Director</option>
                            <option value="Manager">Manager</option>
                            <option value="Staff">Staff</option>
                          </select>
                        </div>
                        <div className="col-span-2">
                          <label className="text-[10px] text-slate-500 mb-1 block">LinkedIn</label>
                          <input
                            value={contactForm.linkedInUrl || ''}
                            onChange={e => setContactForm({ ...contactForm, linkedInUrl: e.target.value })}
                            className="w-full px-3 py-2 border border-[#E8E0D0] rounded-lg text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                            placeholder="https://linkedin.com/in/..."
                          />
                        </div>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <button
                          type="button"
                          onClick={editingContact ? handleUpdateContact : handleCreateContact}
                          disabled={!contactForm.name}
                          className="flex-1 py-2 bg-[#D4AF37] text-[#0B1220] rounded-xl text-xs font-medium hover:bg-[#C5A030] transition-colors disabled:opacity-50"
                        >
                          {editingContact ? '保存修改' : '添加'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setShowContactForm(false); setEditingContact(null); setContactForm({}); }}
                          className="px-4 py-2 border border-[#E8E0D0] rounded-xl text-xs text-slate-500 hover:text-slate-700 transition-colors"
                        >
                          取消
                        </button>
                      </div>
                      </div>
                    )}

                    {/* Contact List */}
                    {contacts.length === 0 ? (
                      <div className="relative rounded-2xl overflow-hidden py-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)' }}>
                      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                      <div className="relative">
                        <div className="w-12 h-12 rounded-xl bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-3">
                          <Users size={24} className="text-[#D4AF37]" />
                        </div>
                        <p className="text-slate-300 text-sm">暂无联系人</p>
                        <p className="text-xs text-slate-500 mt-1">搜索决策者联系人，或手动添加</p>
                        <button
                          type="button"
                          onClick={handleManualEnrich}
                          disabled={isManualEnrichingUi}
                          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#D4AF37] px-6 py-2.5 text-sm font-medium text-[#0B1220] transition-colors hover:bg-[#C5A030] disabled:opacity-50"
                        >
                          {isManualEnrichingUi ? (
                            <><Loader2 size={14} className="animate-spin" />寻找中...</>
                          ) : isContactQueued ? (
                            <><Users size={14} />立即寻找联系人</>
                          ) : (
                            <><Users size={14} />寻找联系人</>
                          )}
                        </button>
                        {isContactQueued ? (
                          <p className="mt-3 text-[11px] font-medium text-sky-300">当前任务已排队，可手动立即执行，无需等待队列。</p>
                        ) : null}
                        {enrichResult?.count !== undefined ? (
                          <p className="mt-3 text-[11px] font-medium text-emerald-400">已识别 {enrichResult.count} 位联系人，新增入库 {enrichResult.createdCount ?? 0} 位</p>
                        ) : null}
                        {enrichResult?.error ? (
                          <p className="mt-3 text-[11px] font-medium text-red-400">{enrichResult.error}</p>
                        ) : null}
                      </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                      {contacts.map(contact => (
                        <div key={contact.id} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-4 group">
                          <div className="flex items-start justify-between">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="font-medium text-sm text-[#0B1B2B]">{contact.name}</span>
                                {contact.seniority && (
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${getSeniorityStyle(contact.seniority)}`}>
                                    {contact.seniority}
                                  </span>
                                )}
                              </div>
                              {(contact.role || contact.department) && (
                                <p className="text-xs text-slate-500">
                                  {[contact.role, contact.department].filter(Boolean).join(' · ')}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-3 mt-2">
                                {contact.email && (
                                  <a href={`mailto:${contact.email}`} className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#D4AF37] transition-colors">
                                    <Mail size={11} />
                                    {contact.email}
                                  </a>
                                )}
                                {contact.phone && (
                                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                                    <Phone size={11} />
                                    {contact.phone}
                                  </span>
                                )}
                                {contact.linkedInUrl && (
                                  <a href={contact.linkedInUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] text-blue-500 hover:text-blue-600 transition-colors">
                                    <Linkedin size={11} />
                                    LinkedIn
                                  </a>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                onClick={() => openEditForm(contact)}
                                className="p-1.5 text-slate-400 hover:text-[#D4AF37] transition-colors"
                                title="编辑"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                onClick={() => handleDeleteContact(contact.id)}
                                className="p-1.5 text-slate-400 hover:text-red-500 transition-colors"
                                title="删除"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                      </div>
                    )}
                    </>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'outreach' && (
                /* Outreach Tab */
                <div className="space-y-4">
                  {isLoadingOutreachWorkspace && (outreachLoadedCompanyId !== selectedCompanyId || isOutreachContentStale) ? (
                    <div className="relative rounded-2xl overflow-hidden p-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
                      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                      <div className="relative">
                        <Loader2 size={40} className="text-[#D4AF37] mx-auto mb-4 animate-spin" />
                        <p className="text-slate-300">正在加载外联方案工作区...</p>
                        <p className="text-xs text-slate-500 mt-2">正在读取当前外联方案与外联记录</p>
                      </div>
                    </div>
                  ) : (
                  <>
                  {isGeneratingOutreach || isOutreachContentStale ? (
                    <div className="relative rounded-2xl overflow-hidden p-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
                      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                      <div className="relative">
                        <Loader2 size={40} className="text-[#D4AF37] mx-auto mb-4 animate-spin" />
                        <p className="text-slate-300">AI 正在为 {selectedCompany.name} 生成外联方案...</p>
                        <p className="text-xs text-slate-500 mt-2">基于企业画像和证据库定制化生成</p>
                      </div>
                    </div>
                  ) : outreachPack ? (
                    <>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <Shield size={14} className="text-[#D4AF37]" />
                          <span>{outreachPack.timestamp ? new Date(outreachPack.timestamp).toLocaleString('zh-CN') : '-'}</span>
                        </div>
                        <button
                          onClick={() => handleGenerateOutreach(selectedCompany)}
                          disabled={isGeneratingOutreach}
                          className="flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37] text-[#D4AF37] rounded-lg text-xs font-medium hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-50"
                        >
                          {isGeneratingOutreach ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                          {isGeneratingOutreach ? '生成中...' : '重新生成'}
                        </button>
                      </div>

                      {/* Opening Lines */}
                      <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                        <div className="flex items-center gap-2 mb-4">
                          <MessageSquare size={18} className="text-[#D4AF37]" />
                          <h4 className="font-bold text-[#0B1B2B]">开场白</h4>
                          <span className="text-xs text-slate-400 ml-auto">
                            {outreachPack.outreachPack.openings.length} 条
                          </span>
                        </div>
                        <div className="space-y-3">
                          {outreachPack.outreachPack.openings.map((opening, idx) => (
                            <div key={idx} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-4 relative group">
                              <p className="text-sm text-slate-700 leading-relaxed pr-16">{opening.text}</p>

                              <div className="absolute top-3 right-3 flex items-center gap-1">
                                <button
                                  onClick={() => handleCopy(opening.text, `opening-${idx}`)}
                                  className="cursor-pointer p-1.5 text-slate-400 hover:text-[#D4AF37] transition-colors"
                                  title="复制内容"
                                >
                                  {copiedId === `opening-${idx}` ? (
                                    <Check size={14} className="text-emerald-500" />
                                  ) : (
                                    <Copy size={14} />
                                  )}
                                </button>
                              </div>

                              {opening.evidenceIds.length > 0 && (
                                <div className="mt-3 pt-3 border-t border-[#E8E0D0] flex flex-wrap items-center gap-2 text-[10px] text-[#D4AF37]">
                                  <span>引用:</span>
                                  {opening.evidenceIds.map((evidenceId) => {
                                    const evidence = evidenceCache[evidenceId] ?? null;
                                    const evidenceMeta = evidenceMetaMap.get(evidenceId);
                                    return (
                                      <button
                                        key={`${idx}-${evidenceId}`}
                                        type="button"
                                        onClick={() => void handleOpenEvidence(evidenceId)}
                                        className="cursor-pointer rounded-full border border-[#E9D69B] bg-[#FFF8E3] px-2 py-0.5 text-[10px] font-medium text-[#B58512] transition-colors hover:border-[#D4AF37] hover:text-[#8F6912] disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        {evidence?.title || evidenceMeta?.label || evidenceId}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Email */}
                      <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                        <div className="flex items-center gap-2 mb-4">
                          <Mail size={18} className="text-[#D4AF37]" />
                          <h4 className="font-bold text-[#0B1B2B]">邮件</h4>
                          <span className="text-xs text-slate-400 ml-auto">
                            {emailContacts.length} 位联系人
                          </span>
                        </div>

                        {isGeneratingSelectedCompanyEmail ? (
                          <div className="rounded-xl border border-[#E8E0D0] bg-white px-6 py-10">
                            <div className="flex flex-col items-center justify-center text-center">
                              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF8E3] text-[#D4AF37]">
                                <Loader2 size={22} className="animate-spin" />
                              </div>
                              <p className="text-base font-medium text-[#0B1B2B]">AI 正在生成邮件内容</p>
                              <p className="mt-2 text-sm text-slate-500">
                                正在为当前选中的邮箱生成内容，请稍候。
                              </p>
                            </div>
                          </div>
                        ) : (
                          <>
                            {emailContacts.length > 0 && (
                              <div className="mb-3 flex flex-wrap gap-2">
                                {emailContacts.map(c => (
                                  <button
                                    key={c.id}
                                    onClick={() => setSelectedOutreachContactId(c.id)}
                                    className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                                      selectedEmailContact?.id === c.id
                                        ? 'bg-[#D4AF37] text-white border-[#D4AF37]'
                                        : 'bg-white text-[#D4AF37] border-[#D4AF37]/30 hover:border-[#D4AF37]'
                                    }`}
                                  >
                                    <Mail size={12} className="inline mr-1" />
                                    {getOutreachContactLabel(c, 'email')}
                                  </button>
                                ))}
                              </div>
                            )}

                            {emailContacts.length > 0 && !selectedEmailContact && (
                              <p className="mb-3 text-xs text-[#C8871A]">
                                请先选择一个联系人，再进行后续操作。
                              </p>
                            )}

                            {selectedEmailContact && (
                              <div className="bg-white rounded-xl border border-[#E8E0D0] p-4">
                                <div className="flex items-center justify-between mb-3 gap-4">
                                  <div className="text-sm text-slate-600 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="font-medium truncate">{getOutreachContactTitle(selectedEmailContact, 'email')}</span>
                                    </div>
                                    {isCompanyChannelContact(selectedEmailContact) ? (
                                      selectedEmailContact.email ? <p className="text-xs text-slate-400 mt-1 truncate">{selectedEmailContact.email}</p> : null
                                    ) : selectedEmailContact.role && (
                                      <p className="text-xs text-slate-400 mt-1 truncate">{selectedEmailContact.role}</p>
                                    )}
                                  </div>
                                  <button
                                    onClick={async () => {
                                      if (!selectedCompany) return;
                                      const previousDraft = emailDraft;
                                      const requestId = ++emailRequestIdRef.current;
                                      setIsGeneratingEmail(true);
                                      setEmailGeneratingCompanyId(selectedCompany.id);
                                      setDraftGenerationStatusForChannel('email', {
                                        channel: 'email',
                                        companyId: selectedCompany.id,
                                        isRunning: true,
                                        startedAt: emailDraftStatus?.startedAt ?? null,
                                        expiresAt: emailDraftStatus?.expiresAt ?? null,
                                        finishedAt: null,
                                        error: null,
                                        requestId: emailDraftStatus?.requestId ?? null,
                                        taskId: emailDraftStatus?.taskId ?? null,
                                      });
                                      setEmailDraft(null);
                                      setEmailError(null);
                                      try {
                                        const result = await withTimeout(
                                          generateOutreachDraft(
                                            undefined,
                                            selectedEmailContact.email || undefined,
                                            selectedCompany.id,
                                          ),
                                          LINKEDIN_DRAFT_TIMEOUT_MS,
                                          '邮件内容生成超时，请重试'
                                        );
                                        if (requestId !== emailRequestIdRef.current) return;
                                        if (result.status) {
                                          setDraftGenerationStatusForChannel('email', result.status);
                                        }
                                        if (result.success && result.draft) {
                                          setOutreachPack((current) => upsertEmailDraftInPack(current, selectedEmailContact, result.draft!));
                                          setEmailDraft(result.draft);
                                        } else {
                                          setEmailDraft(previousDraft);
                                          setEmailError(result.error || '邮件内容生成失败，请稍后重试。');
                                        }
                                      } catch (err) {
                                        if (requestId !== emailRequestIdRef.current) return;
                                        console.error('邮件内容生成异常:', err);
                                        setEmailDraft(previousDraft);
                                        setEmailError(err instanceof Error ? err.message : '邮件内容生成失败，请稍后重试。');
                                      } finally {
                                        if (requestId === emailRequestIdRef.current) {
                                          setIsGeneratingEmail(false);
                                          setEmailGeneratingCompanyId(null);
                                        }
                                      }
                                    }}
                                    disabled={isGeneratingSelectedCompanyEmail}
                                    className="cursor-pointer flex items-center gap-1.5 text-xs bg-[#D4AF37] text-white px-3 py-1.5 rounded-lg hover:bg-[#B8941F] transition-colors disabled:opacity-50"
                                  >
                                    <Sparkles size={12} />
                                    生成内容
                                  </button>
                                </div>

                                {emailError && (
                                  <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                                    <p className="flex-1 leading-5">{emailError}</p>
                                    <button
                                      onClick={() => setEmailError(null)}
                                      className="text-red-400 transition-colors hover:text-red-600"
                                      aria-label="关闭邮件错误提示"
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                )}

                                {emailDraft && (
                                  <div className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] overflow-hidden">
                                    <div className="bg-[#F0EBD8] px-4 py-2 flex items-center justify-between gap-3">
                                      <div className="min-w-0">
                                        <span className="text-xs text-slate-500">主题:</span>
                                        <span className="text-sm font-medium text-[#0B1B2B] ml-2 break-words">{emailDraft.subject}</span>
                                      </div>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          onClick={() => {
                                            if (!selectedCompany) return;
                                            setPendingEmailSend({
                                              id: `email-draft-${selectedEmailContact.id}`,
                                              subject: emailDraft.subject,
                                              body: emailDraft.body,
                                              toEmail: selectedEmailContact.email || '',
                                              toName: selectedEmailContact.name,
                                              prospectCompanyId: selectedCompany.id,
                                            });
                                          }}
                                          disabled={isSendingEmail === `email-draft-${selectedEmailContact.id}`}
                                          className="cursor-pointer p-1.5 text-emerald-500 hover:text-emerald-600 transition-colors disabled:opacity-50"
                                          title="在线发送邮件"
                                          aria-label="在线发送邮件"
                                        >
                                          {emailSentId === `email-draft-${selectedEmailContact.id}` ? (
                                            <Check size={14} className="text-emerald-600" />
                                          ) : isSendingEmail === `email-draft-${selectedEmailContact.id}` ? (
                                            <Loader2 size={14} className="animate-spin" />
                                          ) : (
                                            <Send size={14} />
                                          )}
                                        </button>
                                        {selectedEmailContact.email && (
                                          <a
                                            href={buildMailtoHref(emailDraft, selectedEmailContact)}
                                            className="cursor-pointer p-1.5 text-slate-400 hover:text-[#D4AF37] transition-colors"
                                            title="客户端发送邮件"
                                            aria-label="客户端发送邮件"
                                          >
                                            <Mail size={14} />
                                          </a>
                                        )}
                                        <button
                                          onClick={() => handleCopy(`Subject: ${emailDraft.subject}\n\n${emailDraft.body}`, `email-draft-${selectedEmailContact.id}`)}
                                          className="cursor-pointer p-1.5 text-slate-400 hover:text-[#D4AF37] transition-colors"
                                          title="复制内容"
                                        >
                                          {copiedId === `email-draft-${selectedEmailContact.id}` && emailSentId !== `email-draft-${selectedEmailContact.id}` ? (
                                            <Check size={14} className="text-emerald-500" />
                                          ) : (
                                            <Copy size={14} />
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                    <div className="p-4">
                                      <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                                        {emailDraft.body}
                                      </p>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        )}

                        {/* 提示：无联系人邮箱 */}
                        {emailContacts.length === 0 && (
                          <p className="text-xs text-slate-500 mt-3 text-center">
                            请先在联系人Tab添加邮箱地址
                          </p>
                        )}
                      </div>

                      {/* WhatsApp Templates */}
                      <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                        <div className="flex items-center gap-2 mb-4">
                          <MessageCircle size={18} className="text-[#25D366]" />
                          <h4 className="font-bold text-[#0B1B2B]">WhatsApp 消息</h4>
                          <span className="text-xs text-slate-400 ml-auto">
                            {whatsappContacts.length} 位联系人
                          </span>
                        </div>

                        {isGeneratingSelectedCompanyWhatsapp ? (
                          <div className="rounded-[28px] border border-[#D7EEDB] bg-white px-6 py-10">
                            <div className="flex flex-col items-center justify-center text-center">
                              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#EFFFF1] text-[#25D366]">
                                <Loader2 size={22} className="animate-spin" />
                              </div>
                              <p className="text-base font-medium text-[#0B1B2B]">AI 正在生成 WhatsApp 内容</p>
                              <p className="mt-2 text-sm text-slate-500">
                                当前公司正在生成 WhatsApp 消息，请稍候。
                              </p>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* 联系人电话选择提示 */}
                            {whatsappContacts.length > 0 && (
                              <div className="mb-3 flex flex-wrap gap-2">
                                {whatsappContacts.map(c => (
                                  <button
                                    key={c.id}
                                    onClick={() => setSelectedOutreachContactId(c.id)}
                                    className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                                      selectedWhatsappContact?.id === c.id
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50/50'
                                    }`}
                                  >
                                    <Phone size={10} className="inline mr-1" />
                                    {getOutreachContactLabel(c, 'whatsapp')}
                                  </button>
                                ))}
                              </div>
                            )}

                            {whatsappContacts.length > 0 && !selectedWhatsappContact && (
                              <p className="mb-3 text-xs text-[#C8871A]">
                                请先选择一个联系人，再进行后续操作。
                              </p>
                            )}

                            {selectedWhatsappContact && (
                              <div className="rounded-[28px] border border-[#D7EEDB] bg-white p-5">
                            <div className="flex items-center justify-between gap-4 mb-4">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-sm text-slate-600">
                                  <span className="font-semibold text-[#0B1B2B] truncate">{getOutreachContactTitle(selectedWhatsappContact, 'whatsapp')}</span>
                                  {selectedWhatsappContact.phone && (
                                    <a
                                      href={`https://wa.me/${selectedWhatsappContact.phone.replace(/[^0-9]/g, '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label="打开 WhatsApp"
                                      title="打开 WhatsApp"
                                      className="inline-flex items-center text-[#25D366] hover:text-[#1EAE56]"
                                    >
                                      <ExternalLink size={12} />
                                    </a>
                                  )}
                                </div>
                                {isCompanyChannelContact(selectedWhatsappContact) ? (
                                  selectedWhatsappContact.phone ? <p className="text-xs text-slate-400 mt-1 truncate">{selectedWhatsappContact.phone}</p> : null
                                ) : selectedWhatsappContact.role && (
                                  <p className="text-xs text-slate-400 mt-1 truncate">{selectedWhatsappContact.role}</p>
                                )}
                              </div>
                              <button
                                onClick={async () => {
                                  if (!selectedCompany) return;
                                  const previousDraft = whatsappDraft;
                                  const requestId = ++whatsappRequestIdRef.current;
                                  setIsGeneratingWhatsapp(true);
                                  setWhatsappGeneratingCompanyId(selectedCompany.id);
                                  setDraftGenerationStatusForChannel('whatsapp', {
                                    channel: 'whatsapp',
                                    companyId: selectedCompany.id,
                                    isRunning: true,
                                    startedAt: whatsappDraftStatus?.startedAt ?? null,
                                    expiresAt: whatsappDraftStatus?.expiresAt ?? null,
                                    finishedAt: null,
                                    error: null,
                                    requestId: whatsappDraftStatus?.requestId ?? null,
                                    taskId: whatsappDraftStatus?.taskId ?? null,
                                  });
                                  setWhatsappDraft(null);
                                  setWhatsappError(null);
                                  try {
                                    const result = await withTimeout(
                                      generateWhatsAppDraft(
                                        undefined,
                                        selectedCompany.id,
                                        selectedWhatsappContact.phone || undefined,
                                      ),
                                      LINKEDIN_DRAFT_TIMEOUT_MS,
                                      'WhatsApp 内容生成超时，请重试'
                                    );
                                    if (requestId !== whatsappRequestIdRef.current) return;
                                    if (result.status) {
                                      setDraftGenerationStatusForChannel('whatsapp', result.status);
                                    }
                                    if (result.success && result.draft) {
                                      setOutreachPack((current) => upsertWhatsappDraftInPack(current, selectedWhatsappContact, result.draft!));
                                      setWhatsappDraft(result.draft);
                                    } else {
                                      setWhatsappDraft(previousDraft);
                                      setWhatsappError(result.error || 'WhatsApp 内容生成失败，请稍后重试。');
                                    }
                                  } catch (err) {
                                    if (requestId !== whatsappRequestIdRef.current) return;
                                    console.error('WhatsApp 内容生成异常:', err);
                                    setWhatsappDraft(previousDraft);
                                    setWhatsappError(err instanceof Error ? err.message : 'WhatsApp 内容生成失败，请稍后重试。');
                                  } finally {
                                    if (requestId === whatsappRequestIdRef.current) {
                                      setIsGeneratingWhatsapp(false);
                                      setWhatsappGeneratingCompanyId(null);
                                    }
                                  }
                                }}
                                disabled={isGeneratingSelectedCompanyWhatsapp}
                                className="cursor-pointer flex shrink-0 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1EAE56] disabled:opacity-50"
                              >
                                <Sparkles size={12} />
                                生成内容
                              </button>
                            </div>

                            {whatsappError && !isGeneratingSelectedCompanyWhatsapp && (
                              <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                                <p className="flex-1 leading-5">{whatsappError}</p>
                                <button
                                  onClick={() => setWhatsappError(null)}
                                  className="text-red-400 transition-colors hover:text-red-600"
                                  aria-label="关闭 WhatsApp 错误提示"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            )}

                            {whatsappDraft ? (
                              <>
                                <div className="rounded-3xl bg-[linear-gradient(135deg,#EFFFF1_0%,#DFF8C8_100%)] px-5 py-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]">
                                  <p className="text-[15px] leading-8 text-[#1F2937] whitespace-pre-wrap">
                                    {whatsappDraft.message}
                                  </p>
                                </div>
                                <div className="mt-4 flex flex-wrap items-center gap-2">
                                  <button
                                    onClick={() => void handleCopy(whatsappDraft.message, `whatsapp-draft-${selectedWhatsappContact.id}`)}
                                    className={`cursor-pointer flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium transition-colors ${
                                      copiedId === `whatsapp-draft-${selectedWhatsappContact.id}`
                                        ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                        : 'bg-white text-[#128C7E] border border-[#25D366]/30 hover:border-[#25D366]'
                                    }`}
                                  >
                                    {copiedId === `whatsapp-draft-${selectedWhatsappContact.id}` ? (
                                      <Check size={12} />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                    {copiedId === `whatsapp-draft-${selectedWhatsappContact.id}` ? '已复制' : '复制消息'}
                                  </button>
                                  {selectedWhatsappContact.phone && (
                                    <a
                                      href={`https://wa.me/${selectedWhatsappContact.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(whatsappDraft.message)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="flex items-center gap-1.5 rounded-full bg-[#25D366] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1EAE56]"
                                    >
                                      <ExternalLink size={12} />
                                      打开 WhatsApp
                                    </a>
                                  )}
                                </div>
                              </>
                            ) : null}
                          </div>
                        )}
                          </>
                        )}

                        {whatsappContacts.length === 0 && (
                          <p className="text-xs text-slate-500 mt-3 text-center">
                            请先在联系人Tab添加电话号码
                          </p>
                        )}
                      </div>

                      {/* v2.0: LinkedIn DM - 从候选池迁移 */}
                      {linkedInContacts.length > 0 && (
                        <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                          <div className="flex items-center gap-2 mb-4">
                            <Linkedin size={18} className="text-[#0A66C2]" />
                            <h4 className="font-bold text-[#0B1B2B]">LinkedIn DM</h4>
                            <span className="text-xs text-slate-400 ml-auto">
                              {linkedInContacts.length} 位联系人
                            </span>
                          </div>

                          {isGeneratingSelectedCompanyLinkedIn ? (
                            <div className="rounded-xl border border-[#E8E0D0] bg-white px-6 py-10">
                              <div className="flex flex-col items-center justify-center text-center">
                                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#EAF3FF] text-[#0A66C2]">
                                  <Loader2 size={22} className="animate-spin" />
                                </div>
                                <p className="text-base font-medium text-[#0B1B2B]">AI 正在生成 LinkedIn DM</p>
                                <p className="mt-2 text-sm text-slate-500">
                                  当前公司正在生成 LinkedIn 私信，请稍候。
                                </p>
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* 联系人选择 */}
                              <div className="mb-3 flex flex-wrap gap-2">
                                {linkedInContacts.map(c => (
                                  <button
                                    key={c.id}
                                    onClick={() => setSelectedOutreachContactId(c.id)}
                                    className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                                      selectedLinkedInContact?.id === c.id
                                        ? 'bg-[#0A66C2] text-white border-[#0A66C2]'
                                        : 'bg-white text-[#0A66C2] border-[#0A66C2]/30 hover:border-[#0A66C2]'
                                    }`}
                                  >
                                    <Linkedin size={12} className="inline mr-1" />
                                    {c.name}
                                    {c.role && <span className="ml-1 opacity-70">({c.role})</span>}
                                  </button>
                                ))}
                              </div>

                              {linkedInContacts.length > 0 && !selectedLinkedInContact && (
                                <p className="mb-3 text-xs text-[#C8871A]">
                                  请先选择一个联系人，再进行后续操作。
                                </p>
                              )}

                              {/* 草稿生成 */}
                              {selectedLinkedInContact && (
                                <div className="bg-white rounded-xl border border-[#E8E0D0] p-4">
                              <div className="flex items-center justify-between mb-3">
                                <div className="text-sm text-slate-600 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium truncate">{selectedLinkedInContact.name}</span>
                                    {selectedLinkedInContact.linkedInUrl && (
                                      <a
                                        href={selectedLinkedInContact.linkedInUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label="打开 LinkedIn"
                                        title="打开 LinkedIn"
                                        className="inline-flex items-center text-[#0A66C2] hover:text-[#004182]"
                                      >
                                        <ExternalLink size={12} />
                                      </a>
                                    )}
                                  </div>
                                  {selectedLinkedInContact.role && (
                                    <p className="text-xs text-slate-400 mt-1 truncate">{selectedLinkedInContact.role}</p>
                                  )}
                                </div>
                                <button
                                  onClick={async () => {
                                    if (!selectedCompany) return;
                                    const previousDraft = linkedInDraft;
                                    const requestId = ++linkedInRequestIdRef.current;
                                    setIsGeneratingLinkedIn(true);
                                    setLinkedInGeneratingCompanyId(selectedCompany.id);
                                    setDraftGenerationStatusForChannel('linkedin', {
                                      channel: 'linkedin',
                                      companyId: selectedCompany.id,
                                      isRunning: true,
                                      startedAt: linkedInDraftStatus?.startedAt ?? null,
                                      expiresAt: linkedInDraftStatus?.expiresAt ?? null,
                                      finishedAt: null,
                                      error: null,
                                      requestId: linkedInDraftStatus?.requestId ?? null,
                                      taskId: linkedInDraftStatus?.taskId ?? null,
                                    });
                                    setLinkedInDraft(null);
                                    setLinkedInError(null);
                                    try {
                                      const result = await withTimeout(
                                        generateLinkedInDraft(
                                          undefined,
                                          selectedCompany.id,
                                          selectedLinkedInContact.linkedInUrl || undefined,
                                        ),
                                        LINKEDIN_DRAFT_TIMEOUT_MS,
                                        'LinkedIn 草稿生成超时，请重试'
                                      );
                                      if (requestId !== linkedInRequestIdRef.current) return;
                                      if (result.status) {
                                        setDraftGenerationStatusForChannel('linkedin', result.status);
                                      }
                                      if (result.success && result.draft) {
                                        setOutreachPack((current) => upsertLinkedInDraftInPack(current, selectedLinkedInContact, result.draft!));
                                        setLinkedInDraft(result.draft);
                                      } else {
                                        setLinkedInDraft(previousDraft);
                                        setLinkedInError(result.error || 'LinkedIn 草稿生成失败，请稍后重试。');
                                      }
                                    } catch (err) {
                                      if (requestId !== linkedInRequestIdRef.current) return;
                                      console.error('LinkedIn DM 生成异常:', err);
                                      setLinkedInDraft(previousDraft);
                                      setLinkedInError(err instanceof Error ? err.message : 'LinkedIn 草稿生成失败，请稍后重试。');
                                    } finally {
                                      if (requestId === linkedInRequestIdRef.current) {
                                        setIsGeneratingLinkedIn(false);
                                        setLinkedInGeneratingCompanyId(null);
                                      }
                                    }
                                  }}
                                  disabled={isGeneratingSelectedCompanyLinkedIn}
                                  className="cursor-pointer flex items-center gap-1.5 text-xs bg-[#0A66C2] text-white px-3 py-1.5 rounded-lg hover:bg-[#004182] transition-colors disabled:opacity-50"
                                >
                                  <Sparkles size={12} />
                                  生成内容
                                </button>
                              </div>

                              {linkedInError && !isGeneratingSelectedCompanyLinkedIn && (
                                <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                                  <p className="flex-1 leading-5">{linkedInError}</p>
                                  <button
                                    onClick={() => setLinkedInError(null)}
                                    className="text-red-400 transition-colors hover:text-red-600"
                                    aria-label="关闭 LinkedIn 错误提示"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              )}

                              {/* 草稿内容 */}
                              {linkedInDraft && (
                                <div className="bg-[#F7F3E8] rounded-lg p-3 mb-3">
                                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                                    {linkedInDraft.message}
                                  </p>
                                </div>
                              )}

                              {/* 操作按钮 */}
                              {linkedInDraft && (
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => void handleCopy(linkedInDraft.message, 'linkedin-draft')}
                                    className={`cursor-pointer flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors ${
                                      copiedId === 'linkedin-draft'
                                        ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                        : 'bg-white text-[#0A66C2] border border-[#0A66C2]/30 hover:border-[#0A66C2]'
                                    }`}
                                  >
                                    {copiedId === 'linkedin-draft' ? (
                                      <Check size={12} />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                    {copiedId === 'linkedin-draft' ? '已复制' : '复制消息'}
                                  </button>
                                  <a
                                    href={selectedLinkedInContact.linkedInUrl || ''}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-1.5 text-xs bg-[#0A66C2] text-white px-3 py-1.5 rounded-lg hover:bg-[#004182] transition-colors"
                                  >
                                    <ExternalLink size={12} />
                                    打开 LinkedIn
                                  </a>
                                </div>
                              )}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {/* Phone Outreach */}
                      {contacts.filter(c => c.phone).length > 0 && (
                        <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                          <div className="flex items-center gap-2 mb-4">
                            <PhoneCall size={18} className="text-[#D4AF37]" />
                            <h4 className="font-bold text-[#0B1B2B]">电话外联</h4>
                          </div>
                          <div className="space-y-3">
                            {contacts.filter(c => c.phone).map(contact => (
                              <div key={contact.id} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-4">
                                <div className="flex items-center justify-between mb-2">
                                  <div>
                                    <span className="text-sm font-medium text-[#0B1B2B]">{contact.name}</span>
                                    {contact.role && <span className="text-xs text-slate-500 ml-2">{contact.role}</span>}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <a
                                      href={`tel:${contact.phone}`}
                                      className="flex items-center gap-1 text-xs bg-[#D4AF37] text-white px-3 py-1.5 rounded-lg hover:bg-[#B8973B] transition-colors"
                                    >
                                      <Phone size={12} />
                                      {contact.phone}
                                    </a>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Follow-up Playbook */}
                      {outreachPack.outreachPack.playbook.length > 0 && (
                        <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                          <div className="flex items-center gap-2 mb-4">
                            <FileText size={18} className="text-[#D4AF37]" />
                            <h4 className="font-bold text-[#0B1B2B]">跟进剧本</h4>
                          </div>
                          <div className="space-y-4">
                            {outreachPack.outreachPack.playbook.map((entry, idx) => (
                              <div key={idx} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-4">
                                <div className="flex items-center gap-2 mb-2">
                                  <span className={`text-xs px-2 py-0.5 rounded font-medium ${
                                    entry.replyType === 'interested' ? 'bg-emerald-100 text-emerald-700' :
                                    entry.replyType === 'need_info' ? 'bg-blue-100 text-blue-700' :
                                    entry.replyType === 'price_sensitive' ? 'bg-amber-100 text-amber-700' :
                                    entry.replyType === 'not_relevant' ? 'bg-red-100 text-red-700' :
                                    'bg-slate-100 text-slate-700'
                                  }`}>
                                    {entry.replyType}
                                  </span>
                                  <span className="text-xs text-slate-500">→ 目标: {entry.goal}</span>
                                </div>
                                <p className="text-sm text-slate-700 leading-relaxed mb-3">
                                  {entry.responseTemplate}
                                </p>
                                {entry.nextStepTasks.length > 0 && (
                                  <div className="flex flex-wrap gap-2">
                                    {entry.nextStepTasks.map((task, tIdx) => (
                                      <span key={tIdx} className="text-[10px] px-2 py-1 bg-[#F0EBD8] rounded text-slate-600">
                                        {task}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Warnings */}
                      {outreachPack.outreachPack.warnings.length > 0 && (
                        <div className="bg-amber-50 rounded-xl border border-amber-200 p-4">
                          <div className="flex items-center gap-2 mb-2">
                            <AlertCircle size={16} className="text-amber-600" />
                            <h4 className="font-medium text-amber-800 text-sm">合规提醒</h4>
                          </div>
                          <ul className="space-y-1">
                            {outreachPack.outreachPack.warnings.map((warning, idx) => (
                              <li key={idx} className="text-xs text-amber-700">• {warning}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="relative rounded-2xl overflow-hidden p-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
                      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                      <div className="relative">
                        <div className="w-16 h-16 rounded-2xl bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
                          <Sparkles size={32} className="text-[#D4AF37]" />
                        </div>
                        <p className="text-slate-300">点击「生成个性化外联方案」开始</p>
                        <p className="text-xs text-slate-500 mt-2">AI 将根据客户画像和你的企业证据库生成定制化外联内容</p>
                        <button
                          onClick={() => handleGenerateOutreach(selectedCompany)}
                          className="mt-4 px-6 py-2.5 bg-[#D4AF37] text-[#0B1220] rounded-xl text-sm font-medium hover:bg-[#C5A030] transition-colors inline-flex items-center gap-2"
                        >
                          <Sparkles size={14} />
                          生成外联方案
                        </button>
                      </div>
                    </div>
                  )}
                  </>
                  )}
                </div>
              )}

              {activeTab === 'dossier' && (
                /* Dossier Tab - 背调简报 */
                <div className="space-y-4">
                  {isLoadingDossierWorkspace && (dossierLoadedCompanyId !== selectedCompanyId || isDossierContentStale) ? (
                    <div className="relative rounded-2xl overflow-hidden p-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
                      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                      <div className="relative">
                        <Loader2 size={40} className="text-[#D4AF37] mx-auto mb-4 animate-spin" />
                        <p className="text-slate-300">正在加载背调简报...</p>
                        <p className="text-xs text-slate-500 mt-2">正在读取当前内容和状态信息</p>
                      </div>
                    </div>
                  ) : isGeneratingDossier || isDossierContentStale ? (
                    <div className="relative rounded-2xl overflow-hidden p-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
                      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                      <div className="relative">
                        <Loader2 size={40} className="text-[#D4AF37] mx-auto mb-4 animate-spin" />
                        <p className="text-slate-300">AI 正在为 {selectedCompany.name} 生成背调简报...</p>
                        <p className="text-xs text-slate-500 mt-2">基于已采集数据综合分析</p>
                      </div>
                    </div>
                  ) : dossierData?.content ? (
                    <>
                      {/* Version indicator */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <Shield size={14} className="text-[#D4AF37]" />
                          <span>{new Date(dossierData.createdAt).toLocaleString('zh-CN')}</span>
                        </div>
                        <button
                          onClick={handleGenerateDossier}
                          disabled={isGeneratingDossier}
                          className="flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37] text-[#D4AF37] rounded-lg text-xs font-medium hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-50"
                        >
                          {isGeneratingDossier ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                          {isGeneratingDossier ? '生成中...' : '重新生成'}
                        </button>
                      </div>

                      {(() => {
                        const dossier = (dossierData.content as Record<string, unknown>).dossier as Record<string, unknown> | undefined
                          ?? dossierData.content as Record<string, unknown>;

                        const renderDataGaps = (gaps: string[] | undefined) => {
                          if (!gaps || gaps.length === 0) return null;
                          return (
                            <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-[#E8E0D0]">
                              {gaps.map((gap, i) => (
                                <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-200">
                                  {gap}
                                </span>
                              ))}
                            </div>
                          );
                        };

                        const companyOverview = dossier.companyOverview as { summary?: string; keyFacts?: Array<{ label: string; value: string }>; dataGaps?: string[] } | undefined;
                        const decisionMakers = dossier.decisionMakerAnalysis as { contacts?: Array<{ name: string; role: string; seniority: string; influence: string; approachAngle: string }>; orgStructureInsight?: string; dataGaps?: string[] } | undefined;
                        const bizOpps = dossier.businessOpportunities as { opportunities?: Array<{ title: string; stage: string; value: string; deadline: string; relevance: string }>; dataGaps?: string[] } | undefined;
                        const intel = dossier.intelligenceSummary as { funding?: string; news?: string; competitors?: string; dataGaps?: string[] } | undefined;
                        const matchAnalysis = dossier.matchAnalysis as {
                          overallScore?: number | null;
                          matchReasons?: string[] | string;
                          relevanceInsights?: string[] | string;
                          dataGaps?: string[];
                        } | undefined;
                        const riskAlerts = dossier.riskAlerts as Array<{ risk: string; severity: string; basis: string }> | undefined;
                        const approach = dossier.recommendedApproach as { nextSteps?: Array<{ action: string; priority: string; rationale: string }>; talkingPoints?: string[]; avoidTopics?: string[] } | undefined;
                        const matchReasons = Array.isArray(matchAnalysis?.matchReasons)
                          ? matchAnalysis.matchReasons
                          : (typeof matchAnalysis?.matchReasons === 'string' && matchAnalysis.matchReasons.trim() ? [matchAnalysis.matchReasons.trim()] : []);
                        const relevanceInsights = Array.isArray(matchAnalysis?.relevanceInsights)
                          ? matchAnalysis.relevanceInsights
                          : (typeof matchAnalysis?.relevanceInsights === 'string' && matchAnalysis.relevanceInsights.trim() ? [matchAnalysis.relevanceInsights.trim()] : []);
                        const normalizedOverallScore = matchAnalysis?.overallScore == null
                          ? null
                          : (matchAnalysis.overallScore > 1 ? matchAnalysis.overallScore / 100 : matchAnalysis.overallScore);
                        const dossierOpportunityItems = Array.isArray(bizOpps?.opportunities)
                          ? bizOpps.opportunities.filter((opp) => opp && String(opp.title || '').trim())
                          : [];
                        const dossierFundingSummary = normalizeProspectIntelligenceText(intel?.funding);
                        const dossierNewsSummary = normalizeProspectIntelligenceText(intel?.news);
                        const dossierCompetitorsSummary = normalizeProspectIntelligenceText(intel?.competitors);

                        return (
                          <>
                            {/* 1. 公司概况 */}
                            {companyOverview && (
                              <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                                <div className="flex items-center gap-2 mb-3">
                                  <Building2 size={18} className="text-[#D4AF37]" />
                                  <h4 className="font-bold text-[#0B1B2B]">公司概况</h4>
                                </div>
                                {companyOverview.summary && (
                                  <p className="text-sm text-slate-700 leading-relaxed mb-3">{companyOverview.summary}</p>
                                )}
                                {companyOverview.keyFacts && companyOverview.keyFacts.length > 0 && (
                                  <div className="grid grid-cols-2 gap-2">
                                    {companyOverview.keyFacts.map((fact, i) => (
                                      <div key={i} className="bg-[#FFFCF7] rounded-lg border border-[#E8E0D0] px-3 py-2">
                                        <div className="text-[10px] text-slate-400">{fact.label}</div>
                                        <div className="text-sm font-medium text-[#0B1B2B]">{fact.value}</div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {renderDataGaps(companyOverview.dataGaps)}
                              </div>
                            )}

                            {/* 2. 决策者分析 */}
                            {decisionMakers && (
                              <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                                <div className="flex items-center gap-2 mb-3">
                                  <Users size={18} className="text-[#D4AF37]" />
                                  <h4 className="font-bold text-[#0B1B2B]">决策者分析</h4>
                                </div>
                                {decisionMakers.contacts && decisionMakers.contacts.length > 0 ? (
                                  <div className="space-y-2 mb-3">
                                    {decisionMakers.contacts.map((c, i) => (
                                      <div key={i} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-3">
                                        <div className="flex items-center gap-2 mb-1">
                                          <span className="font-medium text-sm text-[#0B1B2B]">{c.name}</span>
                                          {c.seniority && (
                                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${getSeniorityStyle(c.seniority)}`}>{c.seniority}</span>
                                          )}
                                        </div>
                                        <p className="text-xs text-slate-500">{c.role}</p>
                                        {c.influence && <p className="text-xs text-slate-600 mt-1">影响力: {c.influence}</p>}
                                        {c.approachAngle && <p className="text-xs text-[#D4AF37] mt-1">接触策略: {c.approachAngle}</p>}
                                      </div>
                                    ))}
                                  </div>
                                ) : null}
                                {decisionMakers.orgStructureInsight && (
                                  <p className="text-sm text-slate-600 leading-relaxed">{decisionMakers.orgStructureInsight}</p>
                                )}
                                {renderDataGaps(decisionMakers.dataGaps)}
                              </div>
                            )}

                            {/* 3. 商业机会 */}
                            <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                              <div className="flex items-center gap-2 mb-3">
                                <Target size={18} className="text-[#D4AF37]" />
                                <h4 className="font-bold text-[#0B1B2B]">商业机会</h4>
                              </div>
                              {dossierOpportunityItems.length > 0 ? (
                                <div className="space-y-2">
                                  {dossierOpportunityItems.map((opp, i) => (
                                    <div key={i} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-3">
                                      <div className="flex items-center gap-2 mb-1">
                                        <span className="text-sm font-medium text-[#0B1B2B]">{opp.title}</span>
                                        {opp.stage ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-600">{opp.stage}</span> : null}
                                      </div>
                                      {(opp.value || opp.deadline) ? (
                                        <div className="flex items-center gap-4 text-xs text-slate-500">
                                          {opp.value ? <span>价值: {opp.value}</span> : null}
                                          {opp.deadline ? <span>截止: {opp.deadline}</span> : null}
                                        </div>
                                      ) : null}
                                      {opp.relevance ? <p className="text-xs text-slate-600 mt-1">{opp.relevance}</p> : null}
                                    </div>
                                  ))}
                                </div>
                              ) : renderProspectIntelEmptyState()}
                              {renderDataGaps(bizOpps?.dataGaps)}
                            </div>

                            {/* 4. 情报摘要 */}
                            <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                              <div className="flex items-center gap-2 mb-3">
                                <TrendingUp size={18} className="text-[#D4AF37]" />
                                <h4 className="font-bold text-[#0B1B2B]">情报摘要</h4>
                              </div>
                              <div className="space-y-3">
                                <div>
                                  <h5 className="text-xs font-medium text-slate-500 mb-1">融资动态</h5>
                                  {dossierFundingSummary ? (
                                    <p className="text-sm text-slate-700 leading-relaxed">{dossierFundingSummary}</p>
                                  ) : renderProspectIntelEmptyState()}
                                </div>
                                <div>
                                  <h5 className="text-xs font-medium text-slate-500 mb-1">新闻舆情</h5>
                                  {dossierNewsSummary ? (
                                    <p className="text-sm text-slate-700 leading-relaxed">{dossierNewsSummary}</p>
                                  ) : renderProspectIntelEmptyState()}
                                </div>
                                <div>
                                  <h5 className="text-xs font-medium text-slate-500 mb-1">竞品态势</h5>
                                  {dossierCompetitorsSummary ? (
                                    <p className="text-sm text-slate-700 leading-relaxed">{dossierCompetitorsSummary}</p>
                                  ) : renderProspectIntelEmptyState()}
                                </div>
                              </div>
                              {renderDataGaps(intel?.dataGaps)}
                            </div>

                            {/* 5. 匹配度分析 */}
                            {matchAnalysis && (
                              <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                                <div className="flex items-center gap-2 mb-3">
                                  <Star size={18} className="text-[#D4AF37]" />
                                  <h4 className="font-bold text-[#0B1B2B]">匹配度分析</h4>
                                  {normalizedOverallScore != null && (
                                    <span className="ml-auto text-lg font-bold text-[#D4AF37]">{Math.round(normalizedOverallScore * 100)}%</span>
                                  )}
                                </div>
                                {normalizedOverallScore != null && (
                                  <div className="w-full bg-[#E8E0D0] rounded-full h-2 mb-3">
                                    <div className="bg-[#D4AF37] h-2 rounded-full transition-all" style={{ width: `${Math.round(normalizedOverallScore * 100)}%` }} />
                                  </div>
                                )}
                                {matchReasons.length > 0 && (
                                  <div className="mb-2">
                                    <h5 className="text-xs font-medium text-slate-500 mb-1">匹配原因</h5>
                                    <ul className="space-y-1">
                                      {matchReasons.map((r, i) => (
                                        <li key={i} className="text-sm text-slate-700 flex items-start gap-2">
                                          <Check size={14} className="text-emerald-500 mt-0.5 shrink-0" />
                                          {r}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {relevanceInsights.length > 0 && (
                                  <div>
                                    <h5 className="text-xs font-medium text-slate-500 mb-1">关联洞察</h5>
                                    <ul className="space-y-1">
                                      {relevanceInsights.map((r, i) => (
                                        <li key={i} className="text-sm text-slate-600">- {r}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {renderDataGaps(matchAnalysis.dataGaps)}
                              </div>
                            )}

                            {/* 6. 风险提示 */}
                            {riskAlerts && riskAlerts.length > 0 && (
                              <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-6">
                                <div className="flex items-center gap-2 mb-3">
                                  <AlertCircle size={18} className="text-[#D4AF37]" />
                                  <h4 className="font-bold text-[#0B1B2B]">风险提示</h4>
                                </div>
                                <div className="space-y-2">
                                  {riskAlerts.map((alert, i) => (
                                    <div key={i} className={`rounded-xl border p-3 ${
                                      alert.severity === 'high' ? 'bg-red-50/60 border-red-200' :
                                      alert.severity === 'medium' ? 'bg-amber-50/60 border-amber-200' :
                                      'bg-emerald-50/60 border-emerald-200'
                                    }`}>
                                      <div className="flex items-center gap-2 mb-1">
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                          alert.severity === 'high' ? 'bg-red-100 text-red-700' :
                                          alert.severity === 'medium' ? 'bg-amber-100 text-amber-700' :
                                          'bg-emerald-100 text-emerald-700'
                                        }`}>
                                          {alert.severity === 'high' ? '高风险' : alert.severity === 'medium' ? '中风险' : '低风险'}
                                        </span>
                                      </div>
                                      <p className="text-sm text-slate-700">{alert.risk}</p>
                                      <p className="text-[11px] text-slate-500 mt-1">依据: {alert.basis}</p>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* 7. 建议策略 */}
                            {approach && (
                              <div className="bg-[#F7F3E8] rounded-2xl border-2 border-[#D4AF37]/30 p-6">
                                <div className="flex items-center gap-2 mb-3">
                                  <Sparkles size={18} className="text-[#D4AF37]" />
                                  <h4 className="font-bold text-[#0B1B2B]">建议策略</h4>
                                </div>
                                {approach.nextSteps && approach.nextSteps.length > 0 && (
                                  <div className="mb-3">
                                    <h5 className="text-xs font-medium text-slate-500 mb-2">下一步行动</h5>
                                    <div className="space-y-2">
                                      {approach.nextSteps.map((step, i) => (
                                        <div key={i} className="bg-[#FFFCF7] rounded-xl border border-[#E8E0D0] p-3 flex items-start gap-3">
                                          <span className="w-6 h-6 rounded-full bg-[#D4AF37]/10 text-[#D4AF37] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                                            {i + 1}
                                          </span>
                                          <div className="flex-1">
                                            <div className="flex items-center gap-2 mb-0.5">
                                              <span className="text-sm font-medium text-[#0B1B2B]">{step.action}</span>
                                              <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                                step.priority === 'high' ? 'bg-red-50 text-red-600' :
                                                step.priority === 'medium' ? 'bg-amber-50 text-amber-600' :
                                                'bg-slate-100 text-slate-500'
                                              }`}>{step.priority === 'high' ? '优先' : step.priority === 'medium' ? '建议' : '可选'}</span>
                                            </div>
                                            <p className="text-xs text-slate-500">{step.rationale}</p>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                {approach.talkingPoints && approach.talkingPoints.length > 0 && (
                                  <div className="mb-3">
                                    <h5 className="text-xs font-medium text-slate-500 mb-1">沟通要点</h5>
                                    <ul className="space-y-1">
                                      {approach.talkingPoints.map((t, i) => (
                                        <li key={i} className="text-sm text-slate-700 flex items-start gap-2">
                                          <Check size={14} className="text-[#D4AF37] mt-0.5 shrink-0" />
                                          {t}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {approach.avoidTopics && approach.avoidTopics.length > 0 && (
                                  <div>
                                    <h5 className="text-xs font-medium text-slate-500 mb-1">避免话题</h5>
                                    <div className="flex flex-wrap gap-1.5">
                                      {approach.avoidTopics.map((t, i) => (
                                        <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-red-50 text-red-500 border border-red-200">{t}</span>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                          </>
                        );
                      })()}
                    </>
                  ) : (
                    /* Dossier Empty State */
                    <div className="space-y-4">
                      {dossierStatus?.errorCode === 'CONTACT_SEARCH_REQUIRED' && (
                        <div className="rounded-2xl border border-blue-200 bg-blue-50/80 px-5 py-4 flex items-center gap-3">
                          <AlertCircle className="text-blue-500 shrink-0" size={20} />
                          <div>
                            <p className="text-sm font-semibold text-blue-700">需先寻找联系人</p>
                            <p className="text-sm text-blue-600 mt-0.5">当前公司尚未完成联系人搜索</p>
                          </div>
                        </div>
                      )}

                      {(dossierStatus?.errorCode === 'CANDIDATE_INTELLIGENCE_REQUIRED' || dossierStatus?.errorCode === 'CANDIDATE_ACTIVITY_REQUIRED' || dossierStatus?.errorCode === 'CANDIDATE_CONTEXT_REQUIRED') && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-5 py-4 flex items-center gap-3">
                          <AlertCircle className="text-amber-500 shrink-0" size={20} />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-amber-700">需先获取候选情报</p>
                            <p className="text-sm text-amber-600 mt-0.5">{dossierBlockingSummary}</p>
                          </div>
                          {selectedCompany?.sourceCandidateId ? (
                            <button
                              type="button"
                              onClick={handleTriggerCandidateIntelligence}
                              disabled={isTriggeringCandidateEnrich}
                              className="shrink-0 inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-white/80 px-4 py-2 text-sm font-medium text-amber-700 transition-colors hover:bg-amber-100 disabled:opacity-50"
                            >
                              {isTriggeringCandidateEnrich ? (
                                <><Loader2 size={14} className="animate-spin" />获取中...</>
                              ) : (
                                <><Sparkles size={14} />获取情报</>
                              )}
                            </button>
                          ) : null}
                        </div>
                      )}

                      <div className="relative rounded-2xl overflow-hidden p-12 text-center" style={{ background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)', boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45)' }}>
                        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)' }} />
                        <div className="relative">
                          <div className="w-16 h-16 rounded-2xl bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
                            <Shield size={32} className="text-[#D4AF37]" />
                          </div>
                          <p className="text-slate-300">AI 背调评估简报</p>
                          <p className="text-xs text-slate-500 mt-2">基于已采集数据综合分析</p>
                          <button
                            onClick={handleGenerateDossier}
                            disabled={isGeneratingDossier}
                            className="mt-4 px-6 py-2.5 bg-[#D4AF37] text-[#0B1220] rounded-xl text-sm font-medium hover:bg-[#C5A030] transition-colors inline-flex items-center gap-2 disabled:opacity-50"
                          >
                            {isGeneratingDossier ? (
                              <><Loader2 size={14} className="animate-spin" />生成中...</>
                            ) : isDossierQueued ? (
                              <><Shield size={14} />立即生成背调简报</>
                            ) : (
                              <><Shield size={14} />生成背调简报</>
                            )}
                          </button>
                          {isDossierQueued ? (
                            <p className="mt-3 text-[11px] font-medium text-sky-300">当前任务已排队，可手动立即生成，无需等待队列。</p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={Boolean(pendingEmailSend)} onOpenChange={(open) => !open && setPendingEmailSend(null)}>
        <DialogContent className="max-w-md overflow-hidden rounded-3xl border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="px-6 py-5">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认发送这封邮件？</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-600">
                请确认收件人和标题无误，确认后将立即发送。
              </DialogDescription>
            </DialogHeader>

            <div className="mt-4 space-y-3 rounded-2xl border border-[#E8E0D0] bg-[#FFFCF7] p-4 text-sm text-slate-700">
              <div>
                <span className="text-slate-500">收件人：</span>
                <span className="font-medium text-[#0B1B2B]">{pendingEmailSend?.toEmail || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500">标题：</span>
                <span className="font-medium text-[#0B1B2B]">{pendingEmailSend?.subject || '-'}</span>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t border-[#EFE5D2] bg-[#FFFCF6] px-6 py-4 sm:justify-end">
            <Button variant="outline" className="cursor-pointer" onClick={() => setPendingEmailSend(null)} disabled={Boolean(isSendingEmail)}>
              取消
            </Button>
            <Button className="cursor-pointer bg-[#D4AF37] text-[#0B1B2B] hover:bg-[#C5A030]" onClick={() => void confirmSendEmail()} disabled={Boolean(isSendingEmail)}>
              {isSendingEmail ? '发送中...' : '确认发送'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(activeEvidenceId)} onOpenChange={(open) => !open && setActiveEvidenceId(null)}>
        <DialogContent className="max-w-2xl overflow-hidden rounded-3xl border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="border-b border-[#EFE5D2] bg-[linear-gradient(180deg,#FFF9EA_0%,#FFFDF8_100%)] px-6 py-5">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-lg text-[#0B1B2B]">
                {activeEvidenceId && evidenceCache[activeEvidenceId]?.title ? evidenceCache[activeEvidenceId].title : '证据详情'}
              </DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-600">
                查看外联文案引用的证据内容与来源。
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="px-6 py-5">
            {isLoadingEvidence && activeEvidenceId && !evidenceCache[activeEvidenceId] ? (
              <div className="flex items-center justify-center py-16 text-sm text-slate-500">
                <Loader2 size={18} className="animate-spin mr-2" />
                正在加载证据详情...
              </div>
            ) : evidenceError ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {evidenceError}
              </div>
            ) : activeEvidenceId && evidenceCache[activeEvidenceId] ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#E8E0D0] bg-[#FFFCF7] p-4">
                  <div className="text-xs text-slate-500">证据内容</div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-700">
                    {evidenceCache[activeEvidenceId].content}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E8E0D0] bg-white p-4">
                  <div className="text-xs text-slate-500">证据来源</div>
                  <p className="mt-2 text-sm font-medium text-[#0B1B2B] break-all">
                    {getEvidenceSourceLabel(evidenceCache[activeEvidenceId])}
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter className="border-t border-[#EFE5D2] bg-[#FFFCF6] px-6 py-4 sm:justify-end">
            <Button variant="outline" className="cursor-pointer" onClick={() => setActiveEvidenceId(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </> )} {/* end outreachView === 'companies' */}
    </div>
  );
}
