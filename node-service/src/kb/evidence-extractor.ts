/**
 * KB 证据抽取（对齐 Python kb/evidence_extractor.py）。
 * 5 类型并行 LLM 调用，写入 Evidence 表。
 */
import { asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { chatJsonSchema, type JsonSchemaSpec } from '../agent/llm.js';
import { nowIso, toJson } from '../common/json.js';
import { resolveOwnerUserId } from '../common/owner.js';
import { getDb, schema } from '../db/index.js';

export const EVIDENCE_TYPES = [
  'claim',
  'statistic',
  'testimonial',
  'case_study',
  'certification',
] as const;

export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

const EVIDENCE_PROMPTS: Record<EvidenceType, string> = {
  case_study: `从下面文档内容中提取所有项目案例，输出 JSON 对象 { "items": [...] }：
items 中每个元素：
{
  "title": "项目/案例名称",
  "content": "项目描述（50-150字，含客户、行业、地点、成果、技术等）",
  "tags": ["客户名称", "行业", "地点"]
}
要求：title、content、tags 一律使用简体中文（专有名词可保留原文并附中文说明）。
只输出符合 schema 的 JSON。无案例则返回 { "items": [] }。`,

  statistic: `从下面文档内容中提取所有数据指标，输出 JSON 对象 { "items": [...] }：
items 中每个元素：
{
  "title": "指标名称",
  "content": "数值+单位+上下文+意义（30-80字）",
  "tags": ["指标分类"]
}
要求：title、content、tags 一律使用简体中文（数值与单位可保留国际写法）。
只输出符合 schema 的 JSON。无指标则返回 { "items": [] }。`,

  testimonial: `从下面文档内容中提取所有客户评价/证言，输出 JSON 对象 { "items": [...] }：
items 中每个元素：
{
  "title": "客户名称/来源",
  "content": "证言内容（含评价人职位/角色，30-150字）",
  "tags": ["客户行业"]
}
要求：title、content、tags 一律使用简体中文；原文为外文时请准确翻译为中文后再写入。
只输出符合 schema 的 JSON。无证言则返回 { "items": [] }。`,

  certification: `从下面文档内容中提取所有认证资质信息，输出 JSON 对象 { "items": [...] }：
items 中每个元素：
{
  "title": "认证名称",
  "content": "颁发机构+获得时间+认证范围+有效期（30-120字）",
  "tags": ["认证分类"]
}
要求：title、content、tags 一律使用简体中文（认证缩写如 ISO 可保留，并配中文全称或说明）。
只输出符合 schema 的 JSON。无认证则返回 { "items": [] }。`,

  claim: `从下面文档内容中提取所有能力声明/核心优势/产品主张，输出 JSON 对象 { "items": [...] }：
items 中每个元素：
{
  "title": "能力/优势名称",
  "content": "详细描述及支撑依据（30-150字）",
  "tags": ["分类标签"]
}
要求：title、content、tags 一律使用简体中文；原文为外文时请准确翻译为中文后再写入。
只输出符合 schema 的 JSON。无内容则返回 { "items": [] }。`,
};

const SYSTEM_PROMPT =
  '你是一名专业的营销证据提取助手，擅长从企业资料中识别可引用的事实、数据、案例、证言、资质、能力主张。' +
  '无论原文是何种语言，输出的 title、content、tags 必须使用简体中文；' +
  '专有名词、标准编号、数值单位可保留原文，其余叙述一律中文。' +
  '严格按照 schema 只输出 JSON 对象。';

const EVIDENCE_ITEMS_SCHEMA: JsonSchemaSpec = {
  name: 'evidence_items',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'content', 'tags'],
          properties: {
            title: { type: 'string' },
            content: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
  },
};

const MAX_INPUT_CHARS = 6000;

function newEvidenceId(): string {
  return `c${randomUUID().replace(/-/g, '').slice(0, 24)}`;
}

async function callLlmForType(
  content: string,
  evidenceType: EvidenceType,
): Promise<Array<Record<string, unknown>>> {
  try {
    const parsed = await chatJsonSchema<{ items: Array<Record<string, unknown>> }>({
      system: SYSTEM_PROMPT,
      user: `${EVIDENCE_PROMPTS[evidenceType]}\n\n---\n\n${content}`,
      schema: EVIDENCE_ITEMS_SCHEMA,
      temperature: 0.2,
      timeout: 120_000,
      maxTokens: 2000,
    });
    return (parsed.items || []).filter(
      (item): item is Record<string, unknown> =>
        !!item && typeof item === 'object' && !Array.isArray(item),
    );
  } catch {
    return [];
  }
}

function normalizeTags(tagsIn: unknown): string[] {
  const tags: string[] = [];
  if (Array.isArray(tagsIn)) {
    for (const t of tagsIn) {
      if (typeof t === 'string') {
        const t2 = t.trim();
        if (t2) tags.push(t2.slice(0, 64));
      }
    }
  } else if (typeof tagsIn === 'string') {
    for (const piece of tagsIn.split(',')) {
      const p = piece.trim();
      if (p) tags.push(p.slice(0, 64));
    }
  }
  return tags;
}

export async function extractEvidencesForDocument(documentId: string): Promise<{
  document_id: string;
  inserted: number;
  by_type: Record<string, number>;
  skipped_reason?: string;
}> {
  const db = getDb();
  const document = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, documentId)).get();
  if (!document) {
    return { document_id: documentId, inserted: 0, by_type: {}, skipped_reason: 'document_not_found' };
  }

  const userId = resolveOwnerUserId() || 'system';
  const chunks = db
    .select()
    .from(schema.kbChunks)
    .where(eq(schema.kbChunks.documentId, documentId))
    .orderBy(asc(schema.kbChunks.chunkIndex))
    .all();

  let joinedContent = '';
  let primaryChunk: (typeof chunks)[number] | null = null;
  if (chunks.length) {
    const parts: string[] = [];
    let total = 0;
    for (const c of chunks) {
      if (!c.content) continue;
      parts.push(c.content);
      if (!primaryChunk) primaryChunk = c;
      total += c.content.length;
      if (total >= MAX_INPUT_CHARS) break;
    }
    joinedContent = parts.join('\n\n').slice(0, MAX_INPUT_CHARS);
  } else {
    joinedContent = String(document.contentText || '').slice(0, MAX_INPUT_CHARS);
  }

  if (!joinedContent.trim()) {
    return { document_id: documentId, inserted: 0, by_type: {}, skipped_reason: 'empty_content' };
  }

  const resultsByType = await Promise.all(
    EVIDENCE_TYPES.map(async (evType) => {
      const items = await callLlmForType(joinedContent, evType);
      return [evType, items] as const;
    }),
  );

  const latest = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, documentId)).get();
  if (!latest) {
    return {
      document_id: documentId,
      inserted: 0,
      by_type: Object.fromEntries(resultsByType.map(([t, items]) => [t, items.length])),
      skipped_reason: 'document_deleted_before_insert',
    };
  }

  const extractedAt = nowIso();
  const byTypeCount: Record<string, number> = {};
  let inserted = 0;

  for (const [evType, items] of resultsByType) {
    let cnt = 0;
    for (const item of items) {
      const titleRaw = String(item.title || '').trim();
      const contentRaw = String(item.content || '').trim();
      if (!titleRaw || !contentRaw) continue;
      const title = titleRaw.slice(0, 512);
      const content = contentRaw.slice(0, 4000);
      const tags = normalizeTags(item.tags);

      const sourceLocator: Record<string, unknown> = {
        kbDocumentId: String(document.id),
        kbDocumentTitle: document.title || document.fileName || '',
        sourceType: document.sourceType || 'file',
      };
      if (primaryChunk) {
        sourceLocator.kbChunkId = String(primaryChunk.id);
        if (primaryChunk.pageNumber != null) sourceLocator.page = primaryChunk.pageNumber;
        if (primaryChunk.content) sourceLocator.highlightText = primaryChunk.content.slice(0, 240);
      }
      if (document.sourceUri) sourceLocator.sourceUri = document.sourceUri;

      const metadata = {
        extractedAt,
        evidenceType: evType,
      };

      try {
        db.insert(schema.evidence)
          .values({
            id: newEvidenceId(),
            title,
            content,
            type: evType,
            sourceLocator: toJson(sourceLocator),
            chunkId: null,
            assetId: null,
            tags: toJson(tags),
            status: 'active',
            metadata: toJson(metadata),
            createdById: userId,
            createdAt: extractedAt,
            updatedAt: extractedAt,
          })
          .run();
        inserted += 1;
        cnt += 1;
      } catch {
        /* skip bad row */
      }
    }
    byTypeCount[evType] = cnt;
  }

  return { document_id: documentId, inserted, by_type: byTypeCount };
}
