export interface TextSelection {
  start: number;
  end: number;
}

export interface MarkdownEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export type MarkdownAction =
  | "h1"
  | "h2"
  | "h3"
  | "bold"
  | "italic"
  | "strike"
  | "bulletList"
  | "orderedList"
  | "blockquote"
  | "link"
  | "inlineCode"
  | "codeBlock"
  | "hr";

export function wrapSelection(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder = "文本"
): MarkdownEditResult {
  const selected = value.slice(start, end) || placeholder;
  const next = value.slice(0, start) + before + selected + after + value.slice(end);
  const selectionStart = start + before.length;
  const selectionEnd = selectionStart + selected.length;
  return { value: next, selectionStart, selectionEnd };
}

export function prefixLines(
  value: string,
  start: number,
  end: number,
  prefix: string,
  ordered = false
): MarkdownEditResult {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = value.indexOf("\n", end);
  const blockEnd = lineEnd === -1 ? value.length : lineEnd;
  const block = value.slice(lineStart, blockEnd);
  const lines = block.split("\n");
  const prefixed = lines
    .map((line, index) => {
      const trimmed = line.replace(/^\s+/, "");
      if (!trimmed) return line;
      const existing = trimmed.match(/^(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+)/);
      if (existing) return line;
      if (ordered) return `${index + 1}. ${trimmed}`;
      return `${prefix}${trimmed}`;
    })
    .join("\n");
  const next = value.slice(0, lineStart) + prefixed + value.slice(blockEnd);
  const delta = prefixed.length - block.length;
  return {
    value: next,
    selectionStart: start,
    selectionEnd: end + delta,
  };
}

export function insertBlock(value: string, cursor: number, block: string): MarkdownEditResult {
  const needsLeadingBreak = cursor > 0 && value[cursor - 1] !== "\n";
  const needsTrailingBreak = cursor < value.length && value[cursor] !== "\n";
  const insertion =
    (needsLeadingBreak ? "\n\n" : cursor === 0 ? "" : "\n") +
    block +
    (needsTrailingBreak ? "\n\n" : "\n");
  const next = value.slice(0, cursor) + insertion + value.slice(cursor);
  const selectionStart = cursor + insertion.length;
  return { value: next, selectionStart, selectionEnd: selectionStart };
}

export function applyHeading(
  value: string,
  start: number,
  end: number,
  level: 1 | 2 | 3
): MarkdownEditResult {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = value.indexOf("\n", end);
  const blockEnd = lineEnd === -1 ? value.length : lineEnd;
  const line = value.slice(lineStart, blockEnd);
  const stripped = line.replace(/^#{1,6}\s+/, "");
  const prefix = "#".repeat(level) + " ";
  const nextLine = prefix + stripped;
  const next = value.slice(0, lineStart) + nextLine + value.slice(blockEnd);
  const delta = nextLine.length - line.length;
  return {
    value: next,
    selectionStart: start + (lineStart === start ? prefix.length : 0),
    selectionEnd: end + delta,
  };
}

export function applyMarkdownAction(
  action: MarkdownAction,
  value: string,
  selection: TextSelection
): MarkdownEditResult {
  const { start, end } = selection;

  switch (action) {
    case "h1":
      return applyHeading(value, start, end, 1);
    case "h2":
      return applyHeading(value, start, end, 2);
    case "h3":
      return applyHeading(value, start, end, 3);
    case "bold":
      return wrapSelection(value, start, end, "**", "**");
    case "italic":
      return wrapSelection(value, start, end, "*", "*");
    case "strike":
      return wrapSelection(value, start, end, "~~", "~~");
    case "bulletList":
      return prefixLines(value, start, end, "- ");
    case "orderedList":
      return prefixLines(value, start, end, "", true);
    case "blockquote":
      return prefixLines(value, start, end, "> ");
    case "link": {
      const selected = value.slice(start, end) || "链接文字";
      return wrapSelection(value, start, end, "[", "](https://)", selected);
    }
    case "inlineCode":
      return wrapSelection(value, start, end, "`", "`", "code");
    case "codeBlock": {
      const selected = value.slice(start, end) || "code";
      return wrapSelection(value, start, end, "```\n", "\n```", selected);
    }
    case "hr":
      return insertBlock(value, end, "---");
    default:
      return { value, selectionStart: start, selectionEnd: end };
  }
}
