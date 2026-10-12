"use client";

import { Loader2, Sparkles } from "lucide-react";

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
import {
  filterDirectionsByRole,
  formatDirectionMeta,
  formatDirectionShortLabel,
  toTopicItemId,
} from "@/lib/growth/content-directions";
import type { ContentMapItem } from "@/lib/growth/python-client";
import { cn } from "@/lib/utils";

type PersonaOption = { ref: string; label: string };

export interface PlanGenerateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personaOptions: PersonaOption[];
  contentDirections: ContentMapItem[];
  selectedPersona: string;
  onPersonaChange: (value: string) => void;
  selectedDirectionId: string;
  onDirectionChange: (value: string) => void;
  isGenerating: boolean;
  onGenerate: () => void;
}

export function PlanGenerateDialog({
  open,
  onOpenChange,
  personaOptions,
  contentDirections,
  selectedPersona,
  onPersonaChange,
  selectedDirectionId,
  onDirectionChange,
  isGenerating,
  onGenerate,
}: PlanGenerateDialogProps) {
  const filteredDirections = filterDirectionsByRole(contentDirections, selectedPersona);
  const selectedDirection = filteredDirections.find(
    (item) => toTopicItemId(item) === selectedDirectionId
  );

  const selectTriggerClass = cn(
    "h-auto min-h-9 w-full py-2 whitespace-normal text-[#0B1B2B]",
    "data-[placeholder]:text-slate-400",
    "[&_[data-slot=select-value]]:line-clamp-2",
    "[&_[data-slot=select-value]]:whitespace-normal",
    "[&_[data-slot=select-value]]:text-left",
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
            生成规划
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-sm text-slate-500">
            选择目标客户角色与主题集群中的内容方向，AI 将综合两者生成可执行的内容规划。
          </p>
          <div className="space-y-2">
            <Label className="text-slate-600">目标客户角色</Label>
            <Select value={selectedPersona} onValueChange={onPersonaChange}>
              <SelectTrigger className={selectTriggerClass}>
                <SelectValue placeholder="选择角色" />
              </SelectTrigger>
              <SelectContent>
                {personaOptions.map((persona) => (
                  <SelectItem key={persona.ref} value={persona.ref}>
                    {persona.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {personaOptions.length === 0 ? (
              <p className="text-xs text-amber-700">请先在知识引擎的企业档案中配置目标客户画像。</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label className="text-slate-600">内容方向</Label>
            <Select
              value={selectedDirectionId}
              onValueChange={onDirectionChange}
              disabled={!selectedPersona || filteredDirections.length === 0}
            >
              <SelectTrigger className={selectTriggerClass}>
                <SelectValue placeholder="选择内容方向">
                  {selectedDirection ? formatDirectionShortLabel(selectedDirection) : null}
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-72 w-[var(--radix-select-trigger-width)]">
                {filteredDirections.map((item) => {
                  const id = toTopicItemId(item);
                  return (
                    <SelectItem key={id} value={id} className="items-start py-2.5">
                      <div className="min-w-0 pr-6">
                        <p className="line-clamp-2 text-sm leading-snug text-[#0B1B2B]">{item.title}</p>
                        {formatDirectionMeta(item) ? (
                          <p className="mt-1 text-xs text-muted-foreground">{formatDirectionMeta(item)}</p>
                        ) : null}
                      </div>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {selectedPersona && filteredDirections.length === 0 ? (
              <p className="text-xs text-amber-700">该角色暂无内容方向，请先在主题集群页生成主题。</p>
            ) : null}
          </div>
        </div>
        <DialogFooter>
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
            onClick={onGenerate}
            disabled={isGenerating || !selectedPersona || !selectedDirectionId}
          >
            {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            生成规划
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
