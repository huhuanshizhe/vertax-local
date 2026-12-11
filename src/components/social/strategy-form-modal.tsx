"use client";

import { useState } from "react";
import { Lightbulb, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  createStrategy,
  updateStrategy,
  aiGenerateStrategy,
  type MarketingStrategy,
} from "@/lib/social/python-client";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";

// ── Strategy Form Modal (shared by strategies page & campaigns manage modal) ──
// mode="view" + preset strategy → read-only
// mode="view" + custom strategy → editable (edit = view for custom)
// mode="create" → new strategy form
export function StrategyFormModal({
  mode,
  strategy,
  onClose,
  onSaved,
}: {
  mode: "view" | "create";
  strategy: MarketingStrategy | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isCreating = mode === "create";
  const isPreset = strategy?.strategyType === "preset";
  const isReadOnly = !isCreating && isPreset;
  const displayStrategy = strategy;

  const [formName, setFormName] = useState(strategy?.name || "");
  const [formBrief, setFormBrief] = useState("");
  const [formDescription, setFormDescription] = useState(strategy?.description || "");
  const [formContentDirection, setFormContentDirection] = useState(strategy?.contentDirection || "");
  const [formTargetAudience, setFormTargetAudience] = useState(strategy?.targetAudience || "");

  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);

  const handleAiGenerate = async () => {
    if (!formName.trim()) {
      toast.error("请先填写策略名称");
      return;
    }
    setAiLoading(true);
    try {
      const result = await aiGenerateStrategy({
        name: formName.trim(),
        brief: formBrief.trim() || undefined,
      });
      setFormDescription(result.description);
      setFormContentDirection(result.contentDirection);
      setFormTargetAudience(result.targetAudience);
      toast.success("AI 生成成功，可继续编辑调整");
    } catch {
      toast.error("AI 生成失败，请手动填写");
    } finally {
      setAiLoading(false);
    }
  };

  const handleSave = async () => {
    if (!formName.trim()) {
      toast.error("策略名称不能为空");
      return;
    }
    if (!formDescription.trim()) {
      toast.error("策略描述不能为空");
      return;
    }

    setSaving(true);
    try {
      if (isCreating) {
        await createStrategy({
          name: formName.trim(),
          description: formDescription.trim(),
          contentDirection: formContentDirection.trim() || undefined,
          targetAudience: formTargetAudience.trim() || undefined,
        });
        toast.success("策略已创建");
      } else if (strategy) {
        await updateStrategy(strategy.id, {
          name: formName.trim(),
          description: formDescription.trim(),
          contentDirection: formContentDirection.trim() || undefined,
          targetAudience: formTargetAudience.trim() || undefined,
        });
        toast.success("策略已更新");
      }
      onSaved();
    } catch {
      toast.error(isCreating ? "创建失败" : "更新失败");
    } finally {
      setSaving(false);
    }
  };

  const modalTitle = isCreating ? "新建营销策略" : isReadOnly ? "查看策略" : "编辑策略";

  return (
    <Dialog open={true} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className="p-0 overflow-hidden rounded-[28px] border border-[#E8E0D0] bg-white shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E8E0D0] px-6 py-4">
          <h2 className="text-xl font-semibold text-[#0B1B2B]">{modalTitle}</h2>
          <button
            onClick={onClose}
            className="cursor-pointer rounded-full border border-[#E8E0D0] bg-[#FCFAF7] p-2 text-slate-400 transition-colors hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[60vh] space-y-5 overflow-y-auto px-6 py-5" style={{ scrollbarGutter: "stable" }}>
          {isReadOnly && displayStrategy ? (
            /* ─ 查看模式（预设策略只读） ── */
            <>
              <StrategyFieldView label="策略名称" value={displayStrategy.name} />
              <StrategyFieldView label="策略描述" value={displayStrategy.description} multiLine />
              {displayStrategy.contentDirection && (
                <StrategyFieldView label="内容生成方向" value={displayStrategy.contentDirection} multiLine />
              )}
              {displayStrategy.targetAudience && (
                <StrategyFieldView label="目标受众" value={displayStrategy.targetAudience} />
              )}
            </>
          ) : (
            /* ── 新建 / 编辑模式（自定义策略编辑=查看） ── */
            <>
              {/* Name */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">
                  策略名称 <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="例如：生活方式内容"
                  className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
                />
              </div>

              {/* Brief */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">
                  策略简介（可选）
                </label>
                <input
                  type="text"
                  value={formBrief}
                  onChange={(e) => setFormBrief(e.target.value)}
                  placeholder="简单描述策略方向，帮助 AI 更好理解"
                  className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
                />
              </div>

              {/* AI Generate Button */}
              <button
                onClick={handleAiGenerate}
                disabled={aiLoading || !formName.trim()}
                className="cursor-pointer flex w-full items-center justify-center gap-2 rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-4 py-3 text-sm font-medium text-[#0B1B2B] transition-colors hover:border-[#D4AF37]/35 hover:bg-white disabled:opacity-50"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                    AI 生成中...
                  </>
                ) : (
                  <>
                    <Lightbulb className="h-4 w-4 text-[#D4AF37]" />
                    AI 智能生成策略详情
                  </>
                )}
              </button>

              {/* Divider */}
              <div className="border-t border-[#E8E0D0]" />

              {/* Description */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">
                  策略描述 <span className="text-red-400">*</span>
                </label>
                <textarea
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  rows={3}
                  placeholder="描述这个策略的核心理念和执行方式"
                  className="w-full resize-none rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
                />
              </div>

              {/* Content Direction */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">内容生成方向</label>
                <textarea
                  value={formContentDirection}
                  onChange={(e) => setFormContentDirection(e.target.value)}
                  rows={2}
                  placeholder="指导 AI 如何生成符合策略的内容"
                  className="w-full resize-none rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
                />
              </div>

              {/* Target Audience */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">目标受众</label>
                <input
                  type="text"
                  value={formTargetAudience}
                  onChange={(e) => setFormTargetAudience(e.target.value)}
                  placeholder="例如：B2C消费者、技术决策者"
                  className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
                />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {isReadOnly ? (
          <div className="flex items-center justify-end border-t border-[#E8E0D0] px-6 py-4">
            <button
              onClick={onClose}
              className="cursor-pointer rounded-2xl px-5 py-2.5 text-sm font-medium text-slate-500 transition-colors hover:bg-[#FCFAF7]"
            >
              关闭
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-3 border-t border-[#E8E0D0] px-6 py-4">
            <button
              onClick={onClose}
              className="cursor-pointer rounded-2xl px-5 py-2.5 text-sm font-medium text-slate-500 transition-colors hover:bg-[#FCFAF7]"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="cursor-pointer rounded-2xl bg-[#0B1B2B] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#10263B] disabled:opacity-50"
            >
              {saving ? "保存中..." : "保存策略"}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Read-only field display ──
export function StrategyFieldView({ label, value, multiLine }: { label: string; value: string; multiLine?: boolean }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-slate-400">{label}</div>
      <p className={`rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-4 py-3 text-sm text-[#0B1B2B] ${multiLine ? "leading-relaxed" : ""}`}>
        {value}
      </p>
    </div>
  );
}
