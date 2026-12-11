"use client";

import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";

export function LegacyRouteRedirect({
  href,
  title,
}: {
  href: string;
  title: string;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    navigate(href, { replace: true });
  }, [href, navigate]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center px-6 py-16">
      <div className="rounded-3xl border border-[#E9E1D4] bg-[#FFFDF8] px-8 py-6 text-center shadow-[0_24px_60px_-40px_rgba(11,27,43,0.35)]">
        <h1 className="text-lg font-semibold text-[#0B1B2B]">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">旧入口已废弃，正在跳转到最新工作台。</p>
        <Link to={href} replace className="mt-4 inline-flex text-sm font-medium text-[#7A5B00]">
          如果没有自动跳转，点这里继续
        </Link>
      </div>
    </div>
  );
}
