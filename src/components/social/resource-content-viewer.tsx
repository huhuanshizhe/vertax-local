import { FileText, X, Eye, ExternalLink } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/**
 * 通用资源内容查看器
 * 展示从文件/网页中解析出的文字内容和摘要
 *
 * 数据源：MediaResource 表（python-service/src/modules/social/models.py）
 * - parsedContent: 完整解析文本
 * - parsedSummary: 内容摘要
 * - originalName / fileName: 文件名
 * - fileSize: 文件大小（字节）
 * - extension / suffix: 文件扩展名
 * - resourceType: "file" | "url"
 */

export type ResourceContentData = {
  fileName?: string | null;
  originalName?: string | null;
  fileSize?: number | null;
  extension?: string | null;
  suffix?: string | null;
  content?: string | null;
  summary?: string | null;
  parsedContent?: string | null;
  parsedSummary?: string | null;
  resourceType?: "file" | "url";
  sourceUrl?: string | null;
  title?: string | null;
};

interface ResourceContentViewerProps {
  resource: ResourceContentData | null;
  onClose: () => void;
}

function getDisplayName(res: ResourceContentData): string {
  if (res.resourceType === "url") return "网页";
  return res.fileName || res.originalName || "未命名文件";
}

function getDisplaySubtitle(res: ResourceContentData): string {
  if (res.resourceType === "url") return res.sourceUrl || res.title || "";
  return [getFileExt(res), getFileSizeText(res)].filter(Boolean).join(" · ");
}

function getFileSizeText(res: ResourceContentData): string {
  const size = res.fileSize;
  if (typeof size !== "number" || size === 0) return "";
  if (size < 1024) return `${size} 字节`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileExt(res: ResourceContentData): string {
  return res.extension || res.suffix || "";
}

export function ResourceContentViewer({ resource, onClose }: ResourceContentViewerProps) {
  if (!resource) return null;

  const content = resource.content || resource.parsedContent || null;
  const summary = resource.summary || resource.parsedSummary || null;
  const hasContent = content || summary;

  return (
    <Dialog open={resource !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className="!max-w-2xl p-0 overflow-hidden rounded-[28px] border border-[#E8E0D0] bg-white shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E8E0D0] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100">
              <FileText size={16} className="text-slate-500" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-[#0B1B2B]">{getDisplayName(resource)}</h3>
              <p className="text-xs text-slate-400 truncate max-w-[320px]">{getDisplaySubtitle(resource)}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="cursor-pointer rounded-full border border-[#E8E0D0] bg-[#FCFAF7] p-2 text-slate-500 transition-colors hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[60vh] overflow-y-auto overflow-x-hidden px-6 py-5">
          {hasContent ? (
            <>
              {summary && (
                <div className="mb-4">
                  <h4 className="mb-2 text-sm font-medium text-[#0B1B2B]">内容摘要</h4>
                  <p className="rounded-lg bg-[#FAFAF8] p-3 text-sm leading-relaxed text-slate-600 whitespace-pre-wrap">
                    {summary}
                  </p>
                </div>
              )}
              {content && (
                <div>
                  <h4 className="mb-2 text-sm font-medium text-[#0B1B2B]">{resource.resourceType === "url" ? "网页内容" : "文件内容"}</h4>
                  <div className="whitespace-pre-wrap break-words rounded-lg border border-[#E8E0D0] bg-[#FAFAF8] p-4 text-xs leading-relaxed text-slate-500">
                    {content}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-[#E8E0D0] bg-[#FAFAF8] p-8 text-center">
              <FileText size={24} className="mx-auto text-slate-300" />
              <p className="mt-2 text-sm text-slate-500">未解析出文字内容</p>
              <p className="mt-1 text-xs text-slate-400">图片等文件可能无法提取文字，但仍可作为活动素材</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-[#E8E0D0] px-6 py-4">
          <button
            onClick={onClose}
            className="inline-flex h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#0B1B2B] px-6 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
          >
            关闭
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 查看内容按钮（配合 ResourceContentViewer 使用） */
export function ViewContentButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:bg-[#FCFAF7]"
      title="查看内容"
    >
      <Eye size={12} /> 查看内容
    </button>
  );
}

/** 源文件按钮 — 浏览器模式下通过 URL 打开文件 */
export function SourceFileButton({ fileUrl }: { fileUrl: string }) {
  return (
    <button
      onClick={() => window.open(fileUrl, "_blank")}
      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:bg-[#FCFAF7]"
      title="源文件"
    >
      <ExternalLink size={12} /> 源文件
    </button>
  );
}

/** 查看文件按钮 — 桌面客户端模式下打开文件夹并定位文件 */
export function ViewSourceFileButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#0EA5E9]/15 bg-[#0EA5E9]/6 px-2.5 py-1.5 text-xs text-[#0EA5E9] transition-colors hover:bg-[#0EA5E9]/12"
      title="查看文件"
    >
      <ExternalLink size={12} /> 查看文件
    </button>
  );
}
