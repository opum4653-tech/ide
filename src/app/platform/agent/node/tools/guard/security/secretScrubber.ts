/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getNativeIndexer } from "../../../context/nativeIndexer";
import { getAgentRuntimeConfig } from "../../../agent/agentRuntimeConfig";

const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "ANTHROPIC_KEY", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { label: "OPENROUTER_KEY", re: /\bsk-or-[A-Za-z0-9_-]{20,}\b/g },
  { label: "OPENAI_KEY", re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g },
  { label: "XAI_KEY", re: /\bxai-[A-Za-z0-9_-]{20,}\b/g },
  { label: "GROQ_KEY", re: /\bgsk_[A-Za-z0-9_-]{20,}\b/g },
  { label: "FIREWORKS_KEY", re: /\bfw_[A-Za-z0-9_-]{20,}\b/g },
  { label: "CEREBRAS_KEY", re: /\bcsk-[A-Za-z0-9_-]{20,}\b/g },
  { label: "HF_TOKEN", re: /\bhf_[A-Za-z0-9]{20,}\b/g },
  { label: "GITHUB_TOKEN", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{25,}\b/g },
  { label: "SLACK_TOKEN", re: /\bxox[bp]-[A-Za-z0-9-]{16,}\b/g },
  { label: "SENDGRID_KEY", re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g },
  { label: "NPM_TOKEN", re: /\bnpm_[A-Za-z0-9]{20,}\b/g },
  { label: "PYPI_TOKEN", re: /\bpypi-[A-Za-z0-9_-]{20,}\b/g },
  { label: "AWS_ACCESS_KEY", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "GOOGLE_API_KEY", re: /\bAIza[0-9A-Za-z\-_]{30,}\b/g },
  { label: "DB_URI_SECRET", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:[^@\s]+@[^\s]+/gi },
  { label: "BEARER_JWT", re: /\bBearer\s+eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/gi },
  { label: "PRIVATE_KEY", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
];

export function scrubSecretsFromText(input: string, extraPatterns?: readonly string[]): { text: string; redactedCount: number } {
  let text = input;
  let redactedCount = 0;
  const native = getNativeIndexer();
  let usedNativeBuiltins = false;
  if (native) {
    try {
      const nativeRes = native.scrubSecrets(text, null);
      text = nativeRes.text;
      redactedCount += nativeRes.redactedCount;
      usedNativeBuiltins = true;
    } catch {
      // Fall back to JS regex patterns
    }
  }
  // Run JS patterns even if the prebuilt native addon ran, so newer rules always apply.
  for (const { label, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    text = text.replace(re, () => {
      redactedCount += 1;
      return `[REDACTED:${label}]`;
    });
  }
  void usedNativeBuiltins;
  const configuredPatterns = extraPatterns ?? getAgentRuntimeConfig().customSecretPatterns;
  for (let i = 0; i < configuredPatterns.length; i++) {
    const rawPattern = configuredPatterns[i]?.trim();
    if (!rawPattern) continue;
    try {
      const customRe = new RegExp(rawPattern, "g");
      text = text.replace(customRe, (match) => {
        if (!match) return match;
        redactedCount += 1;
        return `[REDACTED:CUSTOM_${i + 1}]`;
      });
    } catch {
      // Ignore malformed user regex pattern
    }
  }
  return { text, redactedCount };
}

export function scrubSecretsFromValue(
  value: unknown,
  customPatterns?: readonly string[],
  options: { preserveDataUrls?: boolean; seen?: WeakSet<object> } = {},
): { value: unknown; redactedCount: number } {
  const preserveDataUrls = options.preserveDataUrls !== false;
  const seen = options.seen ?? new WeakSet<object>();

  if (typeof value === "string") {
    if (preserveDataUrls && value.startsWith("data:") && value.includes(";base64,")) {
      return { value, redactedCount: 0 };
    }
    const res = scrubSecretsFromText(value, customPatterns);
    return { value: res.text, redactedCount: res.redactedCount };
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return { value, redactedCount: 0 };
    seen.add(value);
    let total = 0;
    let changed = false;
    const next = value.map((item) => {
      const res = scrubSecretsFromValue(item, customPatterns, { preserveDataUrls, seen });
      if (res.redactedCount > 0) {
        total += res.redactedCount;
        changed = true;
      }
      return res.value;
    });
    return { value: changed ? next : value, redactedCount: total };
  }
  if (value && typeof value === "object") {
    if (seen.has(value)) return { value, redactedCount: 0 };
    seen.add(value);
    const obj = value as Record<string, unknown>;
    let total = 0;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(obj)) {
      if (entry === undefined) continue;
      const res = scrubSecretsFromValue(entry, customPatterns, { preserveDataUrls, seen });
      next[key] = res.value;
      if (res.redactedCount > 0) {
        total += res.redactedCount;
        changed = true;
      }
    }
    return { value: changed ? { ...obj, ...next } : value, redactedCount: total };
  }
  return { value, redactedCount: 0 };
}

export function registerSecretScrubber(ninsorAgent: ExtensionAPI): void {
  ninsorAgent.on("tool_result", (event) => {
    const cfg = getAgentRuntimeConfig();
    if (!cfg.secretScrubberEnabled) return undefined;
    if (!Array.isArray(event.content) || event.content.length === 0) return undefined;
    let dirty = false;
    const nextContent = event.content.map((part) => {
      if (part.type !== "text" || typeof part.text !== "string") return part;
      const scrubbed = scrubSecretsFromText(part.text, cfg.customSecretPatterns);
      if (scrubbed.redactedCount === 0) return part;
      dirty = true;
      return { ...part, text: scrubbed.text };
    });
    return dirty ? { content: nextContent } : undefined;
  });

  // Pre-egress secret redaction: scrub leaked tokens in prompts/injected memory before outbound LLM transport
  ninsorAgent.on("before_agent_start", (event) => {
    const cfg = getAgentRuntimeConfig();
    if (!cfg.secretScrubberEnabled) return undefined;
    const patch: { systemPrompt?: string; prompt?: string } = {};
    if (typeof event.systemPrompt === "string" && event.systemPrompt) {
      const cleanedSys = scrubSecretsFromText(event.systemPrompt, cfg.customSecretPatterns);
      if (cleanedSys.redactedCount > 0) {
        patch.systemPrompt = cleanedSys.text;
      }
    }
    const evWithPrompt = event as { prompt?: unknown };
    if (typeof evWithPrompt.prompt === "string" && evWithPrompt.prompt) {
      const cleanedPrompt = scrubSecretsFromText(evWithPrompt.prompt, cfg.customSecretPatterns);
      if (cleanedPrompt.redactedCount > 0) {
        patch.prompt = cleanedPrompt.text;
      }
    }
    return Object.keys(patch).length > 0 ? patch : undefined;
  });

  // Pre-egress conversation history redaction right before outbound LLM transport
  ninsorAgent.on("context", (event) => {
    const cfg = getAgentRuntimeConfig();
    if (!cfg.secretScrubberEnabled) return undefined;
    if (!Array.isArray(event.messages) || event.messages.length === 0) return undefined;
    const res = scrubSecretsFromValue(event.messages, cfg.customSecretPatterns);
    return res.redactedCount > 0 ? { messages: res.value as typeof event.messages } : undefined;
  });
}
