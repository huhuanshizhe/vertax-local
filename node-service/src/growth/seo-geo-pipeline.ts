/**
 * SEO/GEO 四步同步流水线（对齐 Python growth/seo_geo_pipeline.py）。
 */
import { chatJsonSchema, chatText, readLlmEnv, type JsonSchemaSpec } from '../agent/llm.js';

export type ContentFramework = 'A' | 'B' | 'C' | 'D';

export type PipelineContext = {
  keyword: string;
  company_context?: Record<string, unknown> | null;
  buyer_context?: Record<string, unknown> | null;
  evidence?: Array<{ id?: string; title?: string; content?: string }>;
  force_framework?: ContentFramework | null;
};

export type PipelinePackage = {
  meta_title: string;
  meta_description: string;
  slug: string;
  primary_keyword: string;
  supporting_keywords: string[];
  article: string;
  faq_markdown: string;
  schema_json: Record<string, unknown>;
  geo_version: string;
  framework: string;
  keyword_matrix: Record<string, unknown>;
  serp_analysis: Record<string, unknown>;
  word_count: number;
};

const BANNED_WORDS = [
  'unlock',
  'unleash',
  'leverage',
  'dive into',
  'game-changer',
  'revolutionize',
  'navigate',
  'empower',
  'robust',
  'seamlessly',
  'cutting-edge',
];

const STEP1_SCHEMA: JsonSchemaSpec = {
  name: 'keyword_matrix',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'primaryKeyword',
      'intent',
      'difficulty',
      'geoPotential',
      'coreVariants',
      'questionBased',
      'commercialInvestigation',
      'longTail',
      'geoPriority',
      'supporting',
      'placementPlan',
    ],
    properties: {
      primaryKeyword: { type: 'string' },
      intent: {
        type: 'string',
        enum: ['informational', 'commercial', 'transactional', 'navigational'],
      },
      difficulty: { type: 'string', enum: ['Low', 'Medium', 'High'] },
      geoPotential: { type: 'string', enum: ['High', 'Medium', 'Low'] },
      coreVariants: { type: 'array', items: { type: 'string' } },
      questionBased: { type: 'array', items: { type: 'string' } },
      commercialInvestigation: { type: 'array', items: { type: 'string' } },
      longTail: { type: 'array', items: { type: 'string' } },
      geoPriority: { type: 'array', items: { type: 'string' } },
      supporting: { type: 'array', items: { type: 'string' } },
      placementPlan: { type: 'string' },
    },
  },
};

const STEP2_SCHEMA: JsonSchemaSpec = {
  name: 'serp_analysis',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'topResults',
      'paaQuestions',
      'hasFeaturedSnippet',
      'hasAIOverview',
      'selectedFramework',
      'mustCover',
      'shouldCover',
      'differentiationGaps',
    ],
    properties: {
      topResults: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['rank', 'type', 'h2Structure', 'contentAngles'],
          properties: {
            rank: { type: 'number' },
            type: { type: 'string' },
            h2Structure: { type: 'array', items: { type: 'string' } },
            contentAngles: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      paaQuestions: { type: 'array', items: { type: 'string' } },
      hasFeaturedSnippet: { type: 'boolean' },
      hasAIOverview: { type: 'boolean' },
      selectedFramework: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
      mustCover: { type: 'array', items: { type: 'string' } },
      shouldCover: { type: 'array', items: { type: 'string' } },
      differentiationGaps: { type: 'array', items: { type: 'string' } },
    },
  },
};

const STEP4_SCHEMA: JsonSchemaSpec = {
  name: 'publication_blocks',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'metaTitle',
      'metaDescription',
      'slug',
      'supportingKeywords',
      'faqMarkdown',
      'schemaJsonLd',
    ],
    properties: {
      metaTitle: { type: 'string' },
      metaDescription: { type: 'string' },
      slug: { type: 'string' },
      supportingKeywords: { type: 'array', items: { type: 'string' } },
      faqMarkdown: { type: 'string' },
      /** FAQPage JSON-LD as a JSON string (strict schema cannot model free-form objects). */
      schemaJsonLd: { type: 'string' },
    },
  },
};

const GEO_SUMMARY_PROMPT = `Rewrite a 300-500 word GEO-optimized summary from the article below.
GEO = Generative Engine Optimization: factual, definition-first, citation-ready prose for AI answer engines (ChatGPT / Perplexity / AI Overviews).
Requirements: definition-focused opening, neutral tone, specific data points, no marketing hype, complete sentences, English only.

Article:
---
{article}
---

Output ONLY the GEO summary text (300-500 words), no JSON, no title line.`;

const STEP3_SYSTEM = `You are a senior B2B content writer for Chinese exporters targeting global buyers.

Writing standards: professional English, factual, 1500-2000 words, 3-5 sentences per paragraph.
BANNED WORDS: ${BANNED_WORDS.join(', ')}`;

type ExaHit = { title: string; url: string; snippet: string };

async function searchExaHits(query: string, numResults = 8): Promise<ExaHit[]> {
  const apiKey = (process.env.EXA_API_KEY || '').trim();
  if (!apiKey) return [];
  try {
    const res = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({
        query,
        numResults,
        type: 'auto',
        contents: { text: { maxCharacters: 1200 } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: unknown[] };
    if (!Array.isArray(data.results)) return [];
    return data.results
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .filter((item) => item.url)
      .map((item) => ({
        title: String(item.title || ''),
        url: String(item.url || ''),
        snippet: String(item.text || ''),
      }));
  } catch {
    return [];
  }
}

async function mergeSerpResults(primaryKeyword: string, questionBased: string[]): Promise<ExaHit[]> {
  const queries = [primaryKeyword.trim()];
  for (const question of questionBased.slice(0, 2)) {
    const cleaned = String(question).trim();
    if (cleaned && !queries.includes(cleaned)) queries.push(cleaned);
  }

  const merged: ExaHit[] = [];
  const seen = new Set<string>();
  for (const query of queries) {
    for (const item of await searchExaHits(query)) {
      if (!item.url || seen.has(item.url)) continue;
      seen.add(item.url);
      merged.push(item);
      if (merged.length >= 12) return merged;
    }
  }
  return merged;
}

function formatExaForLlm(results: ExaHit[]): string {
  if (!results.length) {
    return '(Exa unavailable or empty; infer SERP patterns from keyword knowledge)';
  }
  return results
    .slice(0, 12)
    .map(
      (item, index) =>
        `#${index + 1}: ${item.title || 'Unknown'}\n   URL: ${item.url}\n   Snippet: ${item.snippet}`,
    )
    .join('\n\n');
}

function frameworkInstructions(framework: string, keyword: string): string {
  const templates: Record<string, string> = {
    A: `FRAMEWORK A (Top/Best List) for ${keyword}`,
    B: `FRAMEWORK B (How-to Tutorial) for ${keyword}`,
    C: `FRAMEWORK C (Product Review) for ${keyword}`,
    D: `FRAMEWORK D (Alternatives) for ${keyword}`,
  };
  return templates[framework] || templates.B!;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((x) => String(x).trim()).filter(Boolean);
}

async function step1KeywordResearch(ctx: PipelineContext): Promise<Record<string, unknown>> {
  readLlmEnv();
  const company = ctx.company_context || {};
  const products = asStringList(company.products).slice(0, 5);
  const contextParts = [
    `${String(company.name || 'B2B manufacturer')} sells ${products.join(', ') || 'products'} to ${String(company.target_market || 'global buyers')}`,
  ];
  const buyer = ctx.buyer_context || {};
  if (Object.keys(buyer).length) {
    contextParts.push(
      `Buyer: ${String(buyer.persona_name || 'target buyer')} concerns ${asStringList(buyer.concerns).slice(0, 4).join(', ')}`,
    );
  }

  return chatJsonSchema<Record<string, unknown>>({
    system: 'You are a senior SEO strategist for B2B manufacturing. Output schema fields only.',
    user: `Seed keyword: "${ctx.keyword}"\nIndustry context: ${contextParts.join(' ')}\n\nAll keywords in English; B2B manufacturing context.`,
    schema: STEP1_SCHEMA,
    temperature: 0.3,
    timeout: 240_000,
    maxTokens: 1500,
  });
}

async function step2SerpAnalysis(
  keyword: string,
  matrix: Record<string, unknown>,
  forceFramework?: ContentFramework | null,
): Promise<Record<string, unknown>> {
  readLlmEnv();
  const questions = asStringList(matrix.questionBased);
  const exaResults = await mergeSerpResults(keyword, questions);
  const serpText = formatExaForLlm(exaResults);
  const paaText = questions
    .slice(0, 6)
    .map((q) => `- ${q}`)
    .join('\n') || '(from keyword matrix)';

  const parsed = await chatJsonSchema<Record<string, unknown>>({
    system: 'You are a senior SEO strategist. Analyze SERP data and pick a content framework.',
    user: `Primary keyword: "${keyword}"
Search intent: ${String(matrix.intent || 'informational')}

SERP data (from Exa search):
${serpText}

PAA / question-based keywords:
${paaText}

Framework rules: A=best/top N; B=how-to/guide; C=review; D=alternatives/vs.`,
    schema: STEP2_SCHEMA,
    temperature: 0.2,
    timeout: 240_000,
    maxTokens: 2000,
  });

  if (forceFramework) parsed.selectedFramework = forceFramework;
  if (!asStringList(parsed.paaQuestions).length) {
    parsed.paaQuestions = questions.slice(0, 4);
  }
  return parsed;
}

async function step3ArticleWriting(
  ctx: PipelineContext,
  matrix: Record<string, unknown>,
  serp: Record<string, unknown>,
): Promise<string> {
  readLlmEnv();
  const framework = String(serp.selectedFramework || 'B');
  const primary = String(matrix.primaryKeyword || ctx.keyword);
  const evidence = ctx.evidence || [];
  const evidenceBlock = evidence.length
    ? `\n\nEvidence to cite:\n${evidence
        .slice(0, 8)
        .map((e, i) => `[E${i + 1}] ${e.title || ''}: ${String(e.content || '').slice(0, 300)}`)
        .join('\n\n')}`
    : '';

  const company = ctx.company_context || {};
  const companyBlock = Object.keys(company).length
    ? `\nCompany: ${String(company.name || '')}\nProducts: ${asStringList(company.products).join(', ')}\nAdvantages: ${asStringList(company.advantages).join(', ')}`
    : '';
  const buyer = ctx.buyer_context || {};
  const buyerBlock = Object.keys(buyer).length
    ? `\nBuyer persona: ${String(buyer.persona_name || '')} / ${String(buyer.title || '')}\nNotes: ${String(buyer.notes || '')}`
    : '';

  const bullet = (items: string[]) => items.map((a) => `- ${a}`).join('\n');

  const userPrompt = `Write a complete SEO article.

Primary keyword: "${primary}"
Supporting keywords: ${asStringList(matrix.coreVariants).slice(0, 6).join(', ')}
Intent: ${String(matrix.intent || '')}

${frameworkInstructions(framework, primary)}

MUST COVER:
${bullet(asStringList(serp.mustCover))}

SHOULD COVER:
${bullet(asStringList(serp.shouldCover))}

GAPS:
${bullet(asStringList(serp.differentiationGaps))}

FAQ headings from:
${bullet(asStringList(serp.paaQuestions).slice(0, 5))}
${companyBlock}${buyerBlock}${evidenceBlock}

Requirements for the H1:
- Start the Markdown with a single H1 (# ...)
- Vary the angle (guide / checklist / cost breakdown / comparison / playbook) even if the keyword is the same

Output complete Markdown starting with H1.`;

  const article = await chatText({
    system: STEP3_SYSTEM,
    user: userPrompt,
    temperature: 0.65,
    timeout: 300_000,
    maxTokens: 5000,
  });
  if (!article) throw new Error('LLM returned empty article');
  return article;
}

async function step4FinalOutput(keyword: string, article: string): Promise<Record<string, unknown>> {
  readLlmEnv();
  const parsed = await chatJsonSchema<Record<string, unknown>>({
    system:
      'Extract publication blocks from the article. metaTitle MUST be <=100 characters; metaDescription MUST be <=200 characters (aim 150-200). schemaJsonLd must be a JSON string of FAQPage JSON-LD.',
    user: `Primary keyword: "${keyword}"
Article:
---
${article.slice(0, 8000)}
---`,
    schema: STEP4_SCHEMA,
    temperature: 0.2,
    timeout: 240_000,
    maxTokens: 3000,
  });
  for (const key of ['metaTitle', 'metaDescription', 'slug'] as const) {
    if (!parsed[key]) throw new Error(`LLM step4 missing required field: ${key}`);
  }
  const rawSchema = parsed.schemaJsonLd;
  if (typeof rawSchema === 'string' && rawSchema.trim()) {
    try {
      parsed.schemaJsonLd = JSON.parse(rawSchema) as Record<string, unknown>;
    } catch {
      parsed.schemaJsonLd = {};
    }
  } else if (!rawSchema || typeof rawSchema !== 'object') {
    parsed.schemaJsonLd = {};
  }
  return parsed;
}

/** GEO摘要单独生成，避免与 Meta/JSON-LD 挤在同一 JSON 里被截断成单词。 */
async function step5GeoSummary(article: string): Promise<string> {
  readLlmEnv();
  const geo = await chatText({
    user: GEO_SUMMARY_PROMPT.replace('{article}', article.slice(0, 12000)),
    temperature: 0.3,
    timeout: 180_000,
    maxTokens: 1600,
  });
  const text = geo.trim();
  const words = text.match(/\b\w+\b/g)?.length ?? 0;
  if (words < 80) {
    throw new Error(`GEO摘要过短（${words} words），请重试重新生成`);
  }
  return text;
}

export async function runSeoGeoPipeline(ctx: PipelineContext): Promise<PipelinePackage> {
  const matrix = await step1KeywordResearch(ctx);
  const primary = String(matrix.primaryKeyword || ctx.keyword);
  const serp = await step2SerpAnalysis(primary, matrix, ctx.force_framework);
  const article = await step3ArticleWriting(ctx, matrix, serp);
  const blocks = await step4FinalOutput(primary, article);
  const geo_version = await step5GeoSummary(article);
  const word_count = article.match(/\b\w+\b/g)?.length ?? 0;

  return {
    meta_title: String(blocks.metaTitle).slice(0, 100),
    meta_description: String(blocks.metaDescription).slice(0, 200),
    slug: String(blocks.slug),
    primary_keyword: primary,
    supporting_keywords: asStringList(blocks.supportingKeywords).length
      ? asStringList(blocks.supportingKeywords)
      : asStringList(matrix.supporting),
    article,
    faq_markdown: String(blocks.faqMarkdown || ''),
    schema_json:
      blocks.schemaJsonLd && typeof blocks.schemaJsonLd === 'object'
        ? (blocks.schemaJsonLd as Record<string, unknown>)
        : {},
    geo_version,
    framework: String(serp.selectedFramework || 'B'),
    keyword_matrix: matrix,
    serp_analysis: serp,
    word_count,
  };
}
