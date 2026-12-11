"use client";

import { createPortal } from "react-dom";

export interface GrowthConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function GrowthConfirmDialog({
  open,
  title,
  message,
  confirmText = "确认",
  cancelText = "再想想",
  onConfirm,
  onCancel,
}: GrowthConfirmDialogProps) {
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="pointer-events-auto fixed inset-0 z-[60] flex items-center justify-center p-4"
      style={{ background: "rgba(11,18,32,0.6)" }}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl"
        style={{
          background: "#FFFCF7",
          border: "1px solid #E8E0D0",
          boxShadow: "0 16px 48px -12px rgba(0,0,0,0.35)",
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="border-b border-[#E8E0D0] bg-[#F7F3E8] px-5 py-4">
          <p className="text-sm font-bold text-[#0B1220]">{title}</p>
        </div>
        <div className="px-5 py-4">
          <p className="whitespace-pre-line text-sm text-slate-600">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[#E8E0D0] px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#E8E0D0] px-3 py-1.5 text-xs text-slate-500 transition-colors hover:bg-[#F7F3E8]"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#0B1220]"
            style={{ background: "linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)" }}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
