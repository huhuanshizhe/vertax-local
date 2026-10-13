"use client";

import { Link, useNavigate, useParams } from "react-router-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Copy,
  Columns2,
  Eye,
  Loader2,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { AiLoadingOverlay } from "@/components/growth/ai-loading-overlay";
import { GrowthConfirmDialog } from "@/components/growth/growth-confirm-dialog";
import { ContentPlanContextCard } from "@/components/growth/content-editor/content-plan-context-card";
import { ContentLiveEditDialog } from "@/components/growth/content-editor/content-live-edit-dialog";
import { ContentPreviewDialog } from "@/components/growth/content-editor/content-preview-dialog";
import { ContentSeoScorePanel } from "@/components/growth/content-editor/content-seo-score-panel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteGrowthContent,
  getContentPlan,
  getGrowthContent,
  getGrowthContentSeoScore,
  optimizeGrowthContentGeo,
  optimizeGrowthContentSeoMeta,
  updateGrowthContent,
  type ContentPlan,
  type GrowthContent,
  type SeoScorePayload,
} from "@/lib/growth/python-client";
import { cn } from "@/lib/utils";

function CollapsibleSection({
  title,
  open,
  onToggle,
  children,
  action,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#EDE4D4] bg-white">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <button type="button" className="flex flex-1 items-center gap-2 text-left" onClick={onToggle}>
          {open ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
          <span className="font-medium text-[#0B1B2B]">{title}</span>
        </button>
        {action}
      </div>
      {open ? (
        <div className="border-t border-[#EDE4D4] px-4 pb-4 pt-3 [overflow-anchor:none]">{children}</div>
      ) : null}
    </div>
  );
}

function FieldCopyButton({
  value,
  label,
  disabled,
}: {
  value: string;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-7 w-7 shrink-0 text-slate-400 hover:bg-[#F5F0E8] hover:text-[#0B1B2B]"
      disabled={disabled || !value.trim()}
      aria-label={`复制${label}`}
      title={`复制${label}`}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => toast.success(`${label}已复制`));
      }}
    >
      <Copy className="h-3.5 w-3.5" aria-hidden />
    </Button>
  );
}

export default function GrowthContentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [content, setContent] = useState<GrowthContent | null>(null);
  const [plan, setPlan] = useState<ContentPlan | null>(null);
  const [seoScore, setSeoScore] = useState<SeoScorePayload | null>(null);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [keywordsText, setKeywordsText] = useState("");
  const [body, setBody] = useState("");
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [geoVersion, setGeoVersion] = useState("");
  const [schemaText, setSchemaText] = useState("{}");
  const [expanded, setExpanded] = useState({
    seo: true,
    geo: true,
    schema: false,
  });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [liveEditOpen, setLiveEditOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isScoring, setIsScoring] = useState(false);
  const [isOptimizingGeo, setIsOptimizingGeo] = useState(false);
  const [isOptimizingMeta, setIsOptimizingMeta] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [regenerateConfirm, setRegenerateConfirm] = useState<"meta" | "geo" | null>(null);
  const scrollSnapshotRef = useRef<{ top: number; height: number } | null>(null);

  const isAiBusy = isOptimizingGeo || isOptimizingMeta;

  type ExpandedKey = keyof typeof expanded;

  function toggleSection(key: ExpandedKey) {
    const scrollEl = document.querySelector(".scrollbar-customer") as HTMLElement | null;
    if (scrollEl) {
      const { scrollTop, scrollHeight, clientHeight } = scrollEl;
      const nearBottom = scrollHeight - scrollTop - clientHeight < 80;
      scrollSnapshotRef.current = nearBottom ? { top: scrollTop, height: scrollHeight } : null;
    } else {
      scrollSnapshotRef.current = null;
    }
    setExpanded((state) => ({ ...state, [key]: !state[key] }));
  }

  useLayoutEffect(() => {
    const snapshot = scrollSnapshotRef.current;
    if (!snapshot) return;
    scrollSnapshotRef.current = null;

    const scrollEl = document.querySelector(".scrollbar-customer") as HTMLElement | null;
    if (!scrollEl) return;

    const delta = scrollEl.scrollHeight - snapshot.height;
    if (delta !== 0) {
      scrollEl.scrollTop = snapshot.top + delta;
    }
  }, [expanded]);

  const aiMeta = content?.ai_metadata || {};
  const primaryKeyword =
    (typeof aiMeta.primaryKeyword === "string" ? aiMeta.primaryKeyword : null) ||
    keywordsText.split(",")[0]?.trim() ||
    null;
  const framework = typeof aiMeta.framework === "string" ? aiMeta.framework : null;
  const isDraft = content?.status === "draft";

  const loadSeoScore = useCallback(async (contentId: string) => {
    setIsScoring(true);
    try {
      const score = await getGrowthContentSeoScore(contentId);
      setSeoScore(score);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "SEO 评分加载失败");
    } finally {
      setIsScoring(false);
    }
  }, []);

  const loadContent = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    try {
      const data = await getGrowthContent(id);
      setContent(data);
      setTitle(data.title);
      setSlug(data.slug || "");
      setExcerpt(data.excerpt || "");
      setKeywordsText(data.keywords.join(", "));
      setBody(data.content || "");
      setMetaTitle(data.meta_title || "");
      setMetaDescription(data.meta_description || "");
      setGeoVersion(data.geo_version || "");
      setSchemaText(JSON.stringify(data.schema_json || {}, null, 2));
      if (data.plan_id) {
        try {
          setPlan(await getContentPlan(data.plan_id));
        } catch {
          setPlan(null);
        }
      } else {
        setPlan(null);
      }
      await loadSeoScore(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载内容失败");
    } finally {
      setIsLoading(false);
    }
  }, [id, loadSeoScore]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  async function handleSave(markReady = false) {
    if (!id) return;
    let schemaJson: Record<string, unknown> | null = null;
    try {
      schemaJson = JSON.parse(schemaText) as Record<string, unknown>;
    } catch {
      toast.error("结构化数据 JSON 格式无效");
      return;
    }

    setIsSaving(true);
    try {
      const saved = await updateGrowthContent(id, {
        title: title.trim(),
        slug: slug || null,
        content: body,
        excerpt: excerpt || null,
        meta_title: metaTitle || null,
        meta_description: metaDescription || null,
        geo_version: geoVersion || null,
        schema_json: schemaJson,
        keywords: keywordsText
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        ...(markReady ? { status: "ready" } : {}),
      });
      setContent(saved);
      toast.success(markReady ? "已提交就绪" : "内容已保存");
      await loadSeoScore(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleOptimizeGeo() {
    if (!id) return;
    setIsOptimizingGeo(true);
    try {
      const saved = await optimizeGrowthContentGeo(id);
      setContent(saved);
      setGeoVersion(saved.geo_version || "");
      toast.success("GEO摘要已重新生成");
      await loadSeoScore(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "GEO 优化失败");
    } finally {
      setIsOptimizingGeo(false);
    }
  }

  async function handleOptimizeMeta() {
    if (!id) return;
    setIsOptimizingMeta(true);
    try {
      const saved = await optimizeGrowthContentSeoMeta(id);
      setContent(saved);
      setMetaTitle(saved.meta_title || "");
      setMetaDescription(saved.meta_description || "");
      if (saved.keywords?.length) setKeywordsText(saved.keywords.join(", "));
      toast.success("Meta 已优化");
      await loadSeoScore(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Meta 优化失败");
    } finally {
      setIsOptimizingMeta(false);
    }
  }

  async function handleDelete() {
    if (!id) return;
    setIsDeleting(true);
    try {
      await deleteGrowthContent(id);
      toast.success("已删除");
      navigate("/customer/growth/contents");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setIsDeleting(false);
      setDeleteOpen(false);
    }
  }

  if (!id) {
    return <div className="p-6 text-sm text-muted-foreground">无效的内容 ID</div>;
  }

  const planSourceLabel = content?.plan_title || plan?.title;
  const sourceMeta = [
    planSourceLabel ? `基于规划：${planSourceLabel}` : "手动创建",
    content?.generated_by === "ai" ? "AI 生成" : null,
    content?.status === "draft" ? "草稿" : content?.status === "ready" ? "就绪" : content?.status === "published" ? "已发布" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="-mt-4 space-y-0 pb-8 lg:-mt-5">
      {isAiBusy ? <AiLoadingOverlay message={isOptimizingGeo ? "AI正在生成GEO摘要" : "AI正在优化SEO"} /> : null}

      <header
        className="sticky -top-4 z-30 overflow-hidden rounded-b-xl border border-t-0 border-[#1E3348]/60 text-white shadow-[0_12px_32px_-20px_rgba(11,27,43,0.45)] lg:-top-5"
        style={{ background: "linear-gradient(135deg, #0B1B2B 0%, #132A40 100%)" }}
      >
        <div className="mx-auto max-w-7xl px-6 py-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 px-2 text-white/70 hover:bg-white/10 hover:text-white"
                asChild
              >
                <Link to="/customer/growth/contents">
                  <ArrowLeft className="mr-1.5 h-4 w-4" />
                  内容库
                </Link>
              </Button>
              <div className="hidden h-7 w-px shrink-0 bg-white/15 sm:block" aria-hidden />
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">
                  {title || "编辑内容"}
                </h1>
                <p className="truncate text-xs text-white/55">{sourceMeta}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            <Button
              variant="outline"
              className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              onClick={() => setPreviewOpen(true)}
            >
              <Eye className="mr-2 h-4 w-4" />
              预览
            </Button>
            <Button
              variant="outline"
              className="border-red-300/30 bg-red-500/10 text-red-100 hover:bg-red-500/20 hover:text-red-50"
              onClick={() => setDeleteOpen(true)}
              disabled={isDeleting}
            >
              {isDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              删除
            </Button>
            {isDraft ? (
              <>
                <Button
                  variant="outline"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
                  onClick={() => void handleSave(false)}
                  disabled={isSaving || isLoading}
                >
                  {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  保存
                </Button>
                <Button
                  variant="outline"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
                  onClick={() => void handleSave(true)}
                  disabled={isSaving || isLoading}
                >
                  {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  保存并提交就绪
                </Button>
              </>
            ) : (
              <Button
                className="bg-[#D4AF37] text-[#0B1B2B] hover:bg-[#E8C96A]"
                onClick={() => void handleSave(false)}
                disabled={isSaving || isLoading}
              >
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                保存
              </Button>
            )}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-6 pt-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {isLoading ? (
            <div className="flex items-center justify-center rounded-[28px] border border-white/60 bg-white/90 py-16 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              加载中…
            </div>
          ) : (
            <>
              <div className="rounded-[28px] border border-[#EDE4D4] bg-[#FFFCF7] p-5 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="content-title">标题</Label>
                    <FieldCopyButton value={title} label="标题" />
                  </div>
                  <Input id="content-title" value={title} onChange={(event) => setTitle(event.target.value)} />
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="content-slug">Slug</Label>
                      <FieldCopyButton value={slug} label="Slug" />
                    </div>
                    <Input id="content-slug" value={slug} onChange={(event) => setSlug(event.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="content-keywords">关键词（逗号分隔）</Label>
                      <FieldCopyButton value={keywordsText} label="关键词" />
                    </div>
                    <Input
                      id="content-keywords"
                      value={keywordsText}
                      onChange={(event) => setKeywordsText(event.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-[28px] border border-[#EDE4D4] bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="content-body" className="text-base font-medium text-[#0B1B2B]">
                    正文内容
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <FieldCopyButton value={body} label="正文" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="border-[#E8E0D0] bg-[#FFFCF7] text-[#0B1B2B] hover:bg-[#F5F0E8]"
                      onClick={() => setLiveEditOpen(true)}
                    >
                      <Columns2 className="mr-2 h-4 w-4" />
                      预览编辑
                    </Button>
                    <span className="text-xs text-slate-400">Markdown</span>
                  </div>
                </div>
                <Textarea
                  id="content-body"
                  className="min-h-[420px] font-mono text-sm leading-relaxed"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
              </div>

              <div className="rounded-[28px] border border-[#EDE4D4] bg-white p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="content-excerpt">摘要</Label>
                  <FieldCopyButton value={excerpt} label="摘要" />
                </div>
                <Textarea
                  id="content-excerpt"
                  rows={3}
                  value={excerpt}
                  onChange={(event) => setExcerpt(event.target.value)}
                  placeholder="用于列表与搜索摘要展示"
                />
              </div>

              <CollapsibleSection
                title="SEO 设置"
                open={expanded.seo}
                onToggle={() => toggleSection("seo")}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRegenerateConfirm("meta")}
                    disabled={isOptimizingMeta}
                  >
                    {isOptimizingMeta ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                    AI 优化 Meta
                  </Button>
                }
              >
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="meta-title">Meta Title</Label>
                      <div className="flex items-center gap-1">
                        <span className={cn("text-xs", metaTitle.length > 100 ? "text-amber-600" : "text-slate-400")}>
                          {metaTitle.length}/100
                        </span>
                        <FieldCopyButton value={metaTitle} label="Meta Title" />
                      </div>
                    </div>
                    <Input id="meta-title" value={metaTitle} onChange={(event) => setMetaTitle(event.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="meta-description">Meta Description</Label>
                      <div className="flex items-center gap-1">
                        <span className={cn("text-xs", metaDescription.length > 200 ? "text-amber-600" : "text-slate-400")}>
                          {metaDescription.length}/200
                        </span>
                        <FieldCopyButton value={metaDescription} label="Meta Description" />
                      </div>
                    </div>
                    <Textarea
                      id="meta-description"
                      rows={4}
                      value={metaDescription}
                      onChange={(event) => setMetaDescription(event.target.value)}
                    />
                  </div>
                </div>
              </CollapsibleSection>

              <CollapsibleSection
                title="GEO摘要"
                open={expanded.geo}
                onToggle={() => toggleSection("geo")}
                action={
                  <div className="flex items-center gap-1.5">
                    <FieldCopyButton value={geoVersion} label="GEO摘要" />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRegenerateConfirm("geo")}
                      disabled={isOptimizingGeo}
                    >
                      {isOptimizingGeo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                      重新生成
                    </Button>
                  </div>
                }
              >
                <Textarea
                  className="min-h-[240px] text-sm leading-relaxed"
                  value={geoVersion}
                  onChange={(event) => setGeoVersion(event.target.value)}
                  placeholder="供 AI 引擎引用的 GEO摘要文本"
                />
              </CollapsibleSection>

              <CollapsibleSection
                title="FAQPage JSON-LD"
                open={expanded.schema}
                onToggle={() => toggleSection("schema")}
                action={<FieldCopyButton value={schemaText} label="JSON-LD" />}
              >
                <Textarea
                  className="min-h-[240px] font-mono text-xs"
                  value={schemaText}
                  onChange={(event) => setSchemaText(event.target.value)}
                />
              </CollapsibleSection>
            </>
          )}
        </div>

        <div className="min-w-0">
          <div className="space-y-4 xl:sticky xl:top-[4.75rem]">
            <ContentSeoScorePanel
              seoScore={seoScore}
              isScoring={isScoring}
              onRefresh={() => void loadSeoScore(id)}
              primaryKeyword={primaryKeyword}
              framework={framework}
            />
            <ContentPlanContextCard planTitle={content?.plan_title} plan={plan} />
          </div>
        </div>
      </div>

      <ContentLiveEditDialog
        open={liveEditOpen}
        onOpenChange={setLiveEditOpen}
        value={body}
        onConfirm={setBody}
      />

      <ContentPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={title}
        body={body}
        metaTitle={metaTitle}
        metaDescription={metaDescription}
        excerpt={excerpt}
      />

      <GrowthConfirmDialog
        open={regenerateConfirm !== null}
        title={regenerateConfirm === "meta" ? "确认优化 Meta" : "确认重新生成 GEO摘要"}
        message={
          regenerateConfirm === "meta"
            ? "将基于当前正文内容重新生成 Meta Title、Meta Description 和关键词，现有 SEO 设置将被覆盖。"
            : "将基于当前正文内容重新生成 GEO摘要，现有内容将被覆盖。"
        }
        confirmText={regenerateConfirm === "meta" ? "确认优化" : "确认重新生成"}
        cancelText="再想想"
        onCancel={() => setRegenerateConfirm(null)}
        onConfirm={() => {
          const action = regenerateConfirm;
          setRegenerateConfirm(null);
          if (action === "meta") void handleOptimizeMeta();
          else if (action === "geo") void handleOptimizeGeo();
        }}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定删除「{title || "此内容"}」？删除后不可恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
