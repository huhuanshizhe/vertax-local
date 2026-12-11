"use client";

import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";

interface AiLoadingOverlayProps {
  message: string;
}

export function AiLoadingOverlay({ message }: AiLoadingOverlayProps) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center bg-[#0B1B2B]/24 px-4 backdrop-blur-[3px]"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="inline-flex w-auto max-w-fit items-center gap-2.5 rounded-full border border-[#E8E0D0] bg-white px-6 py-3 text-[15px] font-semibold text-[#0B1B2B] shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]">
        <Loader2 size={17} className="animate-spin text-[#8B6A1C]" />
        <p className="leading-none text-[#0B1B2B]">{message}</p>
      </div>
    </div>,
    document.body
  );
}
