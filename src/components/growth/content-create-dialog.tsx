"use client";

import { Loader2, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ContentPlan } from "@/lib/growth/python-client";
import { cn } from "@/lib/utils";

function formatPlanShortLabel(plan: ContentPlan, maxTitleLength = 56): string {
  const title = String(plan.title || "").trim();
  return title.length > maxTitleLength ? `${title.slice(0, maxTitleLength)}…` : title;
}

export interface ContentCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readyPlans: ContentPlan[];
  selectedPlanId: string;
  onPlanChange: (value: string) => void;
  isGenerating: boolean;
  onStart: () => void;
}

export function ContentCreateDialog({
  open,
  onOpenChange,
  readyPlans,
  selectedPlanId,
  onPlanChange,
  isGenerating,
  onStart,
}: ContentCreateDialogProps) {
  const selectedPlan = readyPlans.find((plan) => plan.id === selectedPlanId);

  const selectTriggerClass = cn(
    "h-auto min-h-10 w-full min-w-0 py-2.5 whitespace-normal text-[#0B1B2B]",
    "data-[placeholder]:text-slate-400",
    "[&_[data-slot=select-value]]:line-clamp-2",
    "[&_[data-slot=select-value]]:block",
    "[&_[data-slot=select-value]]:min-w-0",
    "[&_[data-slot=select-value]]:whitespace-normal",
    "[&_[data-slot=select-value]]:text-left",
    "[&_[data-slot=select-value]]:leading-snug",
    "[&_[data-slot=select-value]]:text-[#0B1B2B]",
    "data-[placeholder]:[&_[data-slot=select-value]]:text-slate-400"
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isGenerating) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-w-lg text-[#0B1B2B]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-[#0B1B2B]">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4AF37]/30 bg-[#FBF6EC]">
              <Sparkles className="h-4 w-4 text-[#9A7B2E]" />
            </div>
            新建内容
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-sm text-slate-500">
            选择内容规划作为起点，AI 将基于规划生成正文、SEO Meta 与 GEO摘要。
          </p>
          <div className="space-y-2">
            <Label className="text-slate-600">选择内容规划</Label>
            <Select value={selectedPlanId} onValueChange={onPlanChange} disabled={readyPlans.length === 0}>
              <SelectTrigger className={selectTriggerClass}>
                <SelectValue placeholder="选择内容规划">
                  {selectedPlan ? formatPlanShortLabel(selectedPlan) : null}
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-72 w-[var(--radix-select-trigger-width)]">
                {readyPlans.map((plan) => (
                  <SelectItem
                    key={plan.id}
                    value={plan.id}
                    textValue={formatPlanShortLabel(plan)}
                    className="items-start py-2.5"
                  >
                    <div className="min-w-0 pr-6">
                      <p className="line-clamp-2 text-sm leading-snug text-[#0B1B2B]">{plan.title}</p>
                      {plan.target_keywords.length > 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {plan.target_keywords.slice(0, 3).join(" · ")}
                        </p>
                      ) : null}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {readyPlans.length === 0 ? (
              <p className="text-xs leading-relaxed text-amber-700">
                暂无就绪的内容规划。请先到{" "}
                <Link
                  to="/customer/growth/plans"
                  className="font-medium text-[#9A7B2E] underline underline-offset-2 hover:text-[#7A6120]"
                  onClick={() => onOpenChange(false)}
                >
                  内容规划
                </Link>{" "}
                生成规划，编辑后点击「保存并提交就绪」。
              </p>
            ) : null}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            className="border-[#E8E0D0] text-[#0B1B2B] hover:bg-[#FBF6EC] hover:text-[#0B1B2B]"
            onClick={() => onOpenChange(false)}
            disabled={isGenerating}
          >
            取消
          </Button>
          <Button
            className="bg-[#0B1B2B] text-white hover:bg-[#132A40]"
            onClick={onStart}
            disabled={isGenerating || !selectedPlanId}
          >
            {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            开始创作
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
