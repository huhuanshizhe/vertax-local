"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { MarkdownToolbar } from "@/components/growth/content-editor/markdown-toolbar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { renderMarkdownPreview } from "@/lib/growth/markdown-preview";
import { useUndoRedo } from "@/lib/growth/use-undo-redo";
import { cn } from "@/lib/utils";

const PREVIEW_DEBOUNCE_MS = 300;

export interface ContentLiveEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onConfirm: (next: string) => void;
}

export function ContentLiveEditDialog({ open, onOpenChange, value, onConfirm }: ContentLiveEditDialogProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { value: draft, commit, undo, redo, reset, canUndo, canRedo } = useUndoRedo(value);
  const [previewHtml, setPreviewHtml] = useState(() => renderMarkdownPreview(value));
  const [isPreviewStale, setIsPreviewStale] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [pendingClose, setPendingClose] = useState(false);

  const isDirty = draft !== value;

  useEffect(() => {
    if (open) {
      reset(value);
      setPreviewHtml(renderMarkdownPreview(value));
      setIsPreviewStale(false);
      setPendingClose(false);
      setDiscardConfirmOpen(false);
    }
  }, [open, value, reset]);

  useEffect(() => {
    if (!open) return;
    setIsPreviewStale(true);
    const timer = window.setTimeout(() => {
      setPreviewHtml(renderMarkdownPreview(draft));
      setIsPreviewStale(false);
    }, PREVIEW_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, open]);

  function requestClose() {
    if (isDirty) {
      setPendingClose(true);
      setDiscardConfirmOpen(true);
      return;
    }
    onOpenChange(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      requestClose();
      return;
    }
    onOpenChange(true);
  }

  function handleConfirm() {
    onConfirm(draft);
    onOpenChange(false);
    toast.success("正文已更新");
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const isMod = event.ctrlKey || event.metaKey;
    if (!isMod) return;

    if (event.key === "z" && !event.shiftKey) {
      event.preventDefault();
      undo();
      return;
    }
    if (event.key === "y" || (event.key === "z" && event.shiftKey) || (event.key === "Z" && event.shiftKey)) {
      event.preventDefault();
      redo();
    }
  }

  function dismissDiscardConfirm() {
    setDiscardConfirmOpen(false);
    setPendingClose(false);
  }

  function confirmDiscard() {
    setDiscardConfirmOpen(false);
    if (pendingClose) {
      setPendingClose(false);
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          showCloseButton
          className="flex max-h-[90vh] max-w-[min(1200px,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1200px,96vw)]"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            window.requestAnimationFrame(() => textareaRef.current?.focus());
          }}
        >
          <div className="relative flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0 border-b border-[#E8E0D0] bg-[#FFFCF7] px-5 py-4 text-left">
            <DialogTitle className="text-base font-semibold text-[#0B1B2B]">预览编辑</DialogTitle>
            <MarkdownToolbar
              textareaRef={textareaRef}
              value={draft}
              onChange={commit}
              onUndo={undo}
              onRedo={redo}
              canUndo={canUndo}
              canRedo={canRedo}
              className="mt-3"
            />
          </DialogHeader>

          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
            <div className="flex min-h-[50vh] flex-col border-b border-[#E8E0D0] lg:min-h-0 lg:border-b-0 lg:border-r">
              <div className="border-b border-[#EDE4D4] bg-[#F7F3EA] px-4 py-2 text-xs font-medium text-slate-500">
                源内容
              </div>
              <textarea
                ref={textareaRef}
                className="min-h-0 flex-1 resize-none border-0 bg-white p-4 font-mono text-sm leading-relaxed text-[#0B1B2B] outline-none focus:ring-0"
                value={draft}
                onChange={(event) => commit(event.target.value)}
                onKeyDown={handleKeyDown}
                spellCheck={false}
              />
            </div>

            <div className="flex min-h-[40vh] flex-col lg:min-h-0">
              <div className="flex items-center justify-between border-b border-[#EDE4D4] bg-[#F7F3EA] px-4 py-2">
                <span className="text-xs font-medium text-slate-500">实时预览</span>
                {isPreviewStale ? (
                  <span className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    更新中…
                  </span>
                ) : null}
              </div>
              <div
                className={cn(
                  "max-w-none flex-1 overflow-y-auto p-4 transition-opacity duration-200",
                  isPreviewStale ? "opacity-60" : "opacity-100"
                )}
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-[#E8E0D0] bg-[#FFFCF7] px-5 py-4">
            <Button
              variant="outline"
              className="border-[#E8E0D0] text-[#0B1B2B] hover:bg-[#FBF6EC] hover:text-[#0B1B2B]"
              onClick={requestClose}
            >
              取消
            </Button>
            <Button className="bg-[#0B1B2B] text-white hover:bg-[#132A40]" onClick={handleConfirm}>
              确认
            </Button>
          </DialogFooter>

          {discardConfirmOpen ? (
            <div
              className="absolute inset-0 z-[60] flex items-center justify-center bg-[rgba(11,18,32,0.6)] p-4"
              onClick={dismissDiscardConfirm}
            >
              <div
                className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E8E0D0] bg-[#FFFCF7] shadow-[0_16px_48px_-12px_rgba(0,0,0,0.35)]"
                onClick={(event) => event.stopPropagation()}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="discard-edit-title"
                aria-describedby="discard-edit-desc"
              >
                <div className="border-b border-[#E8E0D0] bg-[#F7F3E8] px-5 py-4">
                  <p id="discard-edit-title" className="text-sm font-bold text-[#0B1220]">
                    放弃未保存的修改？
                  </p>
                </div>
                <div className="px-5 py-4">
                  <p id="discard-edit-desc" className="text-sm text-slate-600">
                    关闭后，弹窗内的编辑内容将不会回填到正文。
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-[#E8E0D0] px-5 py-3">
                  <Button type="button" variant="outline" size="sm" onClick={dismissDiscardConfirm}>
                    继续编辑
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-[#D4AF37] text-[#0B1220] hover:bg-[#E8C96A]"
                    onClick={confirmDiscard}
                  >
                    放弃修改
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          </div>
        </DialogContent>
      </Dialog>
  );
}
