/** Shared LLM JSON parsing helpers (ported from Python outreach.service). */

export function stripLlmWrappers(raw: string): string {
  let cleaned = (raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(cleaned);
  if (fenced) return fenced[1]!.trim();
  return cleaned.trim();
}

export function extractJsonArray(raw: string): Array<Record<string, unknown>> {
  const cleaned = stripLlmWrappers(raw);
  const match = /\[[\s\S]*\]/.exec(cleaned);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[0]) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Record<string, unknown> => item != null && typeof item === 'object' && !Array.isArray(item),
    );
  } catch {
    return [];
  }
}

export function extractJsonObject(raw: string): Record<string, unknown> {
  let textValue = stripLlmWrappers(raw);
  const match = /\{[\s\S]*\}/.exec(textValue);
  if (match) textValue = match[0];
  const parsed = JSON.parse(textValue) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LLM output is not a JSON object');
  }
  return parsed as Record<string, unknown>;
}

export function coerceStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const stripped = value.trim();
    return stripped ? [stripped] : [];
  }
  return [];
}
