"use client";

import type { RefObject } from "react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { applyMarkdownAction, type MarkdownAction } from "@/lib/growth/markdown-editor";
import { cn } from "@/lib/utils";

const TOOLBAR_ITEMS: { action: MarkdownAction; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { action: "h1", label: "一级标题", icon: Heading1 },
  { action: "h2", label: "二级标题", icon: Heading2 },
  { action: "h3", label: "三级标题", icon: Heading3 },
  { action: "bold", label: "粗体", icon: Bold },
  { action: "italic", label: "斜体", icon: Italic },
  { action: "strike", label: "删除线", icon: Strikethrough },
  { action: "bulletList", label: "无序列表", icon: List },
  { action: "orderedList", label: "有序列表", icon: ListOrdered },
  { action: "blockquote", label: "引用", icon: Quote },
  { action: "link", label: "链接", icon: Link },
  { action: "inlineCode", label: "行内代码", icon: Code },
  { action: "codeBlock", label: "代码块", icon: Code },
  { action: "hr", label: "分隔线", icon: Minus },
];

export interface MarkdownToolbarProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  className?: string;
}

function ToolbarIconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          tabIndex={-1}
          disabled={disabled}
          className="h-8 w-8 text-slate-600 hover:bg-[#F5F0E8] hover:text-[#0B1B2B] disabled:opacity-40"
          onClick={onClick}
        >
          {children}
          <span className="sr-only">{label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function MarkdownToolbar({
  textareaRef,
  value,
  onChange,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  className,
}: MarkdownToolbarProps) {
  function handleAction(action: MarkdownAction) {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const result = applyMarkdownAction(action, value, { start, end });
    onChange(result.value);

    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  return (
    <TooltipProvider delayDuration={400}>
      <div className={cn("flex flex-wrap items-center gap-0.5", className)}>
        <ToolbarIconButton label="撤销" disabled={!canUndo} onClick={() => onUndo?.()}>
          <Undo2 className="h-4 w-4" />
        </ToolbarIconButton>
        <ToolbarIconButton label="重做" disabled={!canRedo} onClick={() => onRedo?.()}>
          <Redo2 className="h-4 w-4" />
        </ToolbarIconButton>
        <div className="mx-1 h-5 w-px bg-[#E8E0D0]" aria-hidden />
        {TOOLBAR_ITEMS.map((item, index) => {
          const Icon = item.icon;
          const showDivider = index === 3 || index === 6 || index === 9;
          return (
            <div key={item.action} className="flex items-center">
              {showDivider ? <div className="mx-1 h-5 w-px bg-[#E8E0D0]" aria-hidden /> : null}
              <ToolbarIconButton label={item.label} onClick={() => handleAction(item.action)}>
                <Icon className="h-4 w-4" />
              </ToolbarIconButton>
            </div>
          );
        })}
      </div>
    </TooltipProvider>
  );
}
