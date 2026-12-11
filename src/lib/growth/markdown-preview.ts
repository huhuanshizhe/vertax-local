import { marked } from "marked";

const HEADING_CLASS: Record<number, string> = {
  1: "mt-6 mb-3 text-2xl font-bold text-[#0B1B2B]",
  2: "mt-5 mb-2 text-xl font-semibold text-[#0B1B2B]",
  3: "mt-4 mb-2 text-lg font-semibold text-[#0B1B2B]",
  4: "mt-3 mb-2 text-base font-semibold text-[#0B1B2B]",
  5: "mt-3 mb-1 text-sm font-semibold text-[#0B1B2B]",
  6: "mt-2 mb-1 text-sm font-medium text-[#0B1B2B]",
};

marked.use({
  breaks: true,
  gfm: true,
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const cls = HEADING_CLASS[depth] ?? HEADING_CLASS[3];
      return `<h${depth} class="${cls}">${text}</h${depth}>\n`;
    },
    paragraph({ tokens }) {
      const text = this.parser.parseInline(tokens);
      return `<p class="mb-3 leading-relaxed text-slate-700">${text}</p>\n`;
    },
    list(token) {
      const body = token.items.map((item) => this.listitem(item)).join("");
      const tag = token.ordered ? "ol" : "ul";
      const listClass = token.ordered
        ? "my-2 list-decimal space-y-1 pl-6 text-slate-700"
        : "my-2 list-disc space-y-1 pl-6 text-slate-700";
      return `<${tag} class="${listClass}">${body}</${tag}>\n`;
    },
    blockquote({ tokens }) {
      const text = this.parser.parse(tokens);
      return `<blockquote class="my-3 border-l-4 border-[#D4AF37]/40 pl-4 text-slate-600 italic">${text}</blockquote>\n`;
    },
    code({ text, lang }) {
      const langClass = lang ? ` language-${lang}` : "";
      return `<pre class="my-3 overflow-x-auto rounded-lg bg-[#0B1B2B] p-4 text-sm text-slate-100"><code class="font-mono${langClass}">${text}</code></pre>\n`;
    },
    codespan({ text }) {
      return `<code class="rounded bg-[#F5F0E8] px-1.5 py-0.5 font-mono text-sm text-[#0B1B2B]">${text}</code>`;
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      return `<a href="${href}" class="text-[#1a0dab] underline underline-offset-2" target="_blank" rel="noopener noreferrer">${text}</a>`;
    },
    hr() {
      return `<hr class="my-6 border-[#E8E0D0]" />\n`;
    },
    strong({ tokens }) {
      return `<strong class="font-semibold text-[#0B1B2B]">${this.parser.parseInline(tokens)}</strong>`;
    },
    em({ tokens }) {
      return `<em>${this.parser.parseInline(tokens)}</em>`;
    },
    del({ tokens }) {
      return `<del class="text-slate-500">${this.parser.parseInline(tokens)}</del>`;
    },
  },
});

export function renderMarkdownPreview(markdown: string): string {
  const source = markdown.trim() ? markdown : "（暂无正文）";
  try {
    return marked.parse(source, { async: false }) as string;
  } catch {
    return `<p class="text-slate-500">预览解析失败</p>`;
  }
}
