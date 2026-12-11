"use client";

import { Link, useLocation } from "react-router-dom";

import { getNavItemByKey, getSortedSubItems } from "@/config/nav";
import { cn } from "@/lib/utils";

export function GrowthSubNav() {
  const location = useLocation();
  const growthNav = getNavItemByKey("growth");
  const subItems = growthNav ? getSortedSubItems(growthNav) : [];

  return (
    <div className="flex flex-wrap gap-2">
      {subItems.map((item) => {
        const active = location.pathname === item.href || location.pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.key}
            to={item.href}
            className={cn(
              "rounded-full px-4 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-[#0B1B2B] text-white"
                : "bg-white/80 text-[#0B1B2B] hover:bg-white"
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
