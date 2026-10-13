"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { renderMarkdownPreview } from "@/lib/growth/markdown-preview";

export interface ContentPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  excerpt?: string | null;
}

export function ContentPreviewDialog({
  open,
  onOpenChange,
  title,
  body,
  metaTitle,
  metaDescription,
  excerpt,
}: ContentPreviewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto text-[#0B1B2B]">
        <DialogHeader>
          <DialogTitle className="text-[#0B1B2B]">内容预览</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#EDE4D4] bg-[#FFFCF7] p-5">
            <h1 className="text-2xl font-bold text-[#0B1B2B]">{title}</h1>
            {excerpt ? <p className="mt-2 text-sm text-slate-600">{excerpt}</p> : null}
          </div>
          {metaTitle || metaDescription ? (
            <div className="rounded-xl border border-[#E8E0D0] bg-white p-4 text-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">SEO Preview</p>
              {metaTitle ? <p className="mt-2 font-medium text-[#1a0dab]">{metaTitle}</p> : null}
              {metaDescription ? <p className="mt-1 text-slate-600">{metaDescription}</p> : null}
            </div>
          ) : null}
          <div
            className="prose prose-slate max-w-none rounded-2xl border border-[#EDE4D4] bg-white p-6"
            dangerouslySetInnerHTML={{ __html: renderMarkdownPreview(body || "（暂无正文）") }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
