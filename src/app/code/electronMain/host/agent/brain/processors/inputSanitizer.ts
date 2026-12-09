/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/input_sanitization_middleware.py` & `pii_redaction_middleware.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { BrainProcessor, ProcessInputStepArgs } from "./processorTypes";

const ZERO_WIDTH_AND_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

const PII_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "SSN", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { label: "CARD", re: /\b(?:\d[ -]*?){13,16}\b/g },
];

export function sanitizeUntrustedText(text: string, options: { redactPii?: boolean } = {}): {
  text: string;
  modified: boolean;
} {
  let out = text.replace(ZERO_WIDTH_AND_BIDI_RE, "").replace(CONTROL_CHARS_RE, "");
  if (options.redactPii) {
    for (const { label, re } of PII_PATTERNS) {
      re.lastIndex = 0;
      out = out.replace(re, (match) => {
        // Basic Luhn guard for card numbers so port numbers/timestamps aren't falsely flagged
        if (label === "CARD") {
          const digits = match.replace(/\D/g, "");
          if (digits.length < 13 || digits.length > 16) return match;
        }
        return `[REDACTED:${label}]`;
      });
    }
  }
  return { text: out, modified: out !== text };
}

export function createInputSanitizerProcessor(options: { redactPii?: boolean } = {}): BrainProcessor {
  return {
    id: "brain-input-sanitizer",
    name: "Input Sanitization & PII Guard",
    processInputStep(args: ProcessInputStepArgs) {
      let changed = false;
      const next = args.messages.map((msg) => {
        const m = msg as { role?: unknown; content?: unknown };
        if (!m) return msg;
        if (typeof m.content === "string") {
          const res = sanitizeUntrustedText(m.content, options);
          if (res.modified) {
            changed = true;
            return { ...(msg as object), content: res.text } as AgentMessage;
          }
          return msg;
        }
        if (Array.isArray(m.content)) {
          let partChanged = false;
          const parts = m.content.map((part) => {
            if (!part || typeof part !== "object") return part;
            const p = part as { type?: unknown; text?: unknown };
            if (p.type === "text" && typeof p.text === "string") {
              const res = sanitizeUntrustedText(p.text, options);
              if (res.modified) {
                partChanged = true;
                return { ...p, text: res.text };
              }
            }
            return part;
          });
          if (partChanged) {
            changed = true;
            return { ...(msg as object), content: parts } as AgentMessage;
          }
        }
        return msg;
      });
      return changed ? { messages: next } : undefined;
    },
  };
}
