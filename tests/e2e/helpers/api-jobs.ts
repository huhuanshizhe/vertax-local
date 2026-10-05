import type { APIRequestContext } from "@playwright/test";
import { NODE_BASE } from "./auth";
import { waitUntil } from "./wait";

export type JobJson = Record<string, unknown>;

function isTerminalStatus(
  status: string | null | undefined,
  ok: string[],
  bad: string[] = ["failed"],
): "ok" | "bad" | "pending" {
  const s = String(status || "").toLowerCase();
  if (bad.includes(s)) return "bad";
  if (ok.includes(s)) return "ok";
  return "pending";
}

export async function waitJobOk(
  fetch: () => Promise<JobJson>,
  opts: {
    label: string;
    timeoutMs?: number;
    intervalMs?: number;
    ok?: string[];
    bad?: string[];
    getStatus?: (r: JobJson) => string | null | undefined;
    getError?: (r: JobJson) => string | null | undefined;
    isDone?: (r: JobJson) => boolean;
    assertOk?: (r: JobJson) => boolean | void;
  },
): Promise<JobJson> {
  const ok = opts.ok ?? ["completed"];
  const bad = opts.bad ?? ["failed"];
  const getStatus = opts.getStatus ?? ((r) => (r.status as string | undefined) ?? null);
  const getError =
    opts.getError ??
    ((r) => (r.error as string | null | undefined) ?? (r.errorMessage as string | null | undefined) ?? null);

  let last: JobJson | null = null;
  await waitUntil(
    async () => {
      last = await fetch();
      const err = getError(last);
      const status = getStatus(last);

      if (opts.isDone) {
        if (!opts.isDone(last)) return false;
        if (err) throw new Error(`${opts.label} failed: ${err}`);
        if (status && bad.includes(String(status).toLowerCase())) {
          throw new Error(`${opts.label} failed status=${status}: ${err || ""}`);
        }
        if (opts.assertOk && opts.assertOk(last) === false) {
          throw new Error(`${opts.label} reached terminal state but data assertion failed`);
        }
        return true;
      }

      const term = isTerminalStatus(status, ok, bad);
      if (term === "bad") throw new Error(`${opts.label} failed status=${status}: ${err || ""}`);
      if (term !== "ok") return false;
      if (err) throw new Error(`${opts.label} failed: ${err}`);
      if (opts.assertOk && opts.assertOk(last) === false) {
        throw new Error(`${opts.label} reached terminal state but data assertion failed`);
      }
      return true;
    },
    {
      timeoutMs: opts.timeoutMs,
      intervalMs: opts.intervalMs ?? 1_500,
      label: opts.label,
    },
  );
  return last!;
}

export function packHasContent(content: unknown): boolean {
  if (!content || typeof content !== "object") return false;
  const c = content as Record<string, unknown>;
  const pack =
    c.outreachPack && typeof c.outreachPack === "object"
      ? (c.outreachPack as Record<string, unknown>)
      : c;
  return Boolean(
    (Array.isArray(pack.openings) && pack.openings.length > 0) ||
      (Array.isArray(pack.emails) && pack.emails.length > 0) ||
      (Array.isArray(pack.emailDrafts) && pack.emailDrafts.length > 0) ||
      (pack.playbook && typeof pack.playbook === "object") ||
      (typeof pack.summary === "string" && pack.summary.trim()) ||
      (typeof pack.strategy === "string" && pack.strategy.trim()),
  );
}

export function dossierHasContent(content: unknown): boolean {
  if (!content || typeof content !== "object") return false;
  const c = content as Record<string, unknown>;
  return Boolean(
    (typeof c.summary === "string" && c.summary.trim()) ||
      (typeof c.overview === "string" && c.overview.trim()) ||
      (Array.isArray(c.highlights) && c.highlights.length > 0) ||
      (Array.isArray(c.keyPoints) && c.keyPoints.length > 0) ||
      Object.keys(c).length > 0,
  );
}

export function topicClusterHasContent(content: unknown): boolean {
  if (!content || typeof content !== "object") return false;
  const c = content as Record<string, unknown>;
  const tc = c.topicCluster;
  if (!tc || typeof tc !== "object") return false;
  const clusters = (tc as Record<string, unknown>).clusters;
  return Array.isArray(clusters) ? clusters.length > 0 : Object.keys(tc as object).length > 0;
}

export function evidenceItemOk(item: Record<string, unknown>): boolean {
  const title = String(item.title || "").trim();
  const type = String(item.type || item.evidenceType || "").trim();
  const content = String(item.content || item.body || item.text || "").trim();
  return Boolean(title || type || content);
}

export async function waitDiscoveryCompleted(request: APIRequestContext, timeoutMs?: number) {
  return waitJobOk(
    async () => {
      const ws = await request.get(`${NODE_BASE}/api/radar/workspace`);
      if (!ws.ok()) return { status: "pending" };
      const body = await ws.json();
      const runs = (body?.recentDiscoveryRuns || []) as Array<{
        status?: string;
        error?: string;
        stats?: Record<string, unknown>;
      }>;
      const latest = runs[0] || body?.discovery?.latestRun;
      return {
        status: String(latest?.status || body?.discovery?.status || "pending"),
        error: latest?.error || null,
        stats: latest?.stats || {},
      };
    },
    {
      label: "discovery completed",
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      assertOk: (r) => {
        const stats = (r.stats || {}) as Record<string, unknown>;
        return (
          typeof stats.inserted === "number" ||
          typeof stats.extractedCandidates === "number" ||
          typeof stats.duplicates === "number" ||
          String(r.status) === "completed"
        );
      },
    },
  );
}

export async function waitCandidateEnrich(
  request: APIRequestContext,
  candidateId: string,
  timeoutMs?: number,
) {
  return waitJobOk(
    async () => {
      const st = await request.get(`${NODE_BASE}/api/radar/candidates/${candidateId}/enrich-status`);
      const detail = await request.get(`${NODE_BASE}/api/radar/candidates/${candidateId}`);
      if (!st.ok() || !detail.ok()) return { status: "pending", isRunning: true };
      const stBody = await st.json();
      const dBody = await detail.json();
      const enrichmentStatus = String(dBody.enrichmentStatus || dBody.enrichment_status || "");
      return {
        status: enrichmentStatus || (stBody.isRunning ? "running" : "pending"),
        error: stBody.error || dBody.enrichmentError || null,
        isRunning: Boolean(stBody.isRunning),
      };
    },
    {
      label: `candidate enrich ${candidateId}`,
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      isDone: (r) => !r.isRunning && ["completed", "failed"].includes(String(r.status)),
    },
  );
}

export async function waitOutreachContactSearch(
  request: APIRequestContext,
  companyId: string,
  timeoutMs?: number,
) {
  return waitJobOk(
    async () => {
      const st = await request.get(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/enrich-status`);
      if (!st.ok()) return { status: "pending", isRunning: true };
      const body = await st.json();
      const running = Boolean(body.isRunning || body.isQueued);
      const err = body.error || null;
      return {
        status: err ? "failed" : running ? "running" : "completed",
        error: err,
        isRunning: running,
      };
    },
    {
      label: `outreach contacts ${companyId}`,
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      isDone: (r) => !r.isRunning && ["completed", "failed"].includes(String(r.status)),
    },
  );
}

export async function waitDossierReady(
  request: APIRequestContext,
  companyId: string,
  timeoutMs?: number,
) {
  await waitJobOk(
    async () => {
      const st = await request.get(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/dossier/status`);
      if (!st.ok()) return { status: "pending", isRunning: true };
      const body = await st.json();
      const running = Boolean(body.isRunning || body.isQueued);
      const err = body.error || null;
      return {
        status: err ? "failed" : running ? "running" : body.hasDossier ? "completed" : "pending",
        error: err,
        isRunning: running,
        hasDossier: Boolean(body.hasDossier),
      };
    },
    {
      label: `dossier ${companyId}`,
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      isDone: (r) => !r.isRunning && (Boolean(r.hasDossier) || String(r.status) === "failed"),
    },
  );
  const latest = await request.get(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/dossier/latest`);
  if (!latest.ok()) throw new Error(`dossier latest HTTP ${latest.status()}`);
  const body = await latest.json();
  if (!dossierHasContent(body?.content || body)) {
    throw new Error("dossier completed but content empty");
  }
  return body;
}

export async function waitOutreachPackReady(
  request: APIRequestContext,
  companyId: string,
  timeoutMs?: number,
) {
  await waitJobOk(
    async () => {
      const st = await request.get(
        `${NODE_BASE}/api/outreach/prospect-companies/${companyId}/outreach-pack/status`,
      );
      if (!st.ok()) return { status: "pending", isRunning: true };
      const body = await st.json();
      const running = Boolean(body.isRunning || body.isQueued);
      const err = body.error || null;
      return {
        status: err ? "failed" : running ? "running" : "completed",
        error: err,
        isRunning: running,
      };
    },
    {
      label: `outreach pack ${companyId}`,
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      isDone: (r) => !r.isRunning && ["completed", "failed"].includes(String(r.status)),
    },
  );
  const pack = await request.get(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/outreach-pack`);
  if (!pack.ok()) throw new Error(`outreach pack HTTP ${pack.status()}`);
  const body = await pack.json();
  if (!packHasContent(body?.content || body)) {
    throw new Error("outreach pack completed but content empty");
  }
  return body;
}

export async function waitKbDocReady(
  request: APIRequestContext,
  documentId: string,
  timeoutMs?: number,
) {
  return waitJobOk(
    async () => {
      const d = await request.get(`${NODE_BASE}/api/kb/documents/detail?id=${encodeURIComponent(documentId)}`);
      if (!d.ok()) return { status: "pending" };
      const body = await d.json();
      return {
        status: String(body.status || body.parseStatus || "pending"),
        error: body.error || body.parse_error || null,
        body,
      };
    },
    { label: `kb parse ${documentId}`, timeoutMs, ok: ["ready"], bad: ["failed"] },
  );
}

export async function waitEvidenceReady(
  request: APIRequestContext,
  opts?: { documentId?: string; timeoutMs?: number },
) {
  return waitJobOk(
    async () => {
      const q = opts?.documentId
        ? `?document_id=${encodeURIComponent(opts.documentId)}&page_size=20`
        : "?page_size=20";
      const list = await request.get(`${NODE_BASE}/api/kb/evidence/list${q}`);
      if (!list.ok()) return { status: "pending", items: [] };
      const body = await list.json();
      const items = (body.items || body || []) as Record<string, unknown>[];
      return {
        status: items.length > 0 && items.some(evidenceItemOk) ? "completed" : "pending",
        items,
      };
    },
    {
      label: "evidence list non-empty",
      timeoutMs: opts?.timeoutMs,
      ok: ["completed"],
      assertOk: (r) => {
        const items = (r.items as Record<string, unknown>[]) || [];
        return items.length > 0 && items.some(evidenceItemOk);
      },
    },
  );
}

export async function waitCompanyProfileIdle(request: APIRequestContext, timeoutMs?: number) {
  return waitJobOk(
    async () => {
      const cur = await request.get(`${NODE_BASE}/api/company-profile/current`);
      const boot = await request.get(`${NODE_BASE}/api/company-profile/bootstrap`);
      if (!cur.ok()) return { status: "pending" };
      const current = await cur.json();
      const bootstrap = boot.ok() ? await boot.json() : {};
      const analyzing = Boolean(current.isAnalyzing);
      const content = bootstrap?.latestVersion?.content || current;
      const hasBody =
        Boolean(content?.companyName || current.companyName) ||
        Boolean(content?.companyIntro || current.companyIntro) ||
        (Array.isArray(content?.coreProducts) && content.coreProducts.length > 0);
      return {
        status: analyzing ? "running" : hasBody ? "completed" : "pending",
        error: current.error || null,
        content,
        current,
      };
    },
    {
      label: "company profile idle with content",
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
    },
  );
}

export async function waitGrowthTopicsSynced(
  request: APIRequestContext,
  beforeSync: string | null | undefined,
  timeoutMs?: number,
) {
  // isSyncing 仅在 API 内存；worker 完成后不会清 API 侧 flag，故只看 lastSyncedAt
  return waitJobOk(
    async () => {
      const t = await request.get(`${NODE_BASE}/api/growth/topics`);
      if (!t.ok()) return { status: "pending" };
      const body = await t.json();
      const last = body.content?.lastSyncedAt;
      const err = body.syncStatus?.error || null;
      const synced = Boolean(last) && last !== beforeSync;
      return {
        status: err ? "failed" : synced ? "completed" : "pending",
        error: err,
        content: body.content,
      };
    },
    {
      label: "growth topics synced",
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      assertOk: (r) => topicClusterHasContent(r.content),
    },
  );
}

export async function waitSocialPromptCompleted(
  request: APIRequestContext,
  campaignId: string,
  promptId: string,
  timeoutMs?: number,
) {
  return waitJobOk(
    async () => {
      const p = await request.get(`${NODE_BASE}/api/social/campaigns/${campaignId}/content-prompts`);
      if (!p.ok()) return { status: "pending" };
      const rows = (await p.json()) as Array<Record<string, unknown>>;
      const row = rows.find((x) => x.id === promptId);
      return {
        status: String(row?.status || "pending"),
        error: (row?.error as string) || null,
        textPrompt: row?.textPrompt || null,
      };
    },
    {
      label: `social prompt ${promptId}`,
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      assertOk: (r) => Boolean(String(r.textPrompt || "").trim()),
    },
  );
}

export async function waitSocialGeneratedCompleted(
  request: APIRequestContext,
  campaignId: string,
  generatedId: string,
  timeoutMs?: number,
) {
  return waitJobOk(
    async () => {
      const g = await request.get(`${NODE_BASE}/api/social/campaigns/${campaignId}/generated-contents`);
      if (!g.ok()) return { status: "pending" };
      const rows = (await g.json()) as Array<Record<string, unknown>>;
      const row = rows.find((x) => x.id === generatedId);
      return {
        status: String(row?.status || "pending"),
        error: (row?.error as string) || null,
        title: row?.title || null,
        textContent: row?.textContent || null,
      };
    },
    {
      label: `social generated ${generatedId}`,
      timeoutMs,
      ok: ["completed"],
      bad: ["failed"],
      assertOk: (r) =>
        Boolean(String(r.title || "").trim() && String(r.title) !== "生成中…") ||
        Boolean(String(r.textContent || "").trim()),
    },
  );
}
