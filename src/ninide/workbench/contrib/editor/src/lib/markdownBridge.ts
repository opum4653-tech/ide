/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const MERMAID_LANGUAGES = new Set(["mermaid", "mmd", "mermaidjs"]);

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

export function unescapeHtml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function attr(value: string): string {
  return escapeHtml(value).replace(/\n/g, "&#10;");
}

interface InlineRule {
  name: string;
  pattern: RegExp;
  render: (match: RegExpExecArray) => string;
}

const INLINE_RULES: InlineRule[] = [
  {
    name: "code",
    pattern: /^`([^`\n]+)`/,
    render: (m) => `<code>${escapeHtml(m[1])}</code>`,
  },
  {
    name: "inlineMath",
    pattern: /^\$([^$\n]+)\$/,
    render: (m) => `<span data-type="inline-math" data-latex="${attr(m[1])}"></span>`,
  },
  {
    name: "image",
    pattern: /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/,
    render: (m) => {
      const title = m[3] ? ` title="${attr(m[3])}"` : "";
      return `<img src="${attr(m[2])}" alt="${attr(m[1])}"${title}>`;
    },
  },
  {
    name: "link",
    pattern: /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/,
    render: (m) => {
      const title = m[3] ? ` title="${attr(m[3])}"` : "";
      return `<a href="${attr(m[2])}"${title}>${renderInline(m[1])}</a>`;
    },
  },
  {
    name: "autolink",
    pattern: /^<(https?:\/\/[^\s>]+)>/,
    render: (m) => `<a href="${attr(m[1])}">${escapeHtml(m[1])}</a>`,
  },
  {
    name: "strongStar",
    pattern: /^\*\*([^*]+)\*\*/,
    render: (m) => `<strong>${renderInline(m[1])}</strong>`,
  },
  {
    name: "strongUnderscore",
    pattern: /^__([^_]+)__/,
    render: (m) => `<strong>${renderInline(m[1])}</strong>`,
  },
  {
    name: "strike",
    pattern: /^~~([^~]+)~~/,
    render: (m) => `<s>${renderInline(m[1])}</s>`,
  },
  {
    name: "emStar",
    pattern: /^\*([^*\n]+)\*/,
    render: (m) => `<em>${renderInline(m[1])}</em>`,
  },
  {
    name: "emUnderscore",
    pattern: /^_([^_\n]+)_/,
    render: (m) => `<em>${renderInline(m[1])}</em>`,
  },
  {
    name: "hardBreak",
    pattern: /^ {2,}\n/,
    render: () => "<br>",
  },
  {
    name: "break",
    pattern: /^\n/,
    render: () => "\n",
  },
];

export function renderInline(text: string): string {
  let rest = text;
  let out = "";
  while (rest.length > 0) {
    let matched = false;
    for (const rule of INLINE_RULES) {
      const match = rule.pattern.exec(rest);
      if (!match) continue;
      out += rule.render(match);
      rest = rest.slice(match[0].length);
      matched = true;
      break;
    }
    if (matched) continue;
     
    const ch = rest[0];
    out += ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch;
    rest = rest.slice(1);
  }
  return out;
}

interface BlockParseState {
  lines: string[];
  index: number;
}

function isBlank(line: string): boolean {
  return line.trim().length === 0;
}

function parseHeading(line: string): { level: number; text: string } | null {
  const match = /^(#{1,6})\s+(.*)$/.exec(line);
  if (!match) return null;
  return { level: match[1].length, text: match[2].trim() };
}

function parseFenceStart(line: string): { marker: string; language: string } | null {
  const match = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(line);
  if (!match) return null;
  return { marker: match[1][0].repeat(3), language: match[2].toLowerCase() };
}

function isHr(line: string): boolean {
  return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes("-");
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function parseTaskMarker(text: string): { checked: boolean; text: string } | null {
  const match = /^\[([ xX])\]\s+(.*)$/.exec(text);
  if (!match) return null;
  return { checked: match[1].toLowerCase() === "x", text: match[2] };
}

function parseBullet(line: string): string | null {
  const match = /^\s{0,3}[-*+]\s+(.*)$/.exec(line);
  return match ? match[1] : null;
}

function parseOrdered(line: string): string | null {
  const match = /^\s{0,3}\d+[.)]\s+(.*)$/.exec(line);
  return match ? match[1] : null;
}

interface ListItemLine {
   
  indent: number;
   
  ordered: boolean;
   
  order: number | null;
   
  text: string;
}

function indentWidth(leading: string): number {
  let width = 0;
  for (const ch of leading) width += ch === "\t" ? 2 : 1;
  return width;
}

function parseListItemLine(line: string): ListItemLine | null {
  const match = /^([ \t]*)([-*+]|\d+[.)])[ \t]+(.*)$/.exec(line);
  if (!match) return null;
  const marker = match[2];
  const ordered = /^\d/.test(marker);
  return {
    indent: indentWidth(match[1]),
    ordered,
    order: ordered ? Number.parseInt(marker, 10) : null,
    text: match[3],
  };
}

function parseListBlock(
  lines: string[],
  start: number,
  baseIndent: number,
): { html: string; index: number } {
  const first = parseListItemLine(lines[start]);
  if (!first) return { html: "", index: start };

  const ordered = first.ordered;
  const groups: Array<{ task: boolean; start: number; items: string[] }> = [];
  let index = start;

  while (index < lines.length) {
    const item = parseListItemLine(lines[index]);

    if (!item || item.indent !== baseIndent || item.ordered !== ordered) break;

    const task = parseTaskMarker(item.text);
    const body = task ? task.text : item.text;

    let childHtml = "";
    index += 1;
    while (index < lines.length) {
      const lookahead = lines[index];
      if (isBlank(lookahead)) break;
      const nested = parseListItemLine(lookahead);
      if (nested && nested.indent > baseIndent) {
        const sub = parseListBlock(lines, index, nested.indent);
        childHtml += sub.html;
        index = sub.index;
        continue;
      }
      break;
    }

    const textHtml = `<p>${renderInline(body)}</p>${childHtml}`;
    const marker = task
      ? `<li data-type="taskItem" data-checked="${task.checked}">`
      : "<li>";
    const groupStart = ordered ? item.order ?? 1 : 1;

    const previous = groups[groups.length - 1];
    if (previous && previous.task === (task !== null)) {
      previous.items.push(`${marker}${textHtml}</li>`);
    } else {
      groups.push({
        task: task !== null,
        start: groupStart,
        items: [`${marker}${textHtml}</li>`],
      });
    }
  }

  const html = groups
    .map((group) => {
      if (group.task) return `<ul data-type="taskList">${group.items.join("")}</ul>`;
      if (ordered) {
        const startAttr = group.start !== 1 ? ` start="${group.start}"` : "";
        return `<ol${startAttr}>${group.items.join("")}</ol>`;
      }
      return `<ul>${group.items.join("")}</ul>`;
    })
    .join("");

  return { html, index };
}

export function markdownToHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const state: BlockParseState = { lines, index: 0 };
  const blocks: string[] = [];

  while (state.index < state.lines.length) {
    const line = state.lines[state.index];

    if (isBlank(line)) {
      state.index += 1;
      continue;
    }

    const trimmed = line.trim();
    if (trimmed.startsWith("$$")) {
      const rest = trimmed.slice(2);
      if (rest.endsWith("$$") && rest.length > 2) {
        blocks.push(
          `<div data-type="block-math" data-latex="${attr(rest.slice(0, -2).trim())}"></div>`,
        );
        state.index += 1;
        continue;
      }
      const collected: string[] = rest.length > 0 ? [rest] : [];
      state.index += 1;
      while (state.index < state.lines.length) {
        const current = state.lines[state.index];
        if (current.trim().endsWith("$$")) {
          const head = current.trim().slice(0, -2);
          if (head.trim().length > 0) collected.push(head);
          state.index += 1;
          break;
        }
        collected.push(current);
        state.index += 1;
      }
      blocks.push(
        `<div data-type="block-math" data-latex="${attr(collected.join("\n").trim())}"></div>`,
      );
      continue;
    }

    const fence = parseFenceStart(line);
    if (fence) {
      const body: string[] = [];
      state.index += 1;
      while (state.index < state.lines.length) {
        const current = state.lines[state.index];
        if (/^\s*(`{3,}|~{3,})\s*$/.test(current)) {
          state.index += 1;
          break;
        }
        body.push(current);
        state.index += 1;
      }
      const code = body.join("\n");
      if (MERMAID_LANGUAGES.has(fence.language)) {
        blocks.push(`<div data-type="mermaid" data-code="${attr(code)}"></div>`);
      } else {
        const languageClass = fence.language
          ? ` class="language-${attr(fence.language)}"`
          : "";
        blocks.push(`<pre><code${languageClass}>${escapeHtml(code)}</code></pre>`);
      }
      continue;
    }

    const heading = parseHeading(line);
    if (heading) {
      blocks.push(`<h${heading.level}>${renderInline(heading.text)}</h${heading.level}>`);
      state.index += 1;
      continue;
    }

    if (isHr(line)) {
      blocks.push("<hr>");
      state.index += 1;
      continue;
    }

    if (
      line.includes("|") &&
      state.index + 1 < state.lines.length &&
      isTableSeparator(state.lines[state.index + 1])
    ) {
      const header = splitTableRow(line);
      state.index += 2;
      const rows: string[][] = [];
      while (state.index < state.lines.length && state.lines[state.index].includes("|")) {
        rows.push(splitTableRow(state.lines[state.index]));
        state.index += 1;
      }
      const headHtml = header
        .map((cell) => `<th><p>${renderInline(cell)}</p></th>`)
        .join("");
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${header
              .map((_, i) => `<td><p>${renderInline(row[i] ?? "")}</p></td>`)
              .join("")}</tr>`,
        )
        .join("");
      blocks.push(
        `<table><tbody><tr>${headHtml}</tr>${bodyHtml}</tbody></table>`,
      );
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const quoted: string[] = [];
      while (state.index < state.lines.length && /^\s{0,3}>\s?/.test(state.lines[state.index])) {
        quoted.push(state.lines[state.index].replace(/^\s{0,3}>\s?/, ""));
        state.index += 1;
      }
      blocks.push(`<blockquote><p>${renderInline(quoted.join("\n")).replace(/\n/g, "<br>")}</p></blockquote>`);
      continue;
    }

    const bullet = parseBullet(line);
    const ordered = bullet === null ? parseOrdered(line) : null;
    if (bullet !== null || ordered !== null) {
      const parsed = parseListBlock(state.lines, state.index, parseListItemLine(line)?.indent ?? 0);
      blocks.push(parsed.html);
      state.index = parsed.index;
      continue;
    }

    const paragraph: string[] = [];
    while (state.index < state.lines.length) {
      const current = state.lines[state.index];
      if (isBlank(current)) break;
      if (
        parseHeading(current) ||
        parseFenceStart(current) ||
        isHr(current) ||
        /^\s{0,3}>\s?/.test(current) ||
        parseBullet(current) !== null ||
        parseOrdered(current) !== null ||
        current.trim().startsWith("$$")
      ) {
        break;
      }
      paragraph.push(current);
      state.index += 1;
    }
    if (paragraph.length === 0) {
       
      paragraph.push(line);
      state.index += 1;
    }
    blocks.push(`<p>${renderInline(paragraph.join("\n"))}</p>`);
  }

  return blocks.join("");
}

interface HtmlToMarkdownOptions {
   
  parser?: Pick<DOMParser, "parseFromString">;
}

function inlineChildrenToMarkdown(node: Node): string {
  let out = "";
  node.childNodes.forEach((child) => {
    out += nodeToMarkdown(child, true);
  });
  return out;
}

function nearestListItem(el: Element): Element | null {
  let node = el.parentElement;
  while (node) {
    if (node.tagName.toLowerCase() === "li") return node;
    node = node.parentElement;
  }
  return null;
}

function listToMarkdown(el: Element, depth: number): string {
  const ordered = el.tagName.toLowerCase() === "ol";
  const indent = "  ".repeat(depth);
  const lines: string[] = [];
  let counter = Number.parseInt(el.getAttribute("start") ?? "1", 10);
  if (!Number.isFinite(counter) || counter < 1) counter = 1;

  el.childNodes.forEach((child) => {
    if (child.nodeType !== 1) return;
    const item = child as Element;
    if (item.tagName.toLowerCase() !== "li") return;

    const nested: Element[] = [];
    item.querySelectorAll("ul, ol").forEach((candidate) => {
      if (nearestListItem(candidate) === item) nested.push(candidate);
    });

    const clone = item.cloneNode(true) as Element;
    clone.querySelectorAll("ul, ol").forEach((node) => node.remove());
    let text = inlineChildrenToMarkdown(clone).trim();
     
    text = text.replace(/\n{2,}/g, "\n").replace(/\n/g, " ");

    const isTask = item.getAttribute("data-type") === "taskItem";
    const checked = item.getAttribute("data-checked") === "true";
    if (isTask) {
      lines.push(`${indent}- [${checked ? "x" : " "}] ${text}`.trimEnd());
    } else if (ordered) {
      lines.push(`${indent}${counter}. ${text}`.trimEnd());
    } else {
      lines.push(`${indent}- ${text}`.trimEnd());
    }
    counter += 1;
    nested.forEach((node) => lines.push(listToMarkdown(node, depth + 1)));
  });

  return lines.join("\n");
}

function escapeMarkdownText(text: string): string {
  return text.replace(/([\\`*_~[\]])/g, "\\$1");
}

function nodeToMarkdown(node: Node, inline: boolean): string {
  if (node.nodeType === 3  ) {
    const text = node.textContent ?? "";
    return inline ? escapeMarkdownText(text) : text;
  }
  if (node.nodeType !== 1  ) return "";
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const dataType = el.getAttribute("data-type");

  if (dataType === "inline-math") {
    return `$${el.getAttribute("data-latex") ?? ""}$`;
  }

  switch (tag) {
    case "br":
      return "\n";
    case "strong":
    case "b":
      return `**${inlineChildrenToMarkdown(el)}**`;
    case "em":
    case "i":
      return `*${inlineChildrenToMarkdown(el)}*`;
    case "s":
    case "del":
    case "strike":
      return `~~${inlineChildrenToMarkdown(el)}~~`;
    case "code": {
      const parentTag = el.parentElement?.tagName.toLowerCase();
      if (parentTag === "pre") return inlineChildrenToMarkdown(el);
      return `\`${el.textContent ?? ""}\``;
    }
    case "a": {
      const href = el.getAttribute("href") ?? "";
      const text = inlineChildrenToMarkdown(el);
      return `[${text}](${href})`;
    }
    case "img": {
      const alt = el.getAttribute("alt") ?? "";
      const src = el.getAttribute("src") ?? "";
      return `![${alt}](${src})`;
    }
    default:
      break;
  }

  if (dataType === "mermaid") {
    const code = el.getAttribute("data-code") ?? el.textContent ?? "";
    return `\`\`\`mermaid\n${code}\n\`\`\``;
  }
  if (dataType === "block-math") {
    const latex = el.getAttribute("data-latex") ?? el.textContent ?? "";
    return `$$\n${latex}\n$$`;
  }

  switch (tag) {
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return `${"#".repeat(Number(tag[1]))} ${inlineChildrenToMarkdown(el)}`;
    case "p":
      return inlineChildrenToMarkdown(el);
    case "hr":
      return "---";
    case "pre": {
      const codeEl = el.querySelector("code");
      const raw = codeEl ?? el;
      const className = codeEl?.getAttribute("class") ?? "";
      const language = /language-([\w+#.-]+)/.exec(className)?.[1] ?? "";
      const code = (raw.textContent ?? "").replace(/\n$/, "");
      return `\`\`\`${language}\n${code}\n\`\`\``;
    }
    case "blockquote":
      return inlineChildrenToMarkdown(el)
        .split("\n")
        .map((line) => `> ${line}`.trimEnd())
        .join("\n");
    case "ul":
    case "ol":
      return listToMarkdown(el, 0);
    case "table": {
      const rows: string[][] = [];
      el.querySelectorAll("tr").forEach((row) => {
        const cells: string[] = [];
        row.querySelectorAll("th,td").forEach((cell) => {
          cells.push(inlineChildrenToMarkdown(cell).trim());
        });
        rows.push(cells);
      });
      if (rows.length === 0) return "";
      const width = rows[0].length;
      const header = `| ${rows[0].join(" | ")} |`;
      const separator = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
      const body = rows.slice(1).map((row) => `| ${row.join(" | ")} |`);
      return [header, separator, ...body].join("\n");
    }
    case "div":
    case "body":
      return blockChildrenToMarkdown(el);
    default:
      return inline ? inlineChildrenToMarkdown(el) : el.textContent ?? "";
  }
}

function blockChildrenToMarkdown(node: Node): string {
  const blocks: string[] = [];
  node.childNodes.forEach((child) => {
    if (child.nodeType === 3) {
      const text = (child.textContent ?? "").trim();
      if (text.length > 0) blocks.push(text);
      return;
    }
    if (child.nodeType !== 1) return;
    const md = nodeToMarkdown(child, false);
    if (md.length > 0) blocks.push(md);
  });
  return blocks.join("\n\n");
}

export function htmlToMarkdown(html: string, options: HtmlToMarkdownOptions = {}): string {
  const parser =
    options.parser ?? (typeof DOMParser !== "undefined" ? new DOMParser() : null);
  if (!parser) {
     
    return html.replace(/<[^>]*>/g, "").trim();
  }
  const doc = parser.parseFromString(`<body>${html}</body>`, "text/html");
  return blockChildrenToMarkdown(doc.body).replace(/\n{3,}/g, "\n\n").trim();
}

export class MarkdownStreamBuffer {
  private buffer = "";

  constructor(initial = "") {
    this.buffer = initial;
  }

  append(chunk: string): string {
    this.buffer += chunk;
    return this.buffer;
  }

  value(): string {
    return this.buffer;
  }

  hasOpenFence(): boolean {
    const fences = this.buffer.match(/^\s*(`{3,}|~{3,})/gm);
    return Boolean(fences && fences.length % 2 === 1);
  }

  reset(next = ""): void {
    this.buffer = next;
  }
}

export function shouldSyncExternalValue(params: {
  focused: boolean;
  composing: boolean;
   
  lastEmitted: string;
  newValue: string;
  force?: boolean;
}): boolean {
  if (params.newValue === params.lastEmitted) return false;
  if (params.force) return true;
  return !params.focused && !params.composing;
}
