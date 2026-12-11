"use client";

import { useState, useEffect } from "react";
import { Check, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import { COVER_IMAGES } from "@/lib/social/cover-images";

export interface CoverImagePickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  images?: string[];
  currentImage?: string | null;
  onSelect: (imageUrl: string) => void;
  title?: string;
}

export function CoverImagePicker({
  open,
  onOpenChange,
  images = COVER_IMAGES,
  currentImage,
  onSelect,
  title = "选择头图",
}: CoverImagePickerProps) {
  const [selected, setSelected] = useState<string | null>(currentImage ?? null);

  useEffect(() => {
    if (open) {
      setSelected(currentImage ?? null);
    }
  }, [open, currentImage]);

  // Convert high-res URL to thumbnail for faster grid loading
  const toThumbnail = (url: string): string =>
    url.replace(/w=\d+&h=\d+/, "w=300&h=200");

  const handleConfirm = () => {
    if (selected) {
      onSelect(selected);
      onOpenChange(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleConfirm();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onKeyDown={handleKeyDown}
        className="!max-w-2xl p-0 overflow-hidden rounded-[28px] border border-[#E8E0D0] bg-white shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E8E0D0] px-6 py-4">
          <h3 className="text-xl font-semibold text-[#0B1B2B]">{title}</h3>
          <button
            onClick={() => onOpenChange(false)}
            className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] p-2 text-slate-500 transition-colors hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Image Grid */}
        <div className="max-h-[60vh] overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-3 gap-3">
            {images.map((img) => {
              const isSelected = selected === img;
              return (
                <button
                  key={img}
                  type="button"
                  onClick={() => setSelected(img)}
                  className={`relative aspect-[3/2] overflow-hidden rounded-xl border-2 transition-all ${
                    isSelected
                      ? "border-[#D4AF37] shadow-md"
                      : "border-transparent hover:border-[#E8E0D0]"
                  }`}
                >
                  <img
                    src={toThumbnail(img)}
                    alt=""
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  {isSelected && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#D4AF37] text-white shadow-lg">
                        <Check size={16} strokeWidth={3} />
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-[#E8E0D0] px-6 py-4">
          <button
            onClick={() => onOpenChange(false)}
            className="inline-flex h-11 items-center justify-center rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-white"
          >
            取消
          </button>
          <button
            onClick={handleConfirm}
            disabled={!selected}
            className="inline-flex h-11 items-center justify-center rounded-2xl bg-[#0B1B2B] px-5 text-sm font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            确认
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
