/** Buyer persona / ICP helpers（对齐 Python growth/buyer_personas.py）。 */

export type BuyerPersona = Record<string, unknown>;

export function listBuyerPersonas(raw: unknown): BuyerPersona[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is BuyerPersona => !!item && typeof item === 'object' && !Array.isArray(item));
}

export function personaCanonicalRole(persona: BuyerPersona): string {
  return String(persona.role || '').trim();
}

export function personaDisplayTitle(persona: BuyerPersona): string {
  return String(persona.title || '').trim();
}

function formatPersonaPromptLine(persona: BuyerPersona): string {
  const role = personaCanonicalRole(persona);
  const title = personaDisplayTitle(persona);
  const concerns = persona.concerns;
  const concernText = Array.isArray(concerns)
    ? concerns.map((c) => String(c).trim()).filter(Boolean).join('、')
    : '';
  const parts = [role];
  if (title) parts.push(`职务：${title}`);
  if (concernText) parts.push(`关注：${concernText}`);
  return parts.join(' · ');
}

export function formatBuyerPersonasForPrompt(personas: BuyerPersona[]): string {
  const roles = personas.map(personaCanonicalRole).filter(Boolean);
  if (!roles.length) return '';
  const lines = [
    '=== 目标客户画像（ICP）===',
    'contentMap[].targetRole 与 questionMap[].role 必须从下列 role 原文中选取，不得自造其他职位名：',
  ];
  personas.forEach((persona, index) => {
    const role = personaCanonicalRole(persona);
    if (!role) return;
    lines.push(`- role="${role}" | ${formatPersonaPromptLine(persona)} | index=${index}`);
  });
  return `${lines.join('\n')}\n\n`;
}

function normalizeMatchText(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

const ROLE_KEYWORD_HINTS: Record<string, string[]> = {
  procurement: ['采购'],
  purchasing: ['采购'],
  buyer: ['采购'],
  supply: ['供应链', '采购'],
  manager: ['经理', '管理', '负责人'],
  director: ['总监', '院长', '负责人'],
  owner: ['所有者', '管理'],
  clinical: ['临床'],
  surgeon: ['外科', '兽医', '临床'],
  veterinary: ['兽医', '临床'],
  doctor: ['兽医', '临床'],
  operations: ['运营', '管理'],
  decision: ['决策', '临床'],
};

function personaMatchScore(candidate: string, persona: BuyerPersona): number {
  const haystack = `${personaCanonicalRole(persona)} ${personaDisplayTitle(persona)}`;
  const haystackNorm = normalizeMatchText(haystack);
  const candidateNorm = normalizeMatchText(candidate);
  if (!candidateNorm || !haystackNorm) return 0;
  if (candidateNorm === haystackNorm) return 100;
  let score = 0;
  if (candidateNorm.includes(haystackNorm) || haystackNorm.includes(candidateNorm)) score += 8;
  for (const token of candidate.match(/[a-zA-Z]+/g) || []) {
    for (const hint of ROLE_KEYWORD_HINTS[token.toLowerCase()] || []) {
      if (haystackNorm.includes(normalizeMatchText(hint))) score += 3;
    }
  }
  return score;
}

/** 按 role / title / name / index 精确匹配 ICP（对齐 Python find_persona_by_ref）。 */
export function findPersonaByRef(personas: BuyerPersona[], personaRef: string): BuyerPersona {
  const ref = String(personaRef || '').trim();
  if (!ref) throw new Error('buyer persona ref is required');
  for (let index = 0; index < personas.length; index++) {
    const persona = personas[index]!;
    const role = personaCanonicalRole(persona);
    const title = personaDisplayTitle(persona);
    const name = String(persona.name || '').trim();
    if (ref === String(index) || ref === role || ref === title || ref === name) return persona;
  }
  throw new Error('buyer persona not found in company profile');
}

export function resolvePersonaRole(raw: string | null | undefined, personas: BuyerPersona[]): string | null {
  if (!personas.length) return raw ? String(raw).trim() : null;
  const candidate = String(raw || '').trim();
  if (!candidate) return personaCanonicalRole(personas[0]!) || null;

  const normalizedCandidate = normalizeMatchText(candidate);
  for (let i = 0; i < personas.length; i++) {
    const persona = personas[i]!;
    const role = personaCanonicalRole(persona);
    const title = personaDisplayTitle(persona);
    if (candidate === role || candidate === String(i)) return role || null;
    if (role && normalizeMatchText(role) === normalizedCandidate) return role;
    if (title && normalizeMatchText(title) === normalizedCandidate) return role;
  }

  for (const persona of personas) {
    const role = personaCanonicalRole(persona);
    const title = personaDisplayTitle(persona);
    if (role && (role.includes(candidate) || candidate.includes(role))) return role;
    if (title && (title.includes(candidate) || candidate.includes(title))) return role;
  }

  const scored = personas
    .map((persona) => ({
      score: personaMatchScore(candidate, persona),
      role: personaCanonicalRole(persona),
    }))
    .filter((x) => x.role && x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length) return scored[0]!.role;
  return personaCanonicalRole(personas[0]!) || null;
}

export function bindTopicClusterBuyerRoles(
  content: Record<string, unknown>,
  personas: BuyerPersona[],
): Record<string, unknown> {
  if (!personas.length) return content;
  const topicCluster = content.topicCluster;
  if (!topicCluster || typeof topicCluster !== 'object' || Array.isArray(topicCluster)) return content;
  const tc = topicCluster as Record<string, unknown>;
  const defaultRole = personaCanonicalRole(personas[0]!);

  for (const cluster of Array.isArray(tc.clusters) ? tc.clusters : []) {
    if (!cluster || typeof cluster !== 'object' || Array.isArray(cluster)) continue;
    const c = cluster as Record<string, unknown>;

    const clusterRoles: string[] = [];
    for (const rawRole of Array.isArray(c.targetRoles) ? c.targetRoles : []) {
      const resolved = resolvePersonaRole(String(rawRole), personas);
      if (resolved) clusterRoles.push(resolved);
    }
    if (clusterRoles.length) {
      c.targetRoles = [...new Set(clusterRoles)];
    } else if (defaultRole) {
      c.targetRoles = [defaultRole];
    }

    const questionMap = c.questionMap;
    if (Array.isArray(questionMap)) {
      for (const item of questionMap) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const q = item as Record<string, unknown>;
        const resolved = resolvePersonaRole(String(q.role || q.persona || ''), personas);
        if (resolved) {
          q.role = resolved;
          q.persona = resolved;
        }
      }
    }

    const contentMap = c.contentMap;
    if (Array.isArray(contentMap)) {
      for (const item of contentMap) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const it = item as Record<string, unknown>;
        let resolved = resolvePersonaRole(String(it.targetRole || ''), personas);
        if (!resolved) {
          const clusterRole = Array.isArray(c.targetRoles) ? c.targetRoles[0] : null;
          resolved = resolvePersonaRole(String(clusterRole || ''), personas);
        }
        if (!resolved && Array.isArray(questionMap) && questionMap[0] && typeof questionMap[0] === 'object') {
          const first = questionMap[0] as Record<string, unknown>;
          resolved = resolvePersonaRole(String(first.role || ''), personas);
        }
        if (!resolved) resolved = defaultRole;
        if (resolved) {
          it.targetRole = resolved;
          for (const persona of personas) {
            if (personaCanonicalRole(persona) === resolved) {
              const title = personaDisplayTitle(persona);
              if (title) it.targetPersonaTitle = title;
              break;
            }
          }
        }
      }
    }
  }

  const questionDirections = tc.questionDirections;
  if (Array.isArray(questionDirections)) {
    for (const item of questionDirections) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const q = item as Record<string, unknown>;
      const resolved = resolvePersonaRole(String(q.role || q.persona || ''), personas);
      if (resolved) {
        q.role = resolved;
        q.persona = resolved;
      }
    }
  }

  return content;
}

const FUNNEL_SPECS: Array<[string, string, string]> = [
  ['TOFU', 'Comparison', 'informational'],
  ['MOFU', 'BuyingGuide', 'commercial'],
  ['BOFU', 'FAQ', 'transactional'],
];
const FILL_COUNT_WHEN_ZERO = 3;

function personaConcerns(persona: BuyerPersona): string[] {
  const concerns = persona.concerns;
  if (!Array.isArray(concerns)) return [];
  return concerns.map((c) => String(c).trim()).filter(Boolean);
}

export function countIcpContentCoverage(
  content: Record<string, unknown>,
  personas: BuyerPersona[],
): Record<string, number> {
  const coverage: Record<string, number> = {};
  for (const persona of personas) {
    const role = personaCanonicalRole(persona);
    if (role) coverage[role] = 0;
  }
  const topicCluster = content.topicCluster;
  if (!topicCluster || typeof topicCluster !== 'object' || Array.isArray(topicCluster)) return coverage;
  const clusters = (topicCluster as Record<string, unknown>).clusters;
  if (!Array.isArray(clusters)) return coverage;
  for (const cluster of clusters) {
    if (!cluster || typeof cluster !== 'object' || Array.isArray(cluster)) continue;
    const contentMap = (cluster as Record<string, unknown>).contentMap;
    if (!Array.isArray(contentMap)) continue;
    for (const item of contentMap) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const role = String((item as Record<string, unknown>).targetRole || '').trim();
      if (role in coverage) coverage[role]! += 1;
    }
  }
  return coverage;
}

function pickClusterForInsertion(
  clusters: Record<string, unknown>[],
  role: string,
): Record<string, unknown> {
  const valid = clusters.filter((c) => c && typeof c === 'object');
  if (!valid.length) {
    return {
      pillar: 'ICP 内容补全',
      intent: 'informational',
      contentMap: [],
      targetRoles: [role],
    };
  }
  return [...valid].sort((a, b) => {
    const sizeA = Array.isArray(a.contentMap) ? a.contentMap.length : 0;
    const sizeB = Array.isArray(b.contentMap) ? b.contentMap.length : 0;
    const hasA = Array.isArray(a.targetRoles) && a.targetRoles.includes(role) ? 0 : 1;
    const hasB = Array.isArray(b.targetRoles) && b.targetRoles.includes(role) ? 0 : 1;
    return hasA - hasB || sizeA - sizeB;
  })[0]!;
}

function buildSyntheticContentItems(
  persona: BuyerPersona,
  count: number,
  evidenceIds?: string[],
): Record<string, unknown>[] {
  const role = personaCanonicalRole(persona);
  const title = personaDisplayTitle(persona);
  const concerns = personaConcerns(persona);
  const primaryConcern = concerns[0] || '核心采购与选型问题';
  const evidence = (evidenceIds || []).filter(Boolean).slice(0, 2);
  const items: Record<string, unknown>[] = [];
  for (let index = 0; index < count; index++) {
    const [funnel, contentType, intent] = FUNNEL_SPECS[index % FUNNEL_SPECS.length]!;
    const concern = concerns.length ? concerns[index % concerns.length]! : primaryConcern;
    let itemTitle: string;
    let briefGoal: string;
    let targetQuestion: string;
    if (funnel === 'TOFU') {
      itemTitle = `${concern}：${role}常见评估维度与选型入口`;
      briefGoal = `帮助${role}在信息搜集阶段理解「${concern}」并形成初步判断。`;
      targetQuestion = `关于${concern}，${role}通常会先问什么、搜什么？`;
    } else if (funnel === 'MOFU') {
      itemTitle = `面向${role}的${concern}解决方案对比与采购指南`;
      briefGoal = `面向${title || role}，比较可行方案并给出中阶段决策依据。`;
      targetQuestion = `在评估${concern}时，${role}如何比较供应商与方案？`;
    } else {
      itemTitle = `${role}决策${concern}前的关键问题与行动清单`;
      briefGoal = `承接高意图场景，帮助${role}完成${concern}相关的最终决策。`;
      targetQuestion = `准备采购或合作时，${role}还会确认哪些与${concern}相关的问题？`;
    }
    items.push({
      type: contentType,
      title: itemTitle,
      briefGoal,
      funnel,
      intent,
      mustUseEvidenceIds: evidence,
      targetQuestion,
      targetRole: role,
      targetPersonaTitle: title || null,
      icpCoverageFill: true,
    });
  }
  return items;
}

export function ensureIcpContentCoverage(
  content: Record<string, unknown>,
  personas: BuyerPersona[],
  evidenceIds?: string[],
): { content: Record<string, unknown>; warnings: string[] } {
  if (!personas.length) return { content, warnings: [] };

  let topicCluster = content.topicCluster;
  if (!topicCluster || typeof topicCluster !== 'object' || Array.isArray(topicCluster)) {
    topicCluster = {};
    content.topicCluster = topicCluster;
  }
  const tc = topicCluster as Record<string, unknown>;
  if (!Array.isArray(tc.clusters)) tc.clusters = [];
  const clusters = tc.clusters as Record<string, unknown>[];

  const coverage = countIcpContentCoverage(content, personas);
  const warnings: string[] = [];
  const filledRoles: string[] = [];

  for (const persona of personas) {
    const role = personaCanonicalRole(persona);
    if (!role) continue;
    if ((coverage[role] || 0) > 0) continue;

    const syntheticItems = buildSyntheticContentItems(persona, FILL_COUNT_WHEN_ZERO, evidenceIds);
    const targetCluster = pickClusterForInsertion(clusters, role);
    if (!clusters.includes(targetCluster)) clusters.push(targetCluster);

    if (!Array.isArray(targetCluster.contentMap)) targetCluster.contentMap = [];
    (targetCluster.contentMap as unknown[]).push(...syntheticItems);

    if (!Array.isArray(targetCluster.targetRoles)) targetCluster.targetRoles = [];
    if (!(targetCluster.targetRoles as string[]).includes(role)) {
      (targetCluster.targetRoles as string[]).push(role);
    }

    filledRoles.push(role);
    warnings.push(
      `ICP「${role}」在生成结果中缺少内容方向，已自动补全 ${syntheticItems.length} 条（TOFU/MOFU/BOFU）。`,
    );
    coverage[role] = syntheticItems.length;
  }

  if (filledRoles.length) {
    if (!content.icpCoverageMeta || typeof content.icpCoverageMeta !== 'object') {
      content.icpCoverageMeta = {};
    }
    const meta = content.icpCoverageMeta as Record<string, unknown>;
    meta.autoFilledRoles = filledRoles;
    meta.fillCountWhenZero = FILL_COUNT_WHEN_ZERO;

    if (!Array.isArray(content.openQuestions)) content.openQuestions = [];
    const openQuestions = content.openQuestions as string[];
    for (const warning of warnings) {
      if (!openQuestions.includes(warning)) openQuestions.push(warning);
    }
  }

  return { content, warnings };
}
