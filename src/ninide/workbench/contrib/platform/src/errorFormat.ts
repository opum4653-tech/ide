/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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

interface PiErrorData {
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

function tryParsePiError(raw: string): {
  code?: number;
  message?: string;
  data?: PiErrorData;
} | null {

  try {
     
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object") return obj;
  } catch {
     
  }

  const codeMatch = raw.match(/code:\s*(-?\d+)/);
  const msgMatch = raw.match(/message:\s*"([^"]*)"/);

  if (!codeMatch && !msgMatch) return null;

  let data: PiErrorData | undefined;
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
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return rs > 0 ? `${m}分${rs}秒` : `${m}分钟`;
}

export function formatPiError(raw: string): string | null {

  let cleaned = raw.replace(
    /^Error invoking remote method '[^']+':\s*/i,
    "",
  );
   
  cleaned = cleaned.replace(/^(Error:\s*)+/i, "");

  const parsed = tryParsePiError(cleaned);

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
      return "API 认证失败。请检查 Settings 中的 API Key 配置是否正确。";
    }
    if (
      lower.includes("no api key") ||
      lower.includes("api key not configured") ||
      lower.includes("missing api key") ||
      lower.includes("api key not set")
    ) {
      return "当前模型未配置 API Key。请在 Settings → 模型 中添加对应的 API Key 后重试。";
    }
    if (
      lower.includes("connection") ||
      lower.includes("timeout") ||
      lower.includes("econnrefused")
    ) {
      return "网络连接失败。请检查网络/代理设置，确认 API endpoint 可达。";
    }
    if (lower.includes("429") || lower.includes("rate limit")) {
      return "API 速率限制已触发。请等待 1-2 分钟后重试。";
    }
     
    return cleaned || null;
  }

  const { code, message, data } = parsed;
  const innerMsg = data?.message ?? message ?? "";

  if (code === -32003 && innerMsg.includes("429")) {
    const usage = data?.promptUsage;
    const isTpm = innerMsg.includes("tpm");
    const isRpm = innerMsg.includes("rpm");
    const limitType = isTpm ? "TPM（每分钟 token 数）" : isRpm ? "RPM（每分钟请求数）" : "API 速率";

    const lines = [`${limitType}限制已触发`];

    if (usage) {
      const model = usage.modelUsage ? Object.keys(usage.modelUsage)[0] : "unknown";
      lines.push(`模型: ${model}`);
      lines.push(
        `本次消耗: 输入 ${fmtTokens(usage.inputTokens)} + 输出 ${fmtTokens(usage.outputTokens)} = ${fmtTokens(usage.totalTokens)} tokens`,
      );
      if (usage.modelCalls) lines.push(`模型调用: ${usage.modelCalls} 次`);
      if (usage.numTurns) lines.push(`对话轮数: ${usage.numTurns} 轮`);
      if (usage.apiDurationMs) lines.push(`耗时: ${fmtDuration(usage.apiDurationMs)}`);
      if (usage.cachedReadTokens === 0) {
        lines.push(`缓存命中: 0（未启用 prompt caching，每次发送完整上下文）`);
      }
    }

    lines.push("");
    lines.push("建议: 等待 1-2 分钟后重试，或缩短对话上下文（新建会话）。");
    if (usage && usage.inputTokens && usage.inputTokens > 100_000) {
      lines.push("提示: 当前上下文已达 " + fmtTokens(usage.inputTokens) + " tokens，考虑新建会话以减少上下文大小。");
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
    return "当前模型未配置 API Key。请在 Settings → 模型 中添加对应的 API Key 后重试。";
  }
  if (
    innerMsg.includes("401") ||
    innerMsg.includes("Unauthorized") ||
    lowerInner.includes("invalid api key") ||
    lowerInner === "auth" ||
    lowerInner.includes("authentication")
  ) {
    return "API 认证失败。请检查 Settings 中的 API Key 配置是否正确。";
  }

  if (innerMsg.includes("connection") || innerMsg.includes("timeout") || innerMsg.includes("ECONNREFUSED")) {
    return "网络连接失败。请检查网络/代理设置，确认 API endpoint 可达。";
  }

  if (innerMsg.includes("model") && (innerMsg.includes("not found") || innerMsg.includes("invalid"))) {
    return `模型不可用: ${innerMsg}。请在 Settings 中检查模型配置。`;
  }

  if (innerMsg.includes("context") && innerMsg.includes("length")) {
    const usage = data?.promptUsage;
    const tokens = usage?.inputTokens ? fmtTokens(usage.inputTokens) : "过大";
    return `上下文超出模型限制（当前 ${tokens} tokens）。请新建会话或缩短对话。`;
  }

  if (innerMsg) {
    return innerMsg;
  }

  return null;
}

export function friendlyError(e: unknown): string {
  const raw = String(e);
  const formatted = formatPiError(raw);
  if (formatted) return formatted;

  const stripped = raw.replace(/^Error invoking remote method '[^']+':\s*/i, "");
  return stripped || raw;
}
