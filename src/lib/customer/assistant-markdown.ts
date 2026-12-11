import { marked } from "marked";

/** 去掉列表项/章节标题之间的空行，避免 marked 拆成多个块拉大间距 */
function normalizeAssistantMarkdown(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  const isBullet = (line: string) => /^(\s*[-*+]|\s*\d+\.)\s/.test(line);
  const isHeading = (line: string) => /^\s*#{1,6}\s/.test(line);
  const isHr = (line: string) => /^(\*{3,}|-{3,}|_{3,})\s*$/.test(line.trim());

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      const prev = out[out.length - 1] ?? "";
      const next = lines[i + 1] ?? "";
      if (isBullet(prev) && isBullet(next)) continue;
      if (isHeading(prev) && isBullet(next)) continue;
      if (isBullet(prev) && isHeading(next)) continue;
      if (isHr(prev) || isHr(next)) continue;
      if (isHeading(prev) && isHeading(next)) continue;
      if (isHeading(next) && prev && !isHeading(prev) && !isHr(prev)) continue;
      if (out.length > 0 && out[out.length - 1] === "") continue;
    }

    out.push(line);
  }

  return out.join("\n").trim();
}

const HEADING_CLASS: Record<number, string> = {
  1: "text-lg font-semibold text-[#1B2433]",
  2: "text-base font-semibold text-[#1B2433]",
  3: "text-sm font-semibold text-[#1B2433]",
  4: "text-sm font-medium text-[#1B2433]",
  5: "text-sm font-medium text-[#334155]",
  6: "text-xs font-medium text-[#334155]",
};

marked.use({
  breaks: false,
  gfm: true,
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const cls = HEADING_CLASS[depth] ?? HEADING_CLASS[3];
      return `<h${depth} class="${cls}">${text}</h${depth}>\n`;
    },
    paragraph({ tokens }) {
      const text = this.parser.parseInline(tokens);
      return `<p class="text-[#1B2433]">${text}</p>\n`;
    },
    list(token) {
      const body = token.items.map((item) => this.listitem(item)).join("");
      const tag = token.ordered ? "ol" : "ul";
      const listClass = token.ordered ? "list-decimal text-[#1B2433]" : "list-disc text-[#1B2433]";
      return `<${tag} class="${listClass}">${body}</${tag}>\n`;
    },
    listitem(token) {
      const first = token.tokens[0];
      const text =
        token.tokens.length === 1 && first?.type === "paragraph"
          ? this.parser.parseInline(first.tokens)
          : this.parser.parse(token.tokens);
      return `<li>${text}</li>\n`;
    },
    table(token) {
      const header = token.header.map((cell, index) => {
        const align = token.align[index];
        const style = align ? ` style="text-align:${align}"` : "";
        return `<th class="border border-[rgba(232,224,208,0.9)] bg-[rgba(247,243,232,0.72)] px-3 py-2 text-left text-[13px] font-semibold text-[#1B2433]"${style}>${this.parser.parseInline(cell.tokens)}</th>`;
      }).join("");
      const rows = token.rows
        .map((row) => {
          const cells = row
            .map((cell, index) => {
              const align = token.align[index];
              const style = align ? ` style="text-align:${align}"` : "";
              return `<td class="border border-[rgba(232,224,208,0.9)] px-3 py-2 text-[14px] leading-snug text-[#1B2433]"${style}>${this.parser.parseInline(cell.tokens)}</td>`;
            })
            .join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      return `<div class="assistant-table-wrap overflow-x-auto"><table class="assistant-table w-full min-w-[280px] border-collapse text-left text-[14px]"><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
    },
    blockquote({ tokens }) {
      const text = this.parser.parse(tokens);
      return `<blockquote class="border-l-4 border-[rgba(212,175,55,0.35)] pl-3 text-[#526071]">${text}</blockquote>\n`;
    },
    code({ text, lang }) {
      const langClass = lang ? ` language-${lang}` : "";
      return `<pre class="overflow-x-auto rounded-lg bg-[#0F1B2D] p-3 text-xs text-[#F7F3E8]"><code class="font-mono${langClass}">${text}</code></pre>\n`;
    },
    codespan({ text }) {
      return `<code class="rounded bg-[rgba(247,243,232,0.9)] px-1 py-0.5 font-mono text-[13px] text-[#1B2433]">${text}</code>`;
    },
    hr() {
      return `<div class="assistant-hr" role="separator" aria-hidden="true"></div>\n`;
    },
    strong({ tokens }) {
      return `<strong class="font-semibold text-[#1B2433]">${this.parser.parseInline(tokens)}</strong>`;
    },
    em({ tokens }) {
      return `<em class="italic">${this.parser.parseInline(tokens)}</em>`;
    },
  },
});

export function renderAssistantMarkdown(markdown: string): string {
  const source = normalizeAssistantMarkdown(markdown);
  if (!source) {
    return "";
  }
  try {
    return marked.parse(source, { async: false }) as string;
  } catch {
    return `<p class="whitespace-pre-wrap text-[#1B2433]">${source}</p>`;
  }
}
