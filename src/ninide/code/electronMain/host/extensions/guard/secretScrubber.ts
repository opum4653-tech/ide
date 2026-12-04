/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../hostModules/core/agentRuntimeConfig";

const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "OPENAI_KEY", re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g },
  { label: "ANTHROPIC_KEY", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { label: "GITHUB_TOKEN", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{25,}\b/g },
  { label: "AWS_ACCESS_KEY", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "GOOGLE_API_KEY", re: /\bAIza[0-9A-Za-z\-_]{30,}\b/g },
  { label: "BEARER_JWT", re: /\bBearer\s+eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/gi },
  { label: "PRIVATE_KEY", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
];

export function scrubSecretsFromText(input: string): { text: string; redactedCount: number } {
  let text = input;
  let redactedCount = 0;
  for (const { label, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    text = text.replace(re, () => {
      redactedCount += 1;
      return `[REDACTED:${label}]`;
    });
  }
  return { text, redactedCount };
}

export function registerSecretScrubber(pi: ExtensionAPI): void {
  pi.on("tool_result", (event) => {
    if (!getAgentRuntimeConfig().secretScrubberEnabled) return undefined;
    if (!Array.isArray(event.content) || event.content.length === 0) return undefined;
    let dirty = false;
    const nextContent = event.content.map((part) => {
      if (part.type !== "text" || typeof part.text !== "string") return part;
      const scrubbed = scrubSecretsFromText(part.text);
      if (scrubbed.redactedCount === 0) return part;
      dirty = true;
      return { ...part, text: scrubbed.text };
    });
    return dirty ? { content: nextContent } : undefined;
  });
}
