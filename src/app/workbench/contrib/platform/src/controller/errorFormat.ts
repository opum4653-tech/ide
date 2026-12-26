/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface PromptUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedReadTokens?: number;
  reasoningTokens?: number;
  modelCalls?: number;
  apiDurationMs?: number;
  numTurns?: number;
  modelUsage?: Record<string, unknown>;
}

interface NinsorAgentErrorData {
  message?: string;
  promptUsage?: PromptUsage;
  [key: string]: unknown;
}

function rustDebugToJson(s: string): string {
  return s
     
    .replace(/String\("((?:[^"\\]|\\.)*)"\)/g, '"$1"')
     
    .replace(/Number\(([^)]+)\)/g, "$1")
     
    .replace(/Bool\((true|false)\)/g, "$1")
     
    .replace(/Object\s*\{/g, "{")
     
    .replace(/\bNone\b/g, "null")

    .replace(/([{,])\s*([\w-]+)\s*:/g, '$1"$2":')
    ;
}

function tryParseNinsorError(raw: string): {
  code?: number;
  message?: string;
  data?: NinsorAgentErrorData;
} | null {

  try {
     
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object") return obj;
  } catch {
     
  }

  const codeMatch = raw.match(/code:\s*(-?\d+)/);
  const msgMatch = raw.match(/message:\s*"([^"]*)"/);

  if (!codeMatch && !msgMatch) return null;

  let data: NinsorAgentErrorData | undefined;
  const dataStart = raw.indexOf("data: Some(");
  if (dataStart >= 0) {
     
    let depth = 0;
    let start = raw.indexOf("(", dataStart + 10)!;
    for (let i = start; i < raw.length; i++) {
      if (raw[i] === "(") depth++;
      else if (raw[i] === ")") {
        depth--;
        if (depth === 0) {
          const content = raw.slice(start + 1, i);
          try {
            data = JSON.parse(content);
          } catch {
             
            const converted = rustDebugToJson(content);
             
            const braceStart = converted.indexOf("{");
            const braceEnd = converted.lastIndexOf("}");
            if (braceStart >= 0 && braceEnd > braceStart) {
              try {
                data = JSON.parse(converted.slice(braceStart, braceEnd + 1));
              } catch {
                 
              }
            }
          }
          break;
        }
      }
    }
  }

  return {
    code: codeMatch ? parseInt(codeMatch[1], 10) : undefined,
    message: msgMatch ? msgMatch[1] : undefined,
    data,
  };
}

function fmtTokens(n?: number): string {
  if (!n) return "0";
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function fmtDuration(ms?: number): string {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return rs > 0 ? `${m}m ${rs}s` : `${m}m`;
}

export function formatNinsorError(raw: string): string | null {

  let cleaned = raw.replace(
    /^Error invoking remote method '[^']+':\s*/i,
    "",
  );
   
  cleaned = cleaned.replace(/^(Error:\s*)+/i, "");

  const parsed = tryParseNinsorError(cleaned);

  if (!parsed) {
    const lower = cleaned.toLowerCase();
    if (
      /\b402\b/.test(lower) ||
      lower.includes("insufficient credit") ||
      lower.includes("insufficient_quota") ||
      lower.includes("insufficient balance") ||
      lower.includes("payment required")
    ) {
      return "Insufficient provider credit or API key spending limit (HTTP 402). Verify your balance in the active organization/workspace and check any per-key spending limit, or switch models in Settings → Models.";
    }
    if (
      lower.includes("401") ||
      lower.includes("unauthorized") ||
      lower.includes("invalid api key")
    ) {
      return "API authentication failed. Please check your API key configuration in Settings.";
    }
    if (
      lower.includes("no api key") ||
      lower.includes("api key not configured") ||
      lower.includes("missing api key") ||
      lower.includes("api key not set")
    ) {
      return "No API key configured for the selected model. Please add the corresponding API key in Settings → Models and retry.";
    }
    if (
      lower.includes("connection") ||
      lower.includes("timeout") ||
      lower.includes("econnrefused")
    ) {
      return "Network connection failed. Please check your network/proxy settings and ensure the API endpoint is reachable.";
    }
    if (lower.includes("429") || lower.includes("rate limit")) {
      return "API rate limit reached. Please wait 1-2 minutes and try again.";
    }
     
    return cleaned || null;
  }

  const { code, message, data } = parsed;
  const innerMsg = data?.message ?? message ?? "";

  if (code === -32003 && innerMsg.includes("429")) {
    const usage = data?.promptUsage;
    const isTpm = innerMsg.includes("tpm");
    const isRpm = innerMsg.includes("rpm");
    const limitType = isTpm ? "TPM (tokens per minute)" : isRpm ? "RPM (requests per minute)" : "API rate";

    const lines = [`${limitType} limit reached`];

    if (usage) {
      const model = usage.modelUsage ? Object.keys(usage.modelUsage)[0] : "unknown";
      lines.push(`Model: ${model}`);
      lines.push(
        `Usage: input ${fmtTokens(usage.inputTokens)} + output ${fmtTokens(usage.outputTokens)} = ${fmtTokens(usage.totalTokens)} tokens`,
      );
      if (usage.modelCalls) lines.push(`Model calls: ${usage.modelCalls}`);
      if (usage.numTurns) lines.push(`Conversation turns: ${usage.numTurns}`);
      if (usage.apiDurationMs) lines.push(`Duration: ${fmtDuration(usage.apiDurationMs)}`);
      if (usage.cachedReadTokens === 0) {
        lines.push("Cache hits: 0 (prompt caching inactive; full context sent per request)");
      }
    }

    lines.push("");
    lines.push("Suggestion: Wait 1-2 minutes and retry, or start a new session to shorten context.");
    if (usage && usage.inputTokens && usage.inputTokens > 100_000) {
      lines.push("Tip: Current context is " + fmtTokens(usage.inputTokens) + " tokens; consider starting a new session to reduce context size.");
    }

    return lines.join("\n");
  }

  const lowerInner = innerMsg.toLowerCase();
  if (
    /\b402\b/.test(lowerInner) ||
    lowerInner.includes("insufficient credit") ||
    lowerInner.includes("insufficient_quota") ||
    lowerInner.includes("insufficient balance") ||
    lowerInner.includes("payment required")
  ) {
    return "Insufficient provider credit or API key spending limit (HTTP 402). Verify your balance in the active organization/workspace and check any per-key spending limit, or switch models in Settings → Models.";
  }
  if (
    lowerInner.includes("no api key") ||
    lowerInner.includes("api key not configured") ||
    lowerInner.includes("missing api key") ||
    lowerInner.includes("api key not set") ||
    (lowerInner.includes("api key") && lowerInner.includes("found"))
  ) {
    return "No API key configured for the selected model. Please add the corresponding API key in Settings → Models and retry.";
  }
  if (
    innerMsg.includes("401") ||
    innerMsg.includes("Unauthorized") ||
    lowerInner.includes("invalid api key") ||
    lowerInner === "auth" ||
    lowerInner.includes("authentication")
  ) {
    return "API authentication failed. Please check your API key configuration in Settings.";
  }

  if (innerMsg.includes("connection") || innerMsg.includes("timeout") || innerMsg.includes("ECONNREFUSED")) {
    return "Network connection failed. Please check your network/proxy settings and ensure the API endpoint is reachable.";
  }

  if (innerMsg.includes("model") && (innerMsg.includes("not found") || innerMsg.includes("invalid"))) {
    return `Model unavailable: ${innerMsg}. Please check your model configuration in Settings.`;
  }

  if (innerMsg.includes("context") && innerMsg.includes("length")) {
    const usage = data?.promptUsage;
    const tokens = usage?.inputTokens ? fmtTokens(usage.inputTokens) : "too large";
    return `Context exceeds model limit (current: ${tokens} tokens). Please start a new session or shorten the conversation.`;
  }

  if (innerMsg) {
    return innerMsg;
  }

  return null;
}

export function friendlyError(e: unknown): string {
  const raw = String(e);
  const formatted = formatNinsorError(raw);
  if (formatted) return formatted;

  const stripped = raw.replace(/^Error invoking remote method '[^']+':\s*/i, "");
  return stripped || raw;
}
