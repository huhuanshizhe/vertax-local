"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layers, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { GrowthConfirmDialog } from "@/components/growth/growth-confirm-dialog";
import { GrowthPageHeader } from "@/components/growth/growth-page-header";
import { TopicClusterBody } from "@/components/growth/topic-cluster-body";
import { Button } from "@/components/ui/button";
import {
  extractTopicSyncStatus,
  getGrowthTopicSyncStreamUrl,
  getTopicCluster,
  getTopicSyncStatus,
  normalizeTopicSyncStatus,
  syncTopicClusterFromKnowledge,
  type ContentMapItem,
  type TopicClusterPayload,
  type TopicSyncStartPayload,
  type TopicSyncStatus,
} from "@/lib/growth/python-client";
import type { BuyerPersona } from "@/lib/growth/buyer-personas";
import { fetchPythonJson } from "@/lib/knowledge/python-client";
import { useEventSource } from "@/lib/realtime/use-event-source";

type TopicSyncEvent = {
  type: string;
  profileKey?: string;
  syncStatus: TopicSyncStatus;
};

const IDLE_SYNC_STATUS: TopicSyncStatus = {
  isSyncing: false,
  startedAt: null,
  error: null,
};

function flattenContentMap(content: TopicClusterPayload["content"]): ContentMapItem[] {
  const clusters = content?.topicCluster?.clusters;
  if (!Array.isArray(clusters)) return [];

  const items: ContentMapItem[] = [];
  clusters.forEach((cluster) => {
    if (!cluster || typeof cluster !== "object") return;
    const contentMap = cluster.contentMap;
    if (!Array.isArray(contentMap)) return;
    contentMap.forEach((item) => {
      if (item && typeof item === "object" && item.title) {
        items.push(item);
      }
    });
  });
  return items;
}

function formatSyncedAt(value?: string | null) {
  if (!value) return "尚未生成";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "尚未生成";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function hasGeneratedTopics(cluster: TopicClusterPayload | null): boolean {
  if (!cluster) return false;
  const lastSynced = cluster.content?.lastSyncedAt || cluster.source_meta?.syncedAt;
  if (typeof lastSynced === "string" && lastSynced.trim()) return true;
  const clusters = cluster.content?.topicCluster?.clusters;
  return Array.isArray(clusters) && clusters.length > 0;
}

function formatConfidence(value: unknown): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "—";
  return `${Math.round(value * 100)}%`;
}

export default function GrowthTopicsPage() {
  const [cluster, setCluster] = useState<TopicClusterPayload | null>(null);
  const [syncStatus, setSyncStatus] = useState<TopicSyncStatus>(IDLE_SYNC_STATUS);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmittingSync, setIsSubmittingSync] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [buyerPersonas, setBuyerPersonas] = useState<BuyerPersona[]>([]);
  const mountedRef = useRef(true);
  const topicsGeneratedRef = useRef(false);

  const contentItems = useMemo(
    () => (cluster ? flattenContentMap(cluster.content) : []),
    [cluster]
  );

  const clusterCount = Array.isArray(cluster?.content?.topicCluster?.clusters)
    ? cluster.content.topicCluster.clusters.length
    : 0;
  const lastSyncedAt = cluster?.content?.lastSyncedAt || cluster?.source_meta?.syncedAt;
  const topicsGenerated = hasGeneratedTopics(cluster);
  const isGlobalSyncing = isSubmittingSync || syncStatus.isSyncing;

  useEffect(() => {
    topicsGeneratedRef.current = topicsGenerated;
  }, [topicsGenerated]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncButtonLabel = isGlobalSyncing
    ? topicsGenerated
      ? "正在重新生成"
      : "正在生成主题"
    : topicsGenerated
      ? "重新生成"
      : "生成主题";

  const refreshSyncStatus = useCallback(async () => {
    try {
      const status = await getTopicSyncStatus("default");
      if (mountedRef.current) {
        setSyncStatus(normalizeTopicSyncStatus(status));
      }
    } catch {
      // Redis 暂不可用时保留当前状态，避免错误覆盖进行中的 loading。
    }
  }, []);

  const loadCluster = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setIsLoading(true);
    }
    try {
      const data = await getTopicCluster();
      if (!mountedRef.current) return;
      setCluster(data);
      setSyncStatus(extractTopicSyncStatus(data as TopicClusterPayload & Record<string, unknown>));
    } catch (error) {
      if (!mountedRef.current) return;
      await refreshSyncStatus();
      if (!options?.silent) {
        toast.error(error instanceof Error ? error.message : "加载主题集群失败");
      }
    } finally {
      if (mountedRef.current && !options?.silent) {
        setIsLoading(false);
      }
    }
  }, [refreshSyncStatus]);

  useEffect(() => {
    void (async () => {
      await refreshSyncStatus();
      await loadCluster();
    })();
  }, [loadCluster, refreshSyncStatus]);

  useEffect(() => {
    void (async () => {
      try {
        const profile = await fetchPythonJson<{ buyerPersonas?: BuyerPersona[] }>(
          "/api/company-profile/current",
          undefined,
          "加载目标客户画像失败"
        );
        if (mountedRef.current) {
          setBuyerPersonas(profile.buyerPersonas || []);
        }
      } catch {
        if (mountedRef.current) setBuyerPersonas([]);
      }
    })();
  }, []);

  useEventSource<TopicSyncEvent>({
    url: getGrowthTopicSyncStreamUrl("default"),
    onMessage: (payload) => {
      if (!mountedRef.current) return;
      // 兼容：旧流可能直接推 syncStatus 字段体（无 type/syncStatus 包装）
      const nextStatus = normalizeTopicSyncStatus(
        payload?.syncStatus ?? (payload as unknown as Record<string, unknown>),
      );
      setSyncStatus(nextStatus);
      if (nextStatus.isSyncing) {
        setIsSubmittingSync(false);
      }

      if (payload.type === "completed") {
        setIsSubmittingSync(false);
        toast.success(topicsGeneratedRef.current ? "主题已重新生成" : "主题已生成");
        void loadCluster({ silent: true });
      } else if (payload.type === "failed") {
        setIsSubmittingSync(false);
        const message = nextStatus.error || payload.syncStatus?.error || "主题生成失败";
        toast.error(message);
        void loadCluster({ silent: true });
      } else if (payload.type === "expired") {
        setIsSubmittingSync(false);
        void loadCluster({ silent: true });
      }
    },
  });

  // SSE 之外再轮询，防止流中断后 loading 假停
  useEffect(() => {
    if (!isGlobalSyncing) return;
    const timer = setInterval(() => {
      void refreshSyncStatus();
    }, 2500);
    return () => clearInterval(timer);
  }, [isGlobalSyncing, refreshSyncStatus]);

  const wasSyncingRef = useRef(false);
  useEffect(() => {
    if (syncStatus.isSyncing) {
      wasSyncingRef.current = true;
      return;
    }
    if (!wasSyncingRef.current) return;
    wasSyncingRef.current = false;
    void loadCluster({ silent: true });
  }, [syncStatus.isSyncing, loadCluster]);

  function handleSyncClick() {
    if (isGlobalSyncing) return;
    if (topicsGenerated) {
      setConfirmOpen(true);
      return;
    }
    void handleSync();
  }

  async function handleSync() {
    if (isGlobalSyncing) return;

    setIsSubmittingSync(true);
    try {
      const data = await syncTopicClusterFromKnowledge();
      if (!mountedRef.current) return;
      const status = extractTopicSyncStatus(data as TopicSyncStartPayload & Record<string, unknown>);
      // 入队成功后即使响应里漏了 isSyncing，也保持 loading，直到 SSE/轮询确认结束
      setSyncStatus(
        data.accepted
          ? {
              ...status,
              isSyncing: true,
              taskId: data.taskId ?? status.taskId,
              requestId: data.requestId ?? status.requestId,
            }
          : status,
      );
      if (!data.accepted) {
        throw new Error("主题生成任务未入队");
      }
    } catch (error) {
      if (mountedRef.current) {
        setIsSubmittingSync(false);
        await refreshSyncStatus();
        toast.error(error instanceof Error ? error.message : "主题生成失败");
      }
    } finally {
      // 入队请求很快返回；loading 改由 syncStatus.isSyncing（SSE/轮询）维持
      if (mountedRef.current) {
        setIsSubmittingSync(false);
      }
    }
  }

  return (
    <div className="space-y-5">
      <GrowthPageHeader
        layer="战略层"
        title="主题集群"
        description="把企业认知翻译成可执行的内容地图，先定方向，再谈产出。"
        motto="每一次生成，都是在为出海增长校准罗盘。"
        icon={Layers}
        stats={[
          { label: "置信度", value: formatConfidence(cluster?.content?.confidence), tone: "gold" },
          {
            label: "最近生成",
            value: formatSyncedAt(typeof lastSyncedAt === "string" ? lastSyncedAt : null),
            tone: "muted",
          },
        ]}
        actions={
          <>
            <Button
              variant="outline"
              className="border-[#D4C4A8] bg-white/80 hover:bg-white"
              onClick={() => void loadCluster()}
              disabled={isLoading || isGlobalSyncing}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              刷新
            </Button>
            <Button
              className="bg-[#0B1B2B] text-white hover:bg-[#132A40]"
              onClick={handleSyncClick}
              disabled={isGlobalSyncing}
            >
              {isGlobalSyncing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              {syncButtonLabel}
            </Button>
          </>
        }
      />

      <TopicClusterBody
        content={cluster?.content || {}}
        buyerPersonas={buyerPersonas}
        isLoading={isLoading}
        isSyncing={isGlobalSyncing}
        syncLabel={syncButtonLabel}
      />

      <GrowthConfirmDialog
        open={confirmOpen}
        title="确认重新生成主题"
        message={`将基于当前企业档案与证据库重新生成主题集群，现有主题内容将被覆盖。\n\n主题：${clusterCount} 个 · 内容方向：${contentItems.length} 个`}
        confirmText="确认重新生成"
        cancelText="再想想"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void handleSync();
        }}
      />
    </div>
  );
}
