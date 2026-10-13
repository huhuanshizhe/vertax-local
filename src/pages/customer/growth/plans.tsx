"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardList, Edit, Loader2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { GrowthPageHeader } from "@/components/growth/growth-page-header";
import { AiLoadingOverlay } from "@/components/growth/ai-loading-overlay";
import { PlanEditDialog, type PlanEditFormState } from "@/components/growth/plan-edit-dialog";
import { PlanGenerateDialog } from "@/components/growth/plan-generate-dialog";
import { Button } from "@/components/ui/button";
import {
  findDirectionByTopicItemId,
  flattenTopicContentDirections,
  filterDirectionsByRole,
  formatDirectionShortLabel,
  toTopicItemId,
} from "@/lib/growth/content-directions";
import {
  resolveBuyerPersonaLabel,
  toBuyerPersonaOptions,
  type BuyerPersona,
} from "@/lib/growth/buyer-personas";
import {
  deleteContentPlan,
  generateContentPlan,
  getTopicCluster,
  listContentPlans,
  updateContentPlan,
  type ContentPlan,
} from "@/lib/growth/python-client";
import { fetchPythonJson } from "@/lib/knowledge/python-client";
import { cn } from "@/lib/utils";

const INTENT_LABELS: Record<string, string> = {
  informational: "信息型",
  commercial: "商业调研",
  transactional: "交易型",
  navigational: "导航型",
};

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  in_progress: { label: "待审查", className: "bg-amber-100 text-amber-800" },
  ready: { label: "就绪", className: "bg-blue-100 text-blue-800" },
  draft: { label: "待审查", className: "bg-amber-100 text-amber-800" },
};

function normalizePlanStatus(status: string): "in_progress" | "ready" {
  return status === "ready" ? "ready" : "in_progress";
}

export default function GrowthPlansPage() {
  const [plans, setPlans] = useState<ContentPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [buyerPersonas, setBuyerPersonas] = useState<BuyerPersona[]>([]);
  const [personaOptions, setPersonaOptions] = useState<Array<{ ref: string; label: string }>>([]);
  const [contentDirections, setContentDirections] = useState(
    flattenTopicContentDirections(undefined)
  );

  const [generateOpen, setGenerateOpen] = useState(false);
  const [selectedPersona, setSelectedPersona] = useState("");
  const [selectedDirectionId, setSelectedDirectionId] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<ContentPlan | null>(null);
  const [editForm, setEditForm] = useState<PlanEditFormState>({
    title: "",
    keywords: "",
    intent: "informational",
    notes: "",
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const loadPlans = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await listContentPlans();
      setPlans(data.items);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载内容规划失败");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadTopicDirections = useCallback(async () => {
    try {
      const cluster = await getTopicCluster();
      setContentDirections(flattenTopicContentDirections(cluster.content));
    } catch {
      setContentDirections([]);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
    void loadTopicDirections();
  }, [loadPlans, loadTopicDirections]);

  useEffect(() => {
    void (async () => {
      try {
        const profile = await fetchPythonJson<{ buyerPersonas?: BuyerPersona[] }>(
          "/api/company-profile/current",
          undefined,
          "加载目标客户画像失败"
        );
        const personas = profile.buyerPersonas || [];
        const items = toBuyerPersonaOptions(personas);
        setBuyerPersonas(personas);
        setPersonaOptions(items);
        if (items[0]) setSelectedPersona(items[0].ref);
      } catch {
        setBuyerPersonas([]);
        setPersonaOptions([]);
      }
    })();
  }, []);

  useEffect(() => {
    const filtered = filterDirectionsByRole(contentDirections, selectedPersona);
    if (filtered.length === 0) {
      setSelectedDirectionId("");
      return;
    }
    const stillValid = filtered.some((item) => toTopicItemId(item) === selectedDirectionId);
    if (!stillValid) {
      setSelectedDirectionId(toTopicItemId(filtered[0]));
    }
  }, [contentDirections, selectedPersona, selectedDirectionId]);

  async function handleGenerate() {
    if (!selectedPersona || !selectedDirectionId) {
      toast.error("请选择目标客户角色和内容方向");
      return;
    }
    setIsGenerating(true);
    try {
      await generateContentPlan({
        persona_ref: selectedPersona,
        topic_item_id: selectedDirectionId,
      });
      toast.success("内容规划已生成");
      setGenerateOpen(false);
      await loadPlans();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "生成失败");
    } finally {
      setIsGenerating(false);
    }
  }

  function openEditDialog(plan: ContentPlan) {
    if (normalizePlanStatus(plan.status) === "ready") return;
    setEditingPlan(plan);
    setEditForm({
      title: plan.title,
      keywords: plan.target_keywords.join(", "),
      intent: plan.intent,
      notes: plan.notes || "",
    });
    setEditOpen(true);
  }

  async function saveEdit(markReady: boolean) {
    if (!editingPlan) return;
    if (!editForm.title.trim()) {
      toast.error("请填写标题");
      return;
    }
    setIsSavingEdit(true);
    try {
      await updateContentPlan(editingPlan.id, {
        title: editForm.title.trim(),
        target_keywords: editForm.keywords
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        intent: editForm.intent,
        notes: editForm.notes.trim() || null,
        ...(markReady ? { status: "ready" } : {}),
      });
      toast.success(markReady ? "已提交就绪" : "已保存");
      setEditOpen(false);
      setEditingPlan(null);
      await loadPlans();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleDelete(planId: string) {
    if (!confirm("确定删除此内容规划？")) return;
    try {
      await deleteContentPlan(planId);
      toast.success("已删除");
      await loadPlans();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    }
  }

  const planStats = useMemo(() => {
    return {
      total: plans.length,
      inProgress: plans.filter((p) => normalizePlanStatus(p.status) === "in_progress").length,
      ready: plans.filter((p) => normalizePlanStatus(p.status) === "ready").length,
    };
  }, [plans]);

  const editingDirection = editingPlan
    ? findDirectionByTopicItemId(contentDirections, editingPlan.source_topic_item_id)
    : null;

  return (
    <div className="space-y-5">
      {isGenerating ? <AiLoadingOverlay message="AI正在生成规划" /> : null}
      <GrowthPageHeader
        layer="战术层"
        title="内容规划"
        description="结合目标客户角色与主题集群内容方向，生成可执行的 SEO 内容施工图纸。"
        icon={ClipboardList}
        stats={[
          { label: "全部规划", value: planStats.total },
          { label: "待审查", value: planStats.inProgress },
          { label: "就绪", value: planStats.ready, tone: "gold" },
        ]}
        actions={
          <>
            <Button
              variant="outline"
              className="border-[#D4C4A8] bg-white/80 hover:bg-white"
              onClick={() => void loadPlans()}
              disabled={isLoading || isGenerating}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              刷新
            </Button>
            <Button
              className="bg-[#0B1B2B] text-white hover:bg-[#132A40]"
              onClick={() => {
                void loadTopicDirections();
                setGenerateOpen(true);
              }}
              disabled={isGenerating}
            >
              <Sparkles className="mr-2 h-4 w-4" />
              生成规划
            </Button>
          </>
        }
      />

      <div className="rounded-[28px] border border-white/60 bg-white/90 p-6 shadow-sm">
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            加载中…
          </div>
        ) : plans.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D4C4A8] bg-[#FFFCF7] p-12 text-center">
            <p className="text-base font-medium text-[#0B1B2B]">还没有内容规划</p>
            <p className="mt-2 text-sm text-slate-500">点击「生成规划」，选择目标客户角色与内容方向开始。</p>
          </div>
        ) : (
          <div className="space-y-3">
            {plans.map((plan) => {
              const uiStatus = normalizePlanStatus(plan.status);
              const statusConf = STATUS_CONFIG[uiStatus] || STATUS_CONFIG.in_progress;
              const direction = findDirectionByTopicItemId(contentDirections, plan.source_topic_item_id);

              return (
                <div
                  key={plan.id}
                  className="rounded-2xl border border-[#EDE4D4] bg-[#FFFCF7] p-4 transition-colors hover:bg-white"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="font-medium text-[#0B1B2B]">{plan.title}</div>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", statusConf.className)}>
                          {statusConf.label}
                        </span>
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {plan.target_keywords.join(" · ") || "未设置关键词"}
                      </div>
                      <div className="mt-1 space-y-1 text-xs text-slate-500">
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          <span>
                            搜索意图：{INTENT_LABELS[plan.intent] || plan.intent}
                          </span>
                          {plan.target_persona_ref ? (
                            <span className="text-[#8B6F2E]">
                              目标客户：{resolveBuyerPersonaLabel(buyerPersonas, plan.target_persona_ref)}
                            </span>
                          ) : null}
                        </div>
                        {direction ? (
                          <p className="min-w-0 break-words whitespace-normal leading-snug" title={direction.title}>
                            内容方向：{formatDirectionShortLabel(direction)}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {uiStatus === "in_progress" ? (
                        <Button variant="outline" size="sm" onClick={() => openEditDialog(plan)}>
                          <Edit className="mr-2 h-4 w-4" />
                          编辑
                        </Button>
                      ) : null}
                      <Button variant="ghost" size="icon" onClick={() => void handleDelete(plan.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3 text-xs text-muted-foreground">
                    <span>
                      关联内容 {plan.content_count} 篇 · 更新于{" "}
                      {new Date(plan.updated_at).toLocaleString("zh-CN")}
                    </span>
                    <span className="shrink-0 text-right">
                      创建于 {new Date(plan.created_at).toLocaleString("zh-CN")}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PlanGenerateDialog
        open={generateOpen}
        onOpenChange={(open) => {
          if (!isGenerating) setGenerateOpen(open);
        }}
        personaOptions={personaOptions}
        contentDirections={contentDirections}
        selectedPersona={selectedPersona}
        onPersonaChange={setSelectedPersona}
        selectedDirectionId={selectedDirectionId}
        onDirectionChange={setSelectedDirectionId}
        isGenerating={isGenerating}
        onGenerate={() => void handleGenerate()}
      />

      <PlanEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        form={editForm}
        onFormChange={setEditForm}
        personaLabel={
          editingPlan?.target_persona_ref
            ? resolveBuyerPersonaLabel(buyerPersonas, editingPlan.target_persona_ref)
            : null
        }
        direction={editingDirection}
        isSubmitting={isSavingEdit}
        onSave={() => void saveEdit(false)}
        onSaveAndReady={() => void saveEdit(true)}
      />
    </div>
  );
}
