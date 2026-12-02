/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Fragment, memo, useDeferredValue } from "react";
import { Image as ImageIcon } from "lucide-react";
import { CitationChip } from "../parts/CitationChip";
import { ArtifactChip } from "../parts/ArtifactChip";

type Token =
  | { kind: "text"; value: string }
  | { kind: "code"; lang: string; value: string };

function tokenize(text: string): Token[] {
  if (!text) return [];
  const tokens: Token[] = [];
   
  const fence = /```([A-Za-z0-9_+-]*)\n([\s\S]*?)(?:```|$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: "text", value: text.slice(lastIndex, match.index) });
    }
    tokens.push({ kind: "code", lang: match[1] || "", value: match[2] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    tokens.push({ kind: "text", value: text.slice(lastIndex) });
  }
  return tokens;
}

type Inline =
  | { kind: "text"; value: string }
  | { kind: "code"; value: string }
  | { kind: "strong"; value: string }
  | { kind: "em"; value: string }
  | { kind: "link"; url: string; value: string }
  | { kind: "image"; alt: string; url: string }

  | { kind: "citation"; id: string }
  | { kind: "artifact"; id: string };

const INLINE_RE =
  /(\[\[cite:([^\]\s]+)\]\])|(\[\[artifact:([^\]\s]+)\]\])|(!\[([^\]]*)\]\(([^\s<>)]+)\))|(`[^`\n]+`)|(\*\*[^*\n][^*]*?\*\*)|(\*[^*\s\n][^*\n]*?\*)|(https?:\/\/[^\s<>)]+)/g;

function tokenizeInline(text: string): Inline[] {
  if (!text) return [];
  const out: Inline[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  INLINE_RE.lastIndex = 0;
  while ((m = INLINE_RE.exec(text)) !== null) {
    if (m.index > lastIndex) {
      out.push({ kind: "text", value: text.slice(lastIndex, m.index) });
    }

    if (m[1] != null) {
      out.push({ kind: "citation", id: m[2] ?? "" });
    } else if (m[3] != null) {
      out.push({ kind: "artifact", id: m[4] ?? "" });
    } else if (m[5] != null) {
      out.push({ kind: "image", alt: m[6] ?? "", url: m[7] ?? "" });
    } else if (m[8] != null) {
      out.push({ kind: "code", value: m[8].slice(1, -1) });
    } else if (m[9] != null) {
      out.push({ kind: "strong", value: m[9].slice(2, -2) });
    } else if (m[10] != null) {
      out.push({ kind: "em", value: m[10].slice(1, -1) });
    } else if (m[11] != null) {
      out.push({ kind: "link", url: m[11], value: m[11] });
    }
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < text.length) {
    out.push({ kind: "text", value: text.slice(lastIndex) });
  }
  return out;
}

function renderTextLines(text: string): React.ReactNode {
   
  const segments = text.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < segments.length; i++) {
    out.push(segments[i]);
    if (i < segments.length - 1) out.push(<br key={`br-${i}`} />);
  }
  return out;
}

function renderInlineText(text: string, baseKey: string): React.ReactNode {
  const tokens = tokenizeInline(text);
  if (tokens.length === 0) return null;
   
  if (tokens.length === 1 && tokens[0].kind === "text") {
    return renderTextLines(tokens[0].value);
  }
  return tokens.map((tok, idx) => {
    const key = `${baseKey}-${idx}`;
    switch (tok.kind) {
      case "text":
        return <Fragment key={key}>{renderTextLines(tok.value)}</Fragment>;
      case "code":
        return (
          <code key={key} className="streaming-inline-code">
            {tok.value}
          </code>
        );
      case "strong":
        return (
          <strong key={key} className="streaming-inline-strong">
            {tok.value}
          </strong>
        );
      case "em":
        return (
          <em key={key} className="streaming-inline-em">
            {tok.value}
          </em>
        );
      case "link":
        return (
          <a
            key={key}
            className="streaming-inline-link"
            href={tok.url}
            target="_blank"
            rel="noreferrer noopener"
          >
            {tok.value}
          </a>
        );
      case "image":
        return (
          <span
            key={key}
            className="streaming-inline-image"
            data-alt={tok.alt}
            data-src={tok.url}
            aria-label={tok.alt || "image"}
          >
            <><ImageIcon size={14} aria-hidden="true" /> {tok.alt || "image"}</>
          </span>
        );
      case "citation":
        return <CitationChip key={key} sourceId={tok.id} />;
      case "artifact":
        return <ArtifactChip key={key} id={tok.id} />;
    }
  });
}

function StreamingMarkdownInner({
  text,
  markdownTheme = "loose",
}: {
  text: string;
  markdownTheme?: "loose" | "reasoning" | "legacy";
}) {

  const deferredText = useDeferredValue(text);
   
  if (deferredText.indexOf("```") === -1) {
    return (
      <div className="markdown-body md-font-size-fixed" data-md-theme={markdownTheme}>
        {renderInlineText(deferredText, "s")}
      </div>
    );
  }
  const tokens = tokenize(deferredText);
  return (
    <div className="markdown-body md-font-size-fixed" data-md-theme={markdownTheme}>
      {tokens.map((tok, idx) => {
        if (tok.kind === "text") {
          return <span key={idx}>{renderInlineText(tok.value, `t${idx}`)}</span>;
        }

        return (
          <pre key={idx} className="streaming-code-stub" data-lang={tok.lang}>
            {tok.value || "\u2026"}
          </pre>
        );
      })}
    </div>
  );
}

export const StreamingMarkdown = memo(
  StreamingMarkdownInner,
  (prev, next) => prev.text === next.text && prev.markdownTheme === next.markdownTheme,
);

export const __test__ = { tokenizeInline, INLINE_RE };
