/**
 * 从内容规划同步生成正文（对齐 Python generate_content_from_plan / optimize_*）。
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { chatJsonSchema, chatText, readLlmEnv, type JsonSchemaSpec } from '../agent/llm.js';
import { nowIso, parseJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import { runSeoGeoPipeline, type PipelinePackage } from './seo-geo-pipeline.js';

const OPTIMIZE_GEO_PROMPT = `Rewrite a 300-500 word GEO-optimized summary from the article below.
Requirements: definition-focused opening, factual neutral tone, specific data points, no marketing hype, citation-ready for AI engines.

Article:
---
{article}
---

Output ONLY the GEO text, no JSON.`;

const META_SCHEMA: JsonSchemaSpec = {
  name: 'seo_meta',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['metaTitle', 'metaDescription', 'keywords'],
    properties: {
      metaTitle: { type: 'string' },
      metaDescription: { type: 'string' },
      keywords: { type: 'array', items: { type: 'string' } },
    },
  },
};

function loadCompanyContext(): Record<string, unknown> | null {
  const profile = getDb()
    .select()
    .from(schema.companyProfile)
    .where(eq(schema.companyProfile.profileKey, 'default'))
    .get();
  if (!profile) return null;
  const products = parseJson<unknown[]>(profile.coreProducts, [])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => String(item.name || '').trim())
    .filter(Boolean);
  const advantages = parseJson<unknown[]>(profile.techAdvantages, [])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => String(item.title || '').trim())
    .filter(Boolean);
  const regions = parseJson<unknown[]>(profile.targetRegions, []).map((r) => String(r));
  return {
    name: profile.companyName || 'Company',
    products,
    advantages,
    target_market: regions.slice(0, 5).join(', ') || 'global B2B buyers',
  };
}

function loadEvidencesByIds(evidenceIds: string[]): Array<{ id: string; title: string; content: string }> {
  if (!evidenceIds.length) return [];
  const rows = getDb()
    .select({
      id: schema.evidence.id,
      title: schema.evidence.title,
      content: schema.evidence.content,
    })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.status, 'active'), inArray(schema.evidence.id, evidenceIds.slice(0, 8))))
    .all();
  return rows.map((row) => ({
    id: row.id,
    title: row.title || '',
    content: row.content || '',
  }));
}

export type ContentFromPlanResult = {
  title: string;
  slug: string | null;
  excerpt: string | null;
  content: string;
  meta_title: string | null;
  meta_description: string | null;
  keywords: string[];
  outline: { sections: unknown[] };
  schema_json: Record<string, unknown> | null;
  geo_version: string | null;
  ai_metadata: Record<string, unknown>;
  evidence_refs: string[];
  plan_id: string;
  status: string;
  generated_by: string;
};

export async function generateContentFieldsFromPlan(planId: string): Promise<ContentFromPlanResult> {
  const plan = getDb()
    .select()
    .from(schema.contentPlans)
    .where(and(eq(schema.contentPlans.id, planId), isNull(schema.contentPlans.deletedAt)))
    .get();
  if (!plan) throw new Error('plan not found');
  if (plan.status !== 'ready') throw new Error('plan must be in ready status before generation');

  readLlmEnv();

  const keywords = parseJson<string[]>(plan.targetKeywords, [])
    .map((k) => String(k || '').trim())
    .filter(Boolean);
  const evidenceIds = parseJson<string[]>(plan.evidenceIds, []);
  const primaryKeyword = (
    (keywords.length ? keywords[Math.floor(Math.random() * keywords.length)] : '') ||
    plan.title ||
    ''
  ).trim();
  if (!primaryKeyword) throw new Error('plan has no keyword or title');

  const pkg: PipelinePackage = await runSeoGeoPipeline({
    keyword: primaryKeyword,
    company_context: loadCompanyContext(),
    buyer_context:
      plan.targetPersonaRef || plan.notes
        ? {
            persona_name: plan.targetPersonaRef,
            title: plan.targetPersonaRef,
            concerns: [],
            notes: plan.notes,
          }
        : null,
    evidence: loadEvidencesByIds(evidenceIds),
  });

  const supporting = Array.isArray(pkg.supporting_keywords)
    ? pkg.supporting_keywords.map((k) => String(k)).filter(Boolean).slice(0, 5)
    : [];

  const h1Match = pkg.article.match(/^#\s+(.+)$/m);
  const articleTitle = h1Match?.[1]?.trim() || '';
  const title = articleTitle || pkg.meta_title || plan.title;

  return {
    title,
    slug: pkg.slug || null,
    excerpt: pkg.meta_description ? pkg.meta_description.slice(0, 280) : null,
    content: pkg.article,
    meta_title: pkg.meta_title || null,
    meta_description: pkg.meta_description || null,
    keywords: [pkg.primary_keyword, ...supporting].filter(Boolean),
    outline: { sections: [] },
    schema_json: pkg.schema_json && Object.keys(pkg.schema_json).length ? pkg.schema_json : null,
    geo_version: pkg.geo_version || null,
    ai_metadata: {
      framework: pkg.framework,
      primaryKeyword: pkg.primary_keyword,
      wordCount: pkg.word_count,
      generatedAt: nowIso(),
    },
    evidence_refs: evidenceIds,
    plan_id: planId,
    status: 'draft',
    generated_by: 'ai',
  };
}

export async function optimizeGeoText(article: string): Promise<string> {
  readLlmEnv();
  const geoText = await chatText({
    user: OPTIMIZE_GEO_PROMPT.replace('{article}', article.slice(0, 12000)),
    temperature: 0.3,
    timeout: 180_000,
    maxTokens: 1600,
  });
  const text = geoText.trim();
  const words = text.match(/\b\w+\b/g)?.length ?? 0;
  if (words < 80) {
    throw new Error(`GEO摘要过短（${words} words），请重试重新生成`);
  }
  return text;
}

export async function optimizeSeoMetaFields(input: {
  keyword: string;
  meta_title: string;
  meta_description: string;
  article_excerpt: string;
  fallback_keywords: string[];
}): Promise<{ meta_title: string; meta_description: string; keywords: string[] }> {
  readLlmEnv();
  const parsed = await chatJsonSchema<Record<string, unknown>>({
    system:
      'Optimize SEO metadata. metaTitle MUST be <=100 characters; metaDescription MUST be <=200 characters (aim 150-200). Never exceed these hard limits.',
    user: `Primary keyword: ${input.keyword}
Current title: ${input.meta_title}
Current description: ${input.meta_description}

Article excerpt:
${input.article_excerpt}`,
    schema: META_SCHEMA,
    temperature: 0.2,
    timeout: 120_000,
    maxTokens: 800,
  });
  const keywords = Array.isArray(parsed.keywords)
    ? parsed.keywords.map((k) => String(k)).filter(Boolean)
    : input.fallback_keywords;
  return {
    meta_title: String(parsed.metaTitle || input.meta_title).slice(0, 100),
    meta_description: String(parsed.metaDescription || input.meta_description).slice(0, 200),
    keywords,
  };
}
