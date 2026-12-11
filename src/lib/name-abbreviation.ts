/** CJK Unified Ideographs — treat leading hanzi as a Chinese name. */
const CJK_FIRST = /^[\u4e00-\u9fff]/;

/**
 * Avatar abbreviation:
 * - Chinese: first character only
 * - English: first letter of first word, or first letters of first two words (max 2)
 */
export function nameAbbreviation(
  name: string | null | undefined,
  fallback = "V",
): string {
  const text = String(name || "").trim();
  if (!text) return fallback;

  if (CJK_FIRST.test(text)) {
    return text.slice(0, 1);
  }

  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return fallback;
  if (words.length === 1) {
    return words[0].slice(0, 1).toUpperCase() || fallback;
  }

  const a = words[0].slice(0, 1);
  const b = words[1].slice(0, 1);
  return `${a}${b}`.toUpperCase() || fallback;
}
