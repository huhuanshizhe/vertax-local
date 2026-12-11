import type { CompanyProfileData } from "@/types/company-profile";

export type BuyerPersona = CompanyProfileData["buyerPersonas"][number];

export function getBuyerPersonaRef(persona: BuyerPersona): string {
  return persona.role?.trim() || persona.title?.trim() || "";
}

export function formatBuyerPersonaLabel(persona: BuyerPersona): string {
  const role = persona.role?.trim();
  const title = persona.title?.trim();
  if (role && title) return `${role}（${title}）`;
  return role || title || "未命名画像";
}

export function resolveBuyerPersonaLabel(personas: BuyerPersona[], ref?: string | null): string | null {
  if (!ref?.trim()) return null;
  const normalizedRef = ref.trim();
  const matched = personas.find(
    (persona) =>
      persona.role === normalizedRef ||
      persona.title === normalizedRef ||
      getBuyerPersonaRef(persona) === normalizedRef
  );
  return matched ? formatBuyerPersonaLabel(matched) : normalizedRef;
}

export function toBuyerPersonaOptions(personas: BuyerPersona[]) {
  return personas
    .map((persona, index) => {
      const ref = getBuyerPersonaRef(persona);
      if (!ref) return null;
      return { ref, label: formatBuyerPersonaLabel(persona), index };
    })
    .filter((item): item is { ref: string; label: string; index: number } => Boolean(item));
}
