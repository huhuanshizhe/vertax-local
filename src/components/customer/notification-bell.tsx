"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { Bell, CheckCheck, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
  actionUrl: string | null;
}

const TYPE_CONFIG: Record<string, { label: string; dotColor: string }> = {
  tier_a_lead: { label: "雷达", dotColor: "#D4AF37" },
  geo_citation: { label: "GEO", dotColor: "#22C55E" },
  publish_failed: { label: "社媒", dotColor: "#EF4444" },
  system: { label: "系统", dotColor: "#60A5FA" },
};

const MOCK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "mock-tier-a",
    type: "tier_a_lead",
    title: "发现 A 级候选企业",
    body: "TechNova GmbH 已通过获客雷达初筛，建议尽快查看详情。",
    readAt: null,
    createdAt: new Date(Date.now() - 12 * 60 * 1000),
    actionUrl: "/customer/radar/candidates",
  },
  {
    id: "mock-publish-failed",
    type: "publish_failed",
    title: "LinkedIn 发布未完成",
    body: "上次多平台发布中 LinkedIn 渠道未返回成功，可前往内容发布重试。",
    readAt: null,
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    actionUrl: "/customer/social",
  },
  {
    id: "mock-system",
    type: "system",
    title: "Python 服务已就绪",
    body: "本地 Python 服务连接正常，各模块可正常使用。",
    readAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000),
    actionUrl: null,
  },
];

function timeAgo(date: Date): string {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins}分钟前`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}小时前`;
  return `${Math.floor(hrs / 24)}天前`;
}

function countUnread(items: NotificationItem[]) {
  return items.filter((n) => !n.readAt).length;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => [...MOCK_NOTIFICATIONS]);
  const unread = useMemo(() => countUnread(notifications), [notifications]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  function handleMarkRead(id: string) {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date() } : n)),
    );
  }

  function handleMarkAll() {
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date() })));
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="relative flex items-center justify-center w-9 h-9 rounded-lg transition-all hover:bg-white/5"
        style={{ color: "rgba(255,255,255,0.55)" }}
        aria-label={unread > 0 ? `通知 (${unread}条未读)` : "通知"}
      >
        <Bell size={16} />
        {unread > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 rounded-full text-[9px] font-bold flex items-center justify-center px-0.5"
            style={{ background: "#EF4444", color: "white" }}
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 rounded-2xl overflow-hidden z-50"
          style={{
            background: "#0F1728",
            border: "1px solid rgba(255,255,255,0.08)",
            boxShadow: "0 16px 48px -8px rgba(0,0,0,0.6)",
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-3"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center gap-2">
              <Bell size={13} style={{ color: "#D4AF37" }} />
              <span className="text-white text-sm font-semibold">通知</span>
              {unread > 0 && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded-full font-bold"
                  style={{ background: "rgba(239,68,68,0.15)", color: "#EF4444" }}
                >
                  {unread} 未读
                </span>
              )}
            </div>
            {unread > 0 && (
              <button
                onClick={handleMarkAll}
                className="flex items-center gap-1 text-[10px] transition-colors"
                aria-label="标记全部已读"
                style={{ color: "rgba(255,255,255,0.35)" }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "#D4AF37")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "rgba(255,255,255,0.35)")}
              >
                <CheckCheck size={11} />
                全部已读
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto scrollbar-hide">
            {notifications.length === 0 ? (
              <div className="py-10 text-center">
                <Bell size={24} className="mx-auto mb-2" style={{ color: "rgba(255,255,255,0.15)" }} />
                <p className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>暂无通知</p>
              </div>
            ) : (
              notifications.map((n) => {
                const cfg = TYPE_CONFIG[n.type] ?? TYPE_CONFIG.system;
                const isUnread = !n.readAt;
                return (
                  <div
                    key={n.id}
                    className="flex items-start gap-3 px-4 py-3 cursor-pointer transition-colors"
                    style={{
                      borderBottom: "1px solid rgba(255,255,255,0.04)",
                      background: isUnread ? "rgba(212,175,55,0.03)" : "transparent",
                    }}
                    onClick={() => isUnread && handleMarkRead(n.id)}
                  >
                    <div className="flex flex-col items-center gap-1 shrink-0 mt-0.5">
                      <div
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: isUnread ? cfg.dotColor : "rgba(255,255,255,0.15)" }}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span
                          className="text-[9px] px-1.5 py-0.5 rounded font-bold uppercase"
                          style={{
                            background: `${cfg.dotColor}18`,
                            color: cfg.dotColor,
                          }}
                        >
                          {cfg.label}
                        </span>
                        <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.25)" }}>
                          {timeAgo(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-white leading-snug truncate">{n.title}</p>
                      <p className="text-[11px] mt-0.5 line-clamp-2" style={{ color: "rgba(255,255,255,0.45)" }}>
                        {n.body}
                      </p>
                      {n.actionUrl && (
                        <Link
                          to={n.actionUrl}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 mt-1.5 text-[10px] font-medium"
                          style={{ color: "#D4AF37" }}
                        >
                          查看详情
                          <ExternalLink size={9} />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
