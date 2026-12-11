"use client";

import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export interface GrowthHeaderStat {
  label: string;
  value: string | number;
  tone?: "default" | "gold" | "success" | "muted";
}

export interface GrowthPageHeaderProps {
  layer: string;
  title: string;
  description: string;
  motto?: string;
  icon: LucideIcon;
  stats?: GrowthHeaderStat[];
  actions?: React.ReactNode;
  footer?: React.ReactNode;
}

const STAT_TONE_CLASS: Record<NonNullable<GrowthHeaderStat["tone"]>, string> = {
  default: "text-[#0B1B2B]",
  gold: "text-[#9A7B2E]",
  success: "text-emerald-700",
  muted: "text-slate-500",
};

function GrowthHeaderStats({ stats }: { stats: GrowthHeaderStat[] }) {
  if (stats.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-y-1 text-sm">
      {stats.map((stat, index) => (
        <div key={stat.label} className="flex items-center">
          {index > 0 ? (
            <span className="mx-3 text-slate-300 select-none" aria-hidden>
              ·
            </span>
          ) : null}
          <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-xs text-slate-500">{stat.label}</span>
            <span
              className={cn("font-semibold tabular-nums", STAT_TONE_CLASS[stat.tone || "default"])}
            >
              {stat.value}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function GrowthPageHeader({
  layer,
  title,
  description,
  motto,
  icon: Icon,
  stats = [],
  actions,
  footer,
}: GrowthPageHeaderProps) {
  return (
    <header className="overflow-hidden rounded-[28px] border border-[#E8DFCF] bg-gradient-to-br from-white via-[#FFFCF7] to-[#F3EBDD] shadow-[0_18px_48px_-28px_rgba(11,27,43,0.35)]">
      <div className="relative px-6 pb-5 pt-6 lg:px-8">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#D4AF37]/10 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -left-10 top-8 h-32 w-32 rounded-full bg-[#0B1B2B]/5 blur-2xl"
          aria-hidden
        />

        <div
          className={cn(
            "relative grid gap-4",
            stats.length > 0 || actions
              ? "lg:grid-cols-[minmax(0,1fr)_auto] lg:grid-rows-[auto_1fr] lg:gap-x-8 lg:gap-y-3"
              : undefined
          )}
        >
          <div className={cn("min-w-0", stats.length > 0 && "lg:row-span-2")}>
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/25 bg-[#0B1B2B] shadow-[0_10px_30px_-12px_rgba(11,27,43,0.55)]">
                <Icon className="h-6 w-6 text-[#D4AF37]" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <div className="mb-2 inline-flex items-center rounded-full border border-[#D4AF37]/30 bg-[#FBF6EC] px-3 py-1 text-[11px] font-semibold tracking-[0.18em] text-[#8B6F2E] uppercase">
                  {layer}
                </div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#0B1B2B] lg:text-[1.65rem]">
                  {title}
                </h1>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">{description}</p>
                {motto ? (
                  <p className="mt-2 max-w-2xl text-sm font-medium text-[#9A7B2E]/90">{motto}</p>
                ) : null}
              </div>
            </div>
          </div>

          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 lg:col-start-2 lg:row-start-1 lg:pt-1">
              {actions}
            </div>
          ) : null}

          {stats.length > 0 ? (
            <div className="flex justify-end lg:col-start-2 lg:row-start-2 lg:self-end">
              <GrowthHeaderStats stats={stats} />
            </div>
          ) : null}
        </div>

        {footer ? <div className="relative mt-4 border-t border-[#EDE4D4] pt-4">{footer}</div> : null}
      </div>
    </header>
  );
}
