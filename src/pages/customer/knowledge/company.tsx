"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import type { CompanyProfileData } from '@/types/company-profile';
import { CompanyVersionPanel, type CompanyVersionPanelItem, type SelectedVersionTarget } from '@/components/knowledge/company/company-version-panel';
import { EmptyProfileState } from '@/components/knowledge/company/empty-profile-state';
import { ProfileMainContent, type ProfileEditBuffer } from '@/components/knowledge/company/profile-main-content';
import { cloneArraySectionValue, isArraySectionKey } from '@/components/knowledge/company/profile-array-section-editor';
import { cloneStringArraySectionValue } from '@/components/knowledge/company/profile-icp-section-editor';
import {
  applyEditBufferToProfile,
  buildProfileSaveContent,
  cloneEditBuffer,
  cloneProfile,
  cloneProfileField,
  isProfileDraftDirty,
} from '@/components/knowledge/company/profile-edit-utils';
import { ProfileSidebar } from '@/components/knowledge/company/profile-sidebar';
import { NAV_ITEMS, calculateProfileCompleteness, type AssetItem, type EditableProfileSectionKey } from '@/components/knowledge/company/shared';
import { EngineHeader, NextStepBanner } from '@/components/knowledge/engine-header';
import { fetchPythonApi, fetchPythonJson, getKnowledgePipelineStatus, getPythonServiceUrl } from '@/lib/knowledge/python-client';
import {
  buildTargetRegionLabelMap,
  fetchTargetRegionOptions,
  type TargetRegionOption,
} from '@/lib/knowledge/target-regions';
import type { PipelineStatus } from '@/lib/knowledge/pipeline';
import { useEventSource } from '@/lib/realtime/use-event-source';

function hasProfileContent(profile: CompanyProfileData | null) {
  return Boolean(
    profile?.companyName ||
      profile?.companyIntro ||
      (Array.isArray(profile?.coreProducts) && profile.coreProducts.length > 0)
  );
}

type PythonProfileResponse = {
  id: string;
  companyName: string | null;
  companyIntro: string | null;
  coreProducts: CompanyProfileData['coreProducts'];
  techAdvantages: CompanyProfileData['techAdvantages'];
  scenarios: CompanyProfileData['scenarios'];
  differentiators: CompanyProfileData['differentiators'];
  targetIndustries: CompanyProfileData['targetIndustries'];
  targetRegions: CompanyProfileData['targetRegions'];
  buyerPersonas: CompanyProfileData['buyerPersonas'];
  painPoints: CompanyProfileData['painPoints'];
  buyingTriggers: CompanyProfileData['buyingTriggers'];
  lastAnalyzedAt: string | null;
  aiModel: string | null;
  analysisSource: string[];
  currentVersionId: string | null;
  createdAt: string;
  updatedAt: string;
};

type VersionContentResponse = {
  companyName?: string | null;
  companyIntro?: string | null;
  coreProducts?: CompanyProfileData['coreProducts'];
  techAdvantages?: CompanyProfileData['techAdvantages'];
  scenarios?: CompanyProfileData['scenarios'];
  differentiators?: CompanyProfileData['differentiators'];
  targetIndustries?: CompanyProfileData['targetIndustries'];
  targetRegions?: CompanyProfileData['targetRegions'];
  buyerPersonas?: CompanyProfileData['buyerPersonas'];
  painPoints?: CompanyProfileData['painPoints'];
  buyingTriggers?: CompanyProfileData['buyingTriggers'];
  lastAnalyzedAt?: string | null;
  aiModel?: string | null;
  analysisSource?: string[];
};

type VersionResponse = {
  id: string;
  versionName: string;
  status: string;
  source: string;
  changeNote: string | null;
  content: VersionContentResponse;
  createdAt: string;
  updatedAt: string;
  isCurrent: boolean;
  isLatest: boolean;
};

type UpdateStatusResponse = {
  isAnalyzing: boolean;
  startedAt: string | null;
  expiresAt?: string | null;
  error: string | null;
  requestId?: string | null;
  taskId?: string | null;
};

type CompanyProfileUpdateEvent = {
  type: 'snapshot' | 'started' | 'completed' | 'failed' | 'expired';
  profileKey: string;
  updateStatus: UpdateStatusResponse;
};

type CompanyBootstrapResponse = {
  pipelineStatus?: PipelineStatus | null;
  currentProfile: PythonProfileResponse | null;
  updateStatus: UpdateStatusResponse;
  currentVersionId: string | null;
  currentVersion: VersionResponse | null;
  latestVersion: VersionResponse | null;
  versions: VersionResponse[];
  latestProfileContent: VersionContentResponse | null;
  currentProfileContent: VersionContentResponse | null;
  assets?: Array<{
    id: string;
    originalName: string;
    fileCategory: string;
    mimeType: string;
    fileSize: number;
    createdAt: string;
  }>;
  generatedVersionId?: string;
  savedVersionId?: string;
  activatedVersionId?: string;
  deletedVersionId?: string;
  deletedCurrentLink?: boolean;
};

type PythonAnalyzableDocument = {
  id: string;
  title: string;
  file_name: string | null;
  mime_type: string | null;
  file_size: number | null;
  created_at: string;
};

function normalizePipelineStatus(raw: PipelineStatus | null | undefined): PipelineStatus | null {
  if (!raw) return null;
  return {
    ...raw,
    counts: {
      ...raw.counts,
      lastUpdatedAt: raw.counts?.lastUpdatedAt ? new Date(raw.counts.lastUpdatedAt) : null,
    },
  };
}

function normalizeBootstrapResponse(raw: Partial<CompanyBootstrapResponse> | null | undefined): CompanyBootstrapResponse {
  const hasAssets = Boolean(raw && Object.prototype.hasOwnProperty.call(raw, 'assets'));
  const hasPipelineStatus = Boolean(raw && Object.prototype.hasOwnProperty.call(raw, 'pipelineStatus'));

  return {
    pipelineStatus: hasPipelineStatus ? normalizePipelineStatus(raw?.pipelineStatus ?? null) ?? null : undefined,
    currentProfile: raw?.currentProfile ?? null,
    updateStatus: raw?.updateStatus ?? { isAnalyzing: false, startedAt: null, error: null },
    currentVersionId: raw?.currentVersionId ?? null,
    currentVersion: raw?.currentVersion ?? null,
    latestVersion: raw?.latestVersion ?? null,
    versions: Array.isArray(raw?.versions) ? raw.versions : [],
    latestProfileContent: raw?.latestProfileContent ?? null,
    currentProfileContent: raw?.currentProfileContent ?? null,
    assets: hasAssets ? (Array.isArray(raw?.assets) ? raw.assets : []) : undefined,
    generatedVersionId: raw?.generatedVersionId,
    savedVersionId: raw?.savedVersionId,
    activatedVersionId: raw?.activatedVersionId,
    deletedVersionId: raw?.deletedVersionId,
    deletedCurrentLink: raw?.deletedCurrentLink,
  };
}

function mapProfile(data: PythonProfileResponse | null): CompanyProfileData | null {
  if (!data) return null;
  return {
    id: data.id,
    companyName: data.companyName,
    companyIntro: data.companyIntro,
    coreProducts: data.coreProducts || [],
    techAdvantages: data.techAdvantages || [],
    scenarios: data.scenarios || [],
    differentiators: data.differentiators || [],
    targetIndustries: data.targetIndustries || [],
    targetRegions: data.targetRegions || [],
    buyerPersonas: data.buyerPersonas || [],
    painPoints: data.painPoints || [],
    buyingTriggers: data.buyingTriggers || [],
    lastAnalyzedAt: data.lastAnalyzedAt ? new Date(data.lastAnalyzedAt) : null,
    aiModel: data.aiModel,
    analysisSource: data.analysisSource || [],
    createdAt: new Date(data.createdAt),
    updatedAt: new Date(data.updatedAt),
  };
}

function mapContentToProfile(content: VersionContentResponse | null, baseProfile: CompanyProfileData | null, meta?: { createdAt?: string; updatedAt?: string }): CompanyProfileData | null {
  if (!content && !baseProfile) return null;

  // 版本 content 可能是占位/不完整对象：缺字段时回退到当前档案行，避免空数组冲掉已有画像。
  return {
    id: baseProfile?.id || 'company-profile',
    companyName: content?.companyName ?? baseProfile?.companyName ?? null,
    companyIntro: content?.companyIntro ?? baseProfile?.companyIntro ?? null,
    coreProducts: content?.coreProducts ?? baseProfile?.coreProducts ?? [],
    techAdvantages: content?.techAdvantages ?? baseProfile?.techAdvantages ?? [],
    scenarios: content?.scenarios ?? baseProfile?.scenarios ?? [],
    differentiators: content?.differentiators ?? baseProfile?.differentiators ?? [],
    targetIndustries: content?.targetIndustries ?? baseProfile?.targetIndustries ?? [],
    targetRegions: content?.targetRegions ?? baseProfile?.targetRegions ?? [],
    buyerPersonas: content?.buyerPersonas ?? baseProfile?.buyerPersonas ?? [],
    painPoints: content?.painPoints ?? baseProfile?.painPoints ?? [],
    buyingTriggers: content?.buyingTriggers ?? baseProfile?.buyingTriggers ?? [],
    lastAnalyzedAt: content?.lastAnalyzedAt ? new Date(content.lastAnalyzedAt) : baseProfile?.lastAnalyzedAt ?? null,
    aiModel: content?.aiModel ?? baseProfile?.aiModel ?? null,
    analysisSource: content?.analysisSource ?? baseProfile?.analysisSource ?? [],
    createdAt: meta?.createdAt ? new Date(meta.createdAt) : baseProfile?.createdAt ?? new Date(),
    updatedAt: meta?.updatedAt ? new Date(meta.updatedAt) : baseProfile?.updatedAt ?? new Date(),
  };
}

function getDefaultSelectedTarget(bootstrap: CompanyBootstrapResponse): SelectedVersionTarget | null {
  if (bootstrap.latestVersion && bootstrap.currentVersionId && bootstrap.latestVersion.id === bootstrap.currentVersionId) {
    return { kind: 'current' };
  }
  if (bootstrap.latestVersion) return { kind: 'latest' };
  if (bootstrap.currentProfile && hasProfileContent(mapProfile(bootstrap.currentProfile))) return { kind: 'current' };
  return null;
}

function buildDisplayProfile(bootstrap: CompanyBootstrapResponse, selectedTarget: SelectedVersionTarget | null): CompanyProfileData | null {
  const currentProfile = mapProfile(bootstrap.currentProfile);
  const versions = Array.isArray(bootstrap.versions) ? bootstrap.versions : [];

  if (!selectedTarget) {
    return mapContentToProfile(bootstrap.latestProfileContent, currentProfile, bootstrap.latestVersion ?? undefined);
  }

  if (selectedTarget.kind === 'latest') {
    return mapContentToProfile(bootstrap.latestProfileContent, currentProfile, bootstrap.latestVersion ?? undefined);
  }

  if (selectedTarget.kind === 'current') {
    return mapContentToProfile(bootstrap.currentProfileContent, currentProfile, bootstrap.currentVersion ?? undefined);
  }

  const version = versions.find((item) => item.id === selectedTarget.id) ?? null;
  return mapContentToProfile(version?.content ?? null, currentProfile, version ?? undefined);
}

function buildVersions(bootstrap: CompanyBootstrapResponse): CompanyVersionPanelItem[] {
  const versions = Array.isArray(bootstrap.versions) ? bootstrap.versions : [];
  return versions.map((version) => ({
    id: version.id,
    versionName: version.versionName,
    status: version.status,
    source: version.source,
    changeNote: version.changeNote,
    createdAt: new Date(version.createdAt),
    updatedAt: new Date(version.updatedAt),
    isCurrent: version.isCurrent,
    isLatest: version.isLatest,
  }));
}

async function fetchBootstrap(): Promise<CompanyBootstrapResponse> {
  const [pipelineStatus, bootstrap, analyzableDocuments] = await Promise.all([
    getKnowledgePipelineStatus(),
    fetchPythonJson<Partial<CompanyBootstrapResponse>>('/api/company-profile/bootstrap', undefined, '加载企业档案失败'),
    fetchPythonJson<PythonAnalyzableDocument[]>('/api/company-profile/analyzable-documents', undefined, '加载企业档案素材失败'),
  ]);

  return normalizeBootstrapResponse({
    ...bootstrap,
    pipelineStatus,
    assets: analyzableDocuments.map((doc) => ({
      id: doc.id,
      originalName: doc.file_name || doc.title,
      fileCategory: 'document',
      mimeType: doc.mime_type || 'application/octet-stream',
      fileSize: Number(doc.file_size || 0),
      createdAt: doc.created_at,
    })),
  });
}

export default function CompanyKnowledgePage() {
  const [pipelineStatus, setPipelineStatus] = useState<PipelineStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [currentProfile, setCurrentProfile] = useState<CompanyProfileData | null>(null);
  const [profile, setProfile] = useState<CompanyProfileData | null>(null);
  const [versions, setVersions] = useState<CompanyVersionPanelItem[]>([]);
  const [latestVersionId, setLatestVersionId] = useState<string | null>(null);
  const [currentVersionId, setCurrentVersionId] = useState<string | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<SelectedVersionTarget | null>(null);
  const [bootstrapData, setBootstrapData] = useState<CompanyBootstrapResponse | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusResponse>({
    isAnalyzing: false,
    startedAt: null,
    error: null,
  });
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [editBuffer, setEditBuffer] = useState<ProfileEditBuffer>('');
  const [draftProfile, setDraftProfile] = useState<CompanyProfileData | null>(null);
  const [sessionSnapshot, setSessionSnapshot] = useState<CompanyProfileData | null>(null);
  const [showDraftActions, setShowDraftActions] = useState(false);
  const [targetRegionOptions, setTargetRegionOptions] = useState<TargetRegionOption[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isActivatingVersion, setIsActivatingVersion] = useState(false);
  const [isResettingProfile, setIsResettingProfile] = useState(false);
  const [deletingVersionId, setDeletingVersionId] = useState<string | null>(null);
  const [highlightedSection, _setHighlightedSection] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<(typeof NAV_ITEMS)[number]['key']>('overview');
  const bootstrapDataRef = useRef<CompanyBootstrapResponse | null>(null);
  const selectedTargetRef = useRef<SelectedVersionTarget | null>(null);

  const applyBootstrap = useCallback((bootstrap: CompanyBootstrapResponse, nextTarget?: SelectedVersionTarget | null) => {
    const previousBootstrap = bootstrapDataRef.current;
    const normalizedBootstrap = normalizeBootstrapResponse(bootstrap);
    // 合并时勿用「缺字段的 partial」盖掉已有 versions/currentProfile（例如误把 /update 的 202 响应当 bootstrap）。
    const mergedBootstrap: CompanyBootstrapResponse = normalizeBootstrapResponse({
      ...previousBootstrap,
      ...normalizedBootstrap,
      pipelineStatus: normalizedBootstrap.pipelineStatus ?? previousBootstrap?.pipelineStatus ?? null,
      assets: normalizedBootstrap.assets ?? previousBootstrap?.assets ?? [],
      currentProfile: normalizedBootstrap.currentProfile ?? previousBootstrap?.currentProfile ?? null,
      versions:
        Array.isArray(bootstrap?.versions) && bootstrap.versions.length > 0
          ? bootstrap.versions
          : previousBootstrap?.versions?.length
            ? previousBootstrap.versions
            : normalizedBootstrap.versions,
      currentVersionId: normalizedBootstrap.currentVersionId ?? previousBootstrap?.currentVersionId ?? null,
      currentVersion: normalizedBootstrap.currentVersion ?? previousBootstrap?.currentVersion ?? null,
      latestVersion: normalizedBootstrap.latestVersion ?? previousBootstrap?.latestVersion ?? null,
      latestProfileContent:
        normalizedBootstrap.latestProfileContent ?? previousBootstrap?.latestProfileContent ?? null,
      currentProfileContent:
        normalizedBootstrap.currentProfileContent ?? previousBootstrap?.currentProfileContent ?? null,
      updateStatus: normalizedBootstrap.updateStatus ?? previousBootstrap?.updateStatus ?? {
        isAnalyzing: false,
        startedAt: null,
        error: null,
      },
    });
    const mappedCurrentProfile = mapProfile(mergedBootstrap.currentProfile);
    const resolvedTarget = nextTarget ?? getDefaultSelectedTarget(mergedBootstrap);

    bootstrapDataRef.current = mergedBootstrap;
    setBootstrapData(mergedBootstrap);
    setPipelineStatus(mergedBootstrap.pipelineStatus ?? null);
    const nextUpdateStatus = mergedBootstrap.updateStatus ?? { isAnalyzing: false, startedAt: null, error: null };
    setUpdateStatus(nextUpdateStatus);
    setAssets(
      (mergedBootstrap.assets ?? []).map((asset) => ({
        ...asset,
        createdAt: new Date(asset.createdAt),
      })),
    );
    setCurrentProfile(mappedCurrentProfile);
    setVersions(buildVersions(mergedBootstrap));
    setLatestVersionId(mergedBootstrap.latestVersion?.id ?? null);
    setCurrentVersionId(mergedBootstrap.currentVersionId ?? null);
    setSelectedTarget(resolvedTarget);
    setProfile(buildDisplayProfile(mergedBootstrap, resolvedTarget));
  }, []);

  const loadData = useCallback(
    async (nextTarget?: SelectedVersionTarget | null, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setIsLoading(true);
      }
      setError(null);
      try {
        const bootstrap = await fetchBootstrap();
        applyBootstrap(bootstrap, nextTarget);
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载数据失败');
      } finally {
        if (!options?.silent) {
          setIsLoading(false);
        }
      }
    },
    [applyBootstrap],
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    fetchTargetRegionOptions()
      .then(setTargetRegionOptions)
      .catch(() => {
        // 区域选项加载失败不阻塞页面，编辑时可重试刷新
      });
  }, []);

  useEffect(() => {
    selectedTargetRef.current = selectedTarget;
  }, [selectedTarget]);

  const isGlobalAnalyzing = isAnalyzing || Boolean(updateStatus?.isAnalyzing);

  useEventSource<CompanyProfileUpdateEvent>({
    url: getPythonServiceUrl('/api/company-profile/update-status/stream?profileKey=default'),
    onMessage: (payload) => {
      if (payload?.updateStatus && typeof payload.updateStatus.isAnalyzing === 'boolean') {
        setUpdateStatus(payload.updateStatus);
        if (!payload.updateStatus.isAnalyzing) {
          setIsAnalyzing(false);
        }
      }

      if (payload.type === 'completed' || payload.type === 'failed' || payload.type === 'expired') {
        setIsAnalyzing(false);
        void loadData(selectedTargetRef.current, { silent: true });
      }
    },
  });

  const clearDraftSession = useCallback(() => {
    setDraftProfile(null);
    setSessionSnapshot(null);
    setEditingSection(null);
    setEditBuffer('');
    setShowDraftActions(false);
  }, []);

  const selectTarget = (target: SelectedVersionTarget) => {
    clearDraftSession();
    setSelectedTarget(target);
    if (bootstrapData) {
      setProfile(buildDisplayProfile(bootstrapData, target));
    }
  };

  const handleAnalyze = async () => {
    const idsToAnalyze = selectedAssetIds.length > 0 ? selectedAssetIds : assets.map((asset) => asset.id);
    if (idsToAnalyze.length === 0 || isGlobalAnalyzing) return;

    setIsAnalyzing(true);
    setError(null);
    try {
      const res = await fetchPythonApi('/api/company-profile/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ document_ids: idsToAnalyze }),
      });
      const data = (await res.json()) as {
        accepted?: boolean;
        detail?: string;
        error?: string;
        updateStatus?: UpdateStatusResponse;
      };
      if (res.status === 409) {
        applyBootstrap(await fetchBootstrap(), selectedTargetRef.current);
        throw new Error(data.detail || '企业档案正在更新中，请稍后再试');
      }
      if (!res.ok) throw new Error(data.detail || data.error || 'AI分析失败');
      setSelectedAssetIds([]);
      // Nest/Python：/update 应返回 bootstrap + accepted；若旧后端只回 taskId 则再拉一次。
      const payload = data as CompanyBootstrapResponse & { accepted?: boolean; updateStatus?: UpdateStatusResponse };
      if (payload.currentProfile || Array.isArray(payload.versions)) {
        applyBootstrap(
          {
            ...payload,
            updateStatus: payload.updateStatus ?? {
              isAnalyzing: true,
              startedAt: new Date().toISOString(),
              error: null,
            },
          },
          selectedTargetRef.current,
        );
      } else {
        const bootstrap = await fetchBootstrap();
        applyBootstrap(
          {
            ...bootstrap,
            updateStatus: {
              ...(bootstrap.updateStatus || { isAnalyzing: true, startedAt: new Date().toISOString(), error: null }),
              isAnalyzing: true,
              error: null,
            },
          },
          selectedTargetRef.current,
        );
      }

      // SSE 可能未接通时的兜底：轮询 bootstrap，直到分析结束再刷新列表。
      void (async () => {
        const deadline = Date.now() + 12 * 60_000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 2500));
          try {
            const boot = await fetchBootstrap();
            if (!boot.updateStatus?.isAnalyzing) {
              setIsAnalyzing(false);
              applyBootstrap(boot, { kind: 'latest' });
              return;
            }
            setUpdateStatus(boot.updateStatus);
          } catch {
            /* keep waiting */
          }
        }
        setIsAnalyzing(false);
        void loadData({ kind: 'latest' }, { silent: true });
      })();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI分析失败');
      setIsAnalyzing(false);
    }
  };

  const displayProfile = useMemo(() => {
    if (!profile) return null;
    const base = draftProfile ?? profile;
    if (!editingSection) return base;
    return applyEditBufferToProfile(base, editingSection as EditableProfileSectionKey, editBuffer);
  }, [draftProfile, profile, editingSection, editBuffer]);

  const isEditDirty = useMemo(() => {
    if (!sessionSnapshot || !profile) return false;
    const base = draftProfile ?? cloneProfile(profile);
    const effective = editingSection
      ? applyEditBufferToProfile(base, editingSection as EditableProfileSectionKey, editBuffer)
      : base;
    return isProfileDraftDirty(effective, sessionSnapshot);
  }, [draftProfile, sessionSnapshot, profile, editingSection, editBuffer]);

  const targetRegionLabelMap = useMemo(
    () => buildTargetRegionLabelMap(targetRegionOptions),
    [targetRegionOptions],
  );

  const getSectionEditBuffer = useCallback((source: CompanyProfileData, sectionKey: EditableProfileSectionKey): ProfileEditBuffer => {
    const value = source[sectionKey as keyof CompanyProfileData];
    if (typeof value === 'string') {
      return value || '';
    }
    if (sectionKey === 'targetIndustries' || sectionKey === 'targetRegions') {
      return cloneStringArraySectionValue(value);
    }
    if (isArraySectionKey(sectionKey)) {
      return cloneArraySectionValue(sectionKey, value);
    }
    if (Array.isArray(value)) {
      return JSON.parse(JSON.stringify(value)) as unknown[];
    }
    return '';
  }, []);

  const startEditing = (sectionKey: EditableProfileSectionKey) => {
    if (!profile) return;

    const snapshot = sessionSnapshot ?? cloneProfile(profile);
    let workingDraft = draftProfile ?? cloneProfile(profile);

    if (editingSection && editingSection !== sectionKey) {
      workingDraft = applyEditBufferToProfile(
        workingDraft,
        editingSection as EditableProfileSectionKey,
        editBuffer,
      );
      setDraftProfile(workingDraft);
      setSessionSnapshot(snapshot);
      if (isProfileDraftDirty(workingDraft, snapshot)) {
        setShowDraftActions(true);
      }
      setEditingSection(null);
      setEditBuffer('');
    } else if (!sessionSnapshot) {
      setSessionSnapshot(snapshot);
    }

    const initial = getSectionEditBuffer(workingDraft, sectionKey);
    setEditBuffer(cloneEditBuffer(initial));
    setEditingSection(sectionKey);
  };

  const handleEditBufferChange = (value: ProfileEditBuffer) => {
    setEditBuffer(value);
  };

  const confirmSectionEdit = (sectionKey: EditableProfileSectionKey) => {
    if (!editingSection || editingSection !== sectionKey || !profile) return;

    const snapshot = sessionSnapshot ?? cloneProfile(profile);
    if (!sessionSnapshot) {
      setSessionSnapshot(snapshot);
    }

    const base = draftProfile ?? cloneProfile(profile);
    const effective = applyEditBufferToProfile(base, sectionKey, editBuffer);
    setDraftProfile(effective);
    setEditingSection(null);
    setEditBuffer('');

    if (isProfileDraftDirty(effective, snapshot)) {
      setShowDraftActions(true);
      return;
    }

    setDraftProfile(null);
    setSessionSnapshot(null);
    setShowDraftActions(false);
  };

  const cancelSectionEdit = (sectionKey: EditableProfileSectionKey) => {
    if (!sessionSnapshot) {
      setEditingSection(null);
      setEditBuffer('');
      return;
    }

    const revertedField = cloneProfileField(sessionSnapshot, sectionKey);
    setDraftProfile((prev) => {
      const base = prev ?? cloneProfile(sessionSnapshot);
      const next = { ...base, [sectionKey]: revertedField };
      if (!isProfileDraftDirty(next, sessionSnapshot)) {
        setShowDraftActions(false);
        setSessionSnapshot(null);
        return null;
      }
      return next;
    });
    setEditingSection(null);
    setEditBuffer('');
  };

  const cancelAllModifications = () => {
    clearDraftSession();
  };

  const saveDraft = async () => {
    if (!profile) return;
    const base = draftProfile ?? cloneProfile(profile);
    const contentSource = editingSection
      ? applyEditBufferToProfile(base, editingSection as EditableProfileSectionKey, editBuffer)
      : base;

    setIsSaving(true);
    try {
      const baseVersionId = selectedTarget?.kind === 'history' ? selectedTarget.id : selectedTarget?.kind === 'latest' ? latestVersionId : currentVersionId;

      const res = await fetchPythonApi('/api/company-profile/versions/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseVersionId,
          content: buildProfileSaveContent(contentSource),
          changeNote: '编辑企业档案',
        }),
      });
      const data = (await res.json()) as CompanyBootstrapResponse & { detail?: string; error?: string };
      if (!res.ok) throw new Error(data.detail || data.error || '保存失败');

      clearDraftSession();
      applyBootstrap(data, data.savedVersionId ? { kind: 'history', id: data.savedVersionId } : selectedTarget);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  const activateSelectedVersion = async () => {
    const versionId = selectedTarget?.kind === 'latest' ? latestVersionId : selectedTarget?.kind === 'history' ? selectedTarget.id : null;
    if (!versionId) return;

    setIsActivatingVersion(true);
    setError(null);
    try {
      const res = await fetchPythonApi(`/api/company-profile/versions/${versionId}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as CompanyBootstrapResponse & { detail?: string; error?: string };
      if (!res.ok) throw new Error(data.detail || data.error || '设置当前版本失败');
      applyBootstrap(data, { kind: 'current' });
    } catch (err) {
      setError(err instanceof Error ? err.message : '设置当前版本失败');
    } finally {
      setIsActivatingVersion(false);
    }
  };

  const deleteVersion = async (version: CompanyVersionPanelItem) => {
    setDeletingVersionId(version.id);
    setError(null);
    try {
      const res = await fetchPythonApi(`/api/company-profile/versions/${version.id}`, { method: 'DELETE' });
      const data = (await res.json()) as CompanyBootstrapResponse & { detail?: string; error?: string };
      if (!res.ok) throw new Error(data.detail || data.error || '删除版本失败');
      applyBootstrap(data, data.deletedCurrentLink ? { kind: 'current' } : { kind: 'latest' });
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除版本失败');
    } finally {
      setDeletingVersionId(null);
    }
  };

  const resetProfile = async () => {
    setIsResettingProfile(true);
    setError(null);
    try {
      const res = await fetchPythonApi('/api/company-profile/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      const data = (await res.json()) as { detail?: string; error?: string; message?: string };
      if (!res.ok) throw new Error(data.detail || data.error || data.message || '重置企业档案失败');
      setSelectedAssetIds([]);
      await loadData(null, { silent: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置企业档案失败');
    } finally {
      setIsResettingProfile(false);
    }
  };

  const handleNavClick = (item: (typeof NAV_ITEMS)[number]) => {
    const target = document.getElementById(item.targetId);
    if (!target) return;
    setActiveNav(item.key);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    const updateActiveSection = () => {
      let nearestKey: (typeof NAV_ITEMS)[number]['key'] = NAV_ITEMS[0].key;
      let nearestDistance = Number.POSITIVE_INFINITY;

      for (const item of NAV_ITEMS) {
        const el = document.getElementById(item.targetId);
        if (!el) continue;
        const distance = Math.abs(el.getBoundingClientRect().top - 120);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestKey = item.key;
        }
      }
      setActiveNav(nearestKey);
    };

    updateActiveSection();
    window.addEventListener('scroll', updateActiveSection, { passive: true });
    return () => window.removeEventListener('scroll', updateActiveSection);
  }, []);

  const analyzedAssetCount = selectedAssetIds.length > 0 ? selectedAssetIds.length : assets.length;
  const displayPipelineStatus = pipelineStatus;
  const hasPrerequisites = assets.length >= 1;
  const analyzingStartedAt = updateStatus?.startedAt ? new Date(updateStatus.startedAt) : null;
  // 已有版本或当前档案有内容时，始终进工作台（分析中也不掉回「准备生成」空页）
  const hasVersionList = versions.length > 0;
  const showProfileWorkspace =
    hasVersionList || hasProfileContent(currentProfile) || hasProfileContent(profile) || hasProfileContent(displayProfile);
  const workspaceProfile = displayProfile ?? currentProfile ?? profile;
  const completeness = calculateProfileCompleteness(workspaceProfile);
  const canActivateSelected = Boolean(
    (selectedTarget?.kind === 'latest' && latestVersionId && latestVersionId !== currentVersionId) ||
      (selectedTarget?.kind === 'history' && selectedTarget.id !== currentVersionId),
  );

  const getPrimaryCTA = () => {
    if (!displayPipelineStatus) return undefined;

    const canGenerate = analyzedAssetCount >= 1;

    if (!showProfileWorkspace) {
      return {
        label: isGlobalAnalyzing ? '正在生成企业档案' : '生成企业档案',
        onClick: handleAnalyze,
        disabled: !canGenerate || isGlobalAnalyzing,
        loading: isGlobalAnalyzing,
        icon: 'upload' as const,
        confirm: {
          title: '确认生成企业档案',
          message: `将基于当前资料生成企业档案。\n\n已解析资料：${analyzedAssetCount} 份`,
          confirmText: '确认生成',
          cancelText: '再想想',
        },
        hint: undefined,
      };
    }

    return {
      label: isGlobalAnalyzing ? '正在更新企业档案' : '更新企业档案',
      onClick: handleAnalyze,
      disabled: !canGenerate || isGlobalAnalyzing,
      loading: isGlobalAnalyzing,
      icon: 'upload' as const,
      confirm: {
        title: '确认更新企业档案',
        message: `将重新生成企业档案并创建一个新的最新版本。\n\n已解析资料：${analyzedAssetCount} 份`,
        confirmText: '确认更新',
        cancelText: '再想想',
      },
    };
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#D4AF37]" />
      </div>
    );
  }

  return (
    <div className="space-y-0">
      {displayPipelineStatus && (
        <EngineHeader
          title="企业档案"
          description="AI 自动从资料和证据中提炼企业画像"
          steps={displayPipelineStatus.steps}
          counts={displayPipelineStatus.counts}
          currentStep={displayPipelineStatus.currentStep}
          showProcessingHint={false}
          primaryAction={getPrimaryCTA()}
        />
      )}

      <div className="p-5">
        {error && (
          <div className="mb-4 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <AlertCircle className="shrink-0 text-red-500" size={20} />
            <p className="text-sm text-red-700">{error}</p>
            <button type="button" onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-600">
              <X size={16} />
            </button>
          </div>
        )}

        {!showProfileWorkspace && (
          <EmptyProfileState
            hasPrerequisites={Boolean(hasPrerequisites)}
            pipelineStatus={displayPipelineStatus}
            assetCount={assets.length}
            evidenceCount={displayPipelineStatus?.counts.evidenceCount || 0}
            isAnalyzing={isGlobalAnalyzing}
            analyzingStartedAt={analyzingStartedAt}
            onAnalyze={handleAnalyze}
          />
        )}

        {showProfileWorkspace && workspaceProfile && (
          <div className="grid grid-cols-[200px_1fr_300px] items-start gap-5">
            <ProfileSidebar activeNav={activeNav} completeness={completeness} onNavClick={handleNavClick} />

            <ProfileMainContent
              profile={workspaceProfile}
              isReadOnly={false}
              editingSection={editingSection}
              editBuffer={editBuffer}
              isSaving={isSaving}
              isEditDirty={isEditDirty}
              showDraftActions={showDraftActions}
              highlightedSection={highlightedSection}
              targetRegionOptions={targetRegionOptions}
              targetRegionLabelMap={targetRegionLabelMap}
              onEditBufferChange={handleEditBufferChange}
              onStartEditing={startEditing}
              onConfirmSectionEdit={confirmSectionEdit}
              onCancelSectionEdit={cancelSectionEdit}
              onCancelAllModifications={cancelAllModifications}
              onSaveDraft={saveDraft}
            />

            <CompanyVersionPanel
              versions={versions}
              latestVersionId={latestVersionId}
              currentVersionId={currentVersionId}
              hasCurrentProfile={hasProfileContent(currentProfile)}
              selectedTarget={selectedTarget}
              canActivateSelected={canActivateSelected}
              isActivating={isActivatingVersion}
              isResetting={isResettingProfile}
              deletingVersionId={deletingVersionId}
              onSelectLatest={() => selectTarget({ kind: 'latest' })}
              onSelectCurrent={() => selectTarget({ kind: 'current' })}
              onSelectHistory={(versionId) => selectTarget({ kind: 'history', id: versionId })}
              onActivateSelected={activateSelectedVersion}
              onResetProfile={resetProfile}
              onDeleteVersion={deleteVersion}
            />
          </div>
        )}

        {displayPipelineStatus && <NextStepBanner steps={displayPipelineStatus.steps} currentStep={displayPipelineStatus.currentStep} />}
      </div>
    </div>
  );
}
