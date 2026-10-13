"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDirectionMeta } from "@/lib/growth/content-directions";
import type { ContentMapItem } from "@/lib/growth/python-client";

const INTENT_OPTIONS = [
  { value: "informational", label: "信息型" },
  { value: "commercial", label: "商业调研" },
  { value: "transactional", label: "交易型" },
  { value: "navigational", label: "导航型" },
];

export interface PlanEditFormState {
  title: string;
  keywords: string;
  intent: string;
  notes: string;
}

export interface PlanEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: PlanEditFormState;
  onFormChange: (form: PlanEditFormState) => void;
  personaLabel: string | null;
  direction: ContentMapItem | null;
  isSubmitting: boolean;
  onSave: () => void;
  onSaveAndReady: () => void;
}

export function PlanEditDialog({
  open,
  onOpenChange,
  form,
  onFormChange,
  personaLabel,
  direction,
  isSubmitting,
  onSave,
  onSaveAndReady,
}: PlanEditDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-[#0B1B2B]">编辑内容规划</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {personaLabel ? (
            <div className="rounded-xl border border-[#EDE4D4] bg-[#FFFCF7] px-3 py-2 text-sm text-slate-600">
              目标客户：<span className="font-medium text-[#0B1B2B]">{personaLabel}</span>
            </div>
          ) : null}
          {direction ? (
            <div className="rounded-xl border border-[#EDE4D4] bg-[#FFFCF7] px-3 py-2 text-sm text-slate-600">
              <p className="text-xs text-slate-500">内容方向</p>
              <p className="mt-0.5 line-clamp-2 font-medium leading-snug text-[#0B1B2B]">{direction.title}</p>
              {formatDirectionMeta(direction) ? (
                <p className="mt-1 text-xs text-muted-foreground">{formatDirectionMeta(direction)}</p>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="edit-plan-title" className="text-slate-600">
              标题
            </Label>
            <Input
              id="edit-plan-title"
              className="text-[#0B1B2B]"
              value={form.title}
              onChange={(event) => onFormChange({ ...form, title: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-plan-keywords" className="text-slate-600">
              目标关键词（逗号分隔）
            </Label>
            <Input
              id="edit-plan-keywords"
              className="text-[#0B1B2B]"
              value={form.keywords}
              onChange={(event) => onFormChange({ ...form, keywords: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label className="text-slate-600">搜索意图</Label>
            <Select value={form.intent} onValueChange={(value) => onFormChange({ ...form, intent: value })}>
              <SelectTrigger className="text-[#0B1B2B] data-[placeholder]:text-slate-400">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTENT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-plan-notes" className="text-slate-600">
              备注（可选）
            </Label>
            <Textarea
              id="edit-plan-notes"
              className="text-[#0B1B2B]"
              value={form.notes}
              onChange={(event) => onFormChange({ ...form, notes: event.target.value })}
              rows={3}
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            className="border-[#E8E0D0] text-[#0B1B2B] hover:bg-[#FBF6EC] hover:text-[#0B1B2B]"
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            variant="outline"
            className="border-[#E8E0D0] text-[#0B1B2B] hover:bg-[#FBF6EC] hover:text-[#0B1B2B]"
            onClick={onSave}
            disabled={isSubmitting}
          >
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            保存
          </Button>
          <Button className="bg-[#0B1B2B] text-white hover:bg-[#132A40]" onClick={onSaveAndReady} disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            保存并提交就绪
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
