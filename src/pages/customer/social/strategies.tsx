"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Edit3,
  Eye,
  Lightbulb,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  getStrategies,
  deleteStrategy,
  toggleStrategyStatus,
  type MarketingStrategy,
} from "@/lib/social/python-client";
import { StrategyFormModal } from "@/components/social/strategy-form-modal";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";

type FilterTab = "all" | "preset" | "custom";

export default function StrategiesPage() {
  const [strategies, setStrategies] = useState<MarketingStrategy[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [modalMode, setModalMode] = useState<"view" | "create" | null>(null);
  const [modalStrategy, setModalStrategy] = useState<MarketingStrategy | null>(null);

  const fetchStrategies = useCallback(async () => {
    setLoading(true);
    try {
      const typeFilter = activeTab === "all" ? undefined : activeTab;
      const data = await getStrategies(typeFilter);
      setStrategies(data);
    } catch {
      toast.error("加载策略列表失败");
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    fetchStrategies();
  }, [fetchStrategies]);

  const handleToggle = async (strategyId: string) => {
    try {
      await toggleStrategyStatus(strategyId);
      toast.success("状态已更新");
      fetchStrategies();
    } catch {
      toast.error("操作失败");
    }
  };

  const handleDelete = async (strategyId: string) => {
    if (!confirm("确定要删除此策略吗？")) return;
    try {
      await deleteStrategy(strategyId);
      toast.success("策略已删除");
      fetchStrategies();
    } catch {
      toast.error("删除失败");
    }
  };

  const handleEdit = (strategy: MarketingStrategy) => {
    // For custom strategies, edit = view (opens editable form modal)
    setModalMode("view");
    setModalStrategy(strategy);
  };

  const handleView = (strategy: MarketingStrategy) => {
    // For preset strategies, view is read-only
    setModalMode("view");
    setModalStrategy(strategy);
  };

  const handleCreate = () => {
    setModalMode("create");
    setModalStrategy(null);
  };

  const tabs: { key: FilterTab; label: string }[] = [
    { key: "all", label: "全部" },
    { key: "preset", label: "系统预设" },
    { key: "custom", label: "我的自定义" },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0B1B2B]">营销策略</h1>
          <p className="mt-0.5 text-sm text-slate-500">为营销活动指明内容生成方向</p>
        </div>
        <button
          onClick={handleCreate}
          className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B2B] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
        >
          <Plus size={15} />
          新建策略
        </button>
      </div>

      {/* Content section */}
      <section className="rounded-2xl border border-[#E8E0D0] bg-white p-5">
        {/* Tabs */}
        <div className="mb-6 rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] p-1">
          <div className="flex gap-1">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`cursor-pointer flex-1 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === tab.key
                    ? "bg-[#0B1B2B] text-white"
                    : "text-slate-500 hover:text-[#0B1B2B]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="relative">
          {loading && strategies.length === 0 ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-slate-300" />
            </div>
          ) : strategies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E8E0D0] bg-[#FCFAF7] p-12 text-center">
              <Lightbulb className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-400">暂无策略</p>
              <button
                onClick={handleCreate}
                className="cursor-pointer mt-4 inline-flex items-center gap-1.5 rounded-2xl bg-[#0B1B2B] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
              >
                <Plus className="h-3.5 w-3.5" />
                创建第一个策略
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {strategies.map((strategy) => (
                <StrategyCard
                  key={strategy.id}
                  strategy={strategy}
                  onToggle={handleToggle}
                  onEdit={handleEdit}
                  onView={handleView}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
          {loading && strategies.length > 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 backdrop-blur-sm rounded-2xl">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          )}
        </div>
      </section>

      {/* Modal */}
      {modalMode && (
        <StrategyFormModal
          mode={modalMode}
          strategy={modalStrategy}
          onClose={() => { setModalMode(null); setModalStrategy(null); }}
          onSaved={() => {
            setModalMode(null);
            setModalStrategy(null);
            fetchStrategies();
          }}
        />
      )}
    </div>
  );
}

function StrategyCard({
  strategy,
  onToggle,
  onEdit,
  onView,
  onDelete,
}: {
  strategy: MarketingStrategy;
  onToggle: (id: string) => void;
  onEdit: (strategy: MarketingStrategy) => void;
  onView: (strategy: MarketingStrategy) => void;
  onDelete: (id: string) => void;
}) {
  const isPreset = strategy.strategyType === "preset";

  return (
    <div className="group flex flex-col rounded-2xl border border-[#E8E0D0] bg-white overflow-hidden transition-colors hover:border-[#D4AF37]/35">
      {/* Cover Image */}
      {strategy.coverImage && (
        <div className="relative h-32 w-full overflow-hidden bg-[#FCFAF7]">
          <img
            src={strategy.coverImage}
            alt={strategy.name}
            className="h-full w-full object-cover object-top"
            loading="lazy"
          />
          {isPreset && (
            <span className="absolute top-2 right-2 rounded-md bg-black/60 backdrop-blur-sm px-2 py-0.5 text-[11px] font-medium text-white">
              系统预设
            </span>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex flex-1 flex-col p-5">
        {/* Header */}
        <div className="mb-3 flex items-start justify-between">
          <h3 className="font-medium text-[#0B1B2B]">{strategy.name}</h3>
          {!strategy.coverImage && isPreset && (
            <span className="rounded-md bg-slate-100 border border-[#E8E0D0] px-2 py-0.5 text-[11px] font-medium text-slate-500">
              系统预设
            </span>
          )}
        </div>

        {/* Description */}
        <p className="mb-3 line-clamp-2 text-sm leading-relaxed text-slate-500">{strategy.description}</p>

        {/* Target Audience */}
        {strategy.targetAudience && (
          <div className="mb-3">
            <div className="flex items-center gap-1 rounded-lg border border-[#E8E0D0] bg-[#FCFAF7] px-2 py-1 text-xs text-slate-500">
              <span className="shrink-0 text-slate-400">受众：</span>
              <span className="line-clamp-1">{strategy.targetAudience}</span>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="mt-auto flex items-center justify-between border-t border-[#E8E0D0] pt-3">
          <button
            onClick={() => onToggle(strategy.id)}
            className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
              strategy.isActive
                ? "border border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                : "border border-[#E8E0D0] bg-[#FCFAF7] text-slate-400 hover:bg-slate-100"
            }`}
          >
            {strategy.isActive ? "已启用" : "已禁用"}
          </button>

          <div className="flex gap-1">
            {isPreset ? (
              <button
                onClick={() => onView(strategy)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#FCFAF7] hover:text-slate-600"
                title="查看"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
            ) : (
              <>
                <button
                  onClick={() => onEdit(strategy)}
                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#FCFAF7] hover:text-slate-600"
                  title="编辑"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => onDelete(strategy.id)}
                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-400"
                  title="删除"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
