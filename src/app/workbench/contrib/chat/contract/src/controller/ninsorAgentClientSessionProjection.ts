/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface NinsorAgentSessionEntry {
  type: string;
  id: string;
  parentId: string | null;
  timestamp: string;
  message?: {
    role: "user" | "assistant" | "tool";
    content: Array<
      | { type: "text"; text: string }
      | { type: "thinking"; text: string }
      | { type: "toolCall"; id: string; name: string; arguments: unknown; result?: unknown }
      | { type: string; [key: string]: unknown }
    >;
    timestamp?: number;
  };
  provider?: string;
  modelId?: string;
  thinkingLevel?: string;
  customType?: string;
  data?: unknown;
  targetId?: string;
  replacement?: { content?: unknown } | null;
}

export interface SessionEntriesProjection {
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    createdAt?: number;
    completedAt?: number;
    parts: Array<
      | { kind: "text"; text: string }
      | { kind: "thought"; text: string }
      | { kind: "file"; name: string; mediaType: string; data: string }
      | {
          kind: "tool_call";
          toolCall: {
            toolCallId: string;
            title: string;
            kind: string;
            status: "completed" | "failed";
            rawInput?: unknown;
            content: unknown[];
            startedAt?: number;
            completedAt?: number;
            durationMs?: number;
          };
        }
    >;
    complete: boolean;
    error?: { message: string; code?: string };
  }>;
  model?: { provider: string; modelId: string };
}

export function inferErrorCode(raw: string): string | undefined {
  const text = raw.toLowerCase();
  if (/402|insufficient[_ ]?credit|insufficient[_ ]?quota|payment required|insufficient[_ ]?balance/.test(text)) {
    return "billing_error";
  }
  if (/429|rate[_ ]?limit|too many requests|quota|\u7528\u91cf\u4e0a\u9650/.test(text)) return "rate_limit_error";
  if (/401|unauthorized|invalid[_ ]api[_ ]key|api key/.test(text)) return "auth_error";
  if (/403|forbidden|permission/.test(text)) return "permission_error";
  if (/404|not found|unknown model|model.*not.*exist/.test(text)) return "model_not_found";
  if (/5\d\d|server error|overloaded|unavailable|service\s+(?:is\s+)?(?:currently\s+)?busy|busy right now|capacity exceeded|try again in a moment/.test(text)) return "provider_error";
  if (
    /timeout|timed ?out|socket hang up|econnreset|eai_again|etimedout|terminated|fetch failed|network.?error|connection.?(?:closed|reset|lost)|other side closed|stream disconnected|socket connection was closed/.test(
      text,
    )
  ) {
    return "network_error";
  }
  if (/abort|cancel/.test(text)) return "aborted";
  return undefined;
}

function extractDiffPartsFromToolResult(
  contentArr: Array<{ type?: unknown; diff?: unknown }>,
  details: unknown,
  fallbackArgs?: unknown,
  toolName?: string,
): Array<{ type: "diff"; diff: Record<string, unknown> }> {
  const diffs: Array<{ type: "diff"; diff: Record<string, unknown> }> = [];
  for (const item of contentArr) {
    if (item && item.type === "diff" && item.diff && typeof item.diff === "object") {
      diffs.push({ type: "diff", diff: item.diff as Record<string, unknown> });
    }
  }
  if (diffs.length > 0) return diffs;

  const argsObj = fallbackArgs && typeof fallbackArgs === "object" ? (fallbackArgs as Record<string, unknown>) : {};
  const argsPath =
    typeof argsObj.path === "string"
      ? argsObj.path
      : typeof argsObj.file_path === "string"
        ? argsObj.file_path
        : typeof argsObj.file === "string"
          ? argsObj.file
          : "";

  if (details && typeof details === "object") {
    const det = details as Record<string, unknown>;
    if (Array.isArray(det.diffs)) {
      for (const raw of det.diffs as unknown[]) {
        if (!raw || typeof raw !== "object") continue;
        const r = raw as Record<string, unknown>;
        if (typeof r.path !== "string" || !r.path) continue;
        diffs.push({
          type: "diff",
          diff: {
            path: r.path,
            old: typeof r.old === "string" ? r.old : "",
            new: typeof r.new === "string" ? r.new : "",
            ...(typeof r.isNew === "boolean" ? { isNew: r.isNew } : {}),
          },
        });
      }
      if (diffs.length > 0) return diffs;
    }
    if (typeof det.patch === "string" && det.patch.trim()) {
      const pathVal = typeof det.file === "string" ? det.file : argsPath;
      if (pathVal) {
        diffs.push({
          type: "diff",
          diff: {
            path: pathVal,
            old: "",
            new: "",
            patch: det.patch,
            ...(typeof det.firstChangedLine === "number" ? { firstChangedLine: det.firstChangedLine } : {}),
          },
        });
        return diffs;
      }
    }
  }

  const key = (toolName ?? "").trim().toLowerCase();
  if (key === "write" || key === "write_file" || key === "create_file") {
    if (argsPath && typeof argsObj.content === "string") {
      diffs.push({
        type: "diff",
        diff: { path: argsPath, old: "", new: argsObj.content, isNew: true },
      });
    }
  } else if (key === "apply_patch" && argsPath && typeof argsObj.patch === "string" && argsObj.patch.trim()) {
    diffs.push({
      type: "diff",
      diff: { path: argsPath, old: "", new: "", patch: argsObj.patch },
    });
  }
  return diffs;
}

function isSyntheticBrainFollowUp(parts: SessionEntriesProjection["messages"][number]["parts"]): boolean {
  if (parts.length !== 1 || parts[0]?.kind !== "text") return false;
  const trimmed = parts[0].text.trimStart();
  return (
    trimmed.startsWith("[TripWire Corrective Retry]:") ||
    trimmed.startsWith("Self-critic check flagged missing verification") ||
    trimmed.startsWith("<goalJudgeFeedback ") ||
    trimmed.startsWith("Continue objective.")
  );
}

function mergeLineRangeIntoArguments(args: unknown, details: unknown): unknown {
  if (!details || typeof details !== "object" || Array.isArray(details)) return args;
  const lr = (details as { lineRange?: unknown }).lineRange;
  if (!lr || typeof lr !== "object" || Array.isArray(lr)) return args;
  const startLine = (lr as { startLine?: unknown }).startLine;
  const endLine = (lr as { endLine?: unknown }).endLine;
  if (typeof startLine !== "number" || !Number.isFinite(startLine) || startLine < 1) return args;
  const baseObj =
    args && typeof args === "object" && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : {};
  return {
    ...baseObj,
    startLine: Math.floor(startLine),
    ...(typeof endLine === "number" && Number.isFinite(endLine) && endLine >= startLine
      ? { endLine: Math.floor(endLine) }
      : {}),
  };
}

export function sessionEntriesToChatMessages(entries: readonly NinsorAgentSessionEntry[]): SessionEntriesProjection {
  const messages: SessionEntriesProjection["messages"] = [];
  const contextEdits = new Map<string, NinsorAgentSessionEntry>();
  for (const entry of entries) {
    if (entry.type === "context_edit" && typeof entry.targetId === "string" && entry.targetId) {
      contextEdits.set(entry.targetId, entry);
    }
  }
  const effectiveEntries: NinsorAgentSessionEntry[] = [];
  for (const entry of entries) {
    if (entry.type === "context_edit") continue;
    const edit = contextEdits.get(entry.id);
    if (edit) {
      if (edit.replacement === null) continue;
      if (entry.type === "message" && entry.message && edit.replacement && typeof edit.replacement === "object") {
        const rawReplacementContent = edit.replacement.content;
        const normalizedContent =
          (entry.message.role === "assistant" || entry.message.role === "tool") && typeof rawReplacementContent === "string"
            ? [{ type: "text", text: rawReplacementContent }]
            : Array.isArray(rawReplacementContent)
              ? rawReplacementContent
              : entry.message.content;
        effectiveEntries.push({
          ...entry,
          message: { ...entry.message, content: normalizedContent as typeof entry.message.content },
        });
        continue;
      }
    }
    effectiveEntries.push(entry);
  }

  const toolResultByCallId = new Map<
    string,
    {
      isError: boolean;
      content: Array<{ type: string; text?: string; diff?: Record<string, unknown> }>;
      details?: unknown;
      commandOutput?: { command?: string; output: string };
    }
  >();

  for (const entry of effectiveEntries) {
    if (entry.type !== "message" || !entry.message) continue;
    const msgObj = entry.message as unknown as {
      role?: unknown;
      toolCallId?: unknown;
      isError?: unknown;
      content?: unknown;
      details?: unknown;
    };
    if (msgObj.role === "toolResult" || msgObj.role === "tool") {
      const callId = typeof msgObj.toolCallId === "string" ? msgObj.toolCallId : "";
      if (!callId) continue;
      const contentArr = Array.isArray(msgObj.content)
        ? (msgObj.content as Array<{ type?: unknown; text?: unknown; command?: unknown; output?: unknown; diff?: unknown }>)
        : typeof msgObj.content === "string"
          ? [{ type: "text", text: msgObj.content }]
          : [];
      const textParts: Array<{ type: string; text?: string; diff?: Record<string, unknown> }> = [];
      let commandOutput: { command?: string; output: string } | undefined;
      for (const item of contentArr) {
        if (!item || typeof item !== "object") continue;
        if (item.type === "command_output" && typeof item.output === "string") {
          commandOutput = {
            ...(typeof item.command === "string" ? { command: item.command } : {}),
            output: item.output,
          };
        } else if (item.type === "diff" && item.diff && typeof item.diff === "object") {
          textParts.push({ type: "diff", diff: item.diff as Record<string, unknown> });
        } else if (typeof item.text === "string") {
          textParts.push({ type: "text", text: item.text });
        }
      }
      toolResultByCallId.set(callId, {
        isError: Boolean(msgObj.isError),
        content: textParts,
        details: msgObj.details,
        ...(commandOutput ? { commandOutput } : {}),
      });
    }
  }

  let model: SessionEntriesProjection["model"];
  for (const entry of effectiveEntries) {
    if (entry.type === "message" && entry.message) {
      const role = entry.message.role;
      if (role !== "user" && role !== "assistant") continue;
      const parts: SessionEntriesProjection["messages"][number]["parts"] = [];
      for (const part of entry.message.content ?? []) {
        if (part.type === "text" && typeof (part as { text?: string }).text === "string") {
          parts.push({ kind: "text", text: (part as { text: string }).text });
        } else if (part.type === "thinking" && typeof (part as { text?: string }).text === "string") {
          parts.push({ kind: "thought", text: (part as { text: string }).text });
        } else if ((part.type === "file" || part.type === "image") && typeof (part as { data?: string }).data === "string") {
          const attachment = part as unknown as { name?: unknown; mediaType?: unknown; mimeType?: unknown; data: string };
          const resolvedMediaType =
            typeof attachment.mediaType === "string" && attachment.mediaType
              ? attachment.mediaType
              : typeof attachment.mimeType === "string" && attachment.mimeType
                ? attachment.mimeType
                : part.type === "image"
                  ? "image/png"
                  : "application/octet-stream";
          parts.push({
            kind: "file",
            name: typeof attachment.name === "string" && attachment.name ? attachment.name : part.type === "image" ? "image" : "attachment",
            mediaType: resolvedMediaType,
            data: attachment.data,
          });
        } else if (part.type === "toolCall") {
          const tc = part as { id?: string; name?: string; arguments?: unknown; result?: unknown; isError?: unknown };
          const toolCallId = tc.id ?? `tc-${entry.id}-${parts.length}`;
          const linkedResult = toolResultByCallId.get(toolCallId);
          let content: unknown[] = linkedResult
            ? linkedResult.commandOutput
              ? [{ type: "command_output", ...linkedResult.commandOutput }]
              : linkedResult.content
            : Array.isArray(tc.result)
              ? (tc.result as unknown[])
              : tc.result !== undefined
                ? [{ type: "text", text: typeof tc.result === "string" ? tc.result : JSON.stringify(tc.result) }]
                : [];
          if (linkedResult && !linkedResult.isError && !content.some((c) => Boolean(c && typeof c === "object" && (c as { type?: string }).type === "diff"))) {
            const reconstructed = extractDiffPartsFromToolResult([], linkedResult.details, tc.arguments, tc.name);
            if (reconstructed.length > 0) {
              content = [...reconstructed, ...content];
            }
          }
          const failed = linkedResult ? linkedResult.isError : Boolean(tc.isError);
          const resultDetails =
            linkedResult?.details && typeof linkedResult.details === "object"
              ? (linkedResult.details as { startedAt?: unknown; completedAt?: unknown; durationMs?: unknown })
              : undefined;
          const startedAt = typeof resultDetails?.startedAt === "number" ? resultDetails.startedAt : undefined;
          const completedAt = typeof resultDetails?.completedAt === "number" ? resultDetails.completedAt : undefined;
          const durationMs =
            typeof resultDetails?.durationMs === "number" && Number.isFinite(resultDetails.durationMs)
              ? Math.max(0, resultDetails.durationMs)
              : startedAt !== undefined && completedAt !== undefined
                ? Math.max(0, completedAt - startedAt)
                : undefined;
          const mergedArgs = mergeLineRangeIntoArguments(tc.arguments, linkedResult?.details);
          parts.push({
            kind: "tool_call",
            toolCall: {
              toolCallId,
              title: tc.name ?? "tool",
              kind: tc.name ?? "tool",
              status: failed ? "failed" : "completed",
              ...(mergedArgs !== undefined ? { rawInput: mergedArgs } : {}),
              ...(startedAt !== undefined ? { startedAt } : {}),
              ...(completedAt !== undefined ? { completedAt } : {}),
              ...(durationMs !== undefined ? { durationMs } : {}),
              content,
            },
          });
        }
      }

      const rawMsg = entry.message as unknown as {
        errorMessage?: unknown;
        stopReason?: unknown;
        timestamp?: number;
      };
      const errorMessage =
        typeof rawMsg.errorMessage === "string" && rawMsg.errorMessage.trim()
          ? rawMsg.errorMessage.trim()
          : undefined;
      const failed =
        errorMessage !== undefined ||
        rawMsg.stopReason === "error" ||
        rawMsg.stopReason === "rate_limit" ||
        rawMsg.stopReason === "aborted";
      const messageError = failed
        ? {
            message: errorMessage ?? "This response could not be completed (model or connection error).",
            code: errorMessage ? inferErrorCode(errorMessage) : undefined,
          }
        : undefined;
      if (parts.length === 0 && !messageError) continue;
      if (role === "user" && isSyntheticBrainFollowUp(parts)) continue;

      const createdAt =
        typeof rawMsg.timestamp === "number"
          ? rawMsg.timestamp
          : Date.parse(entry.timestamp) || Date.now();
      const prev = messages[messages.length - 1];
      if (role === "assistant" && prev && prev.role === "assistant" && !prev.error && !messageError) {
        const isDuplicateRetryAttempt = (() => {
          if (parts.length === 0 || parts.some((p) => p.kind === "tool_call" || p.kind === "file")) {
            return false;
          }
          let lastToolIdx = -1;
          for (let i = prev.parts.length - 1; i >= 0; i--) {
            if (prev.parts[i]?.kind === "tool_call") {
              lastToolIdx = i;
              break;
            }
          }
          const trailing = prev.parts.slice(lastToolIdx + 1);
          if (trailing.length !== parts.length) return false;
          return parts.every((part, idx) => {
            const candidate = trailing[idx];
            return (
              candidate &&
              candidate.kind === part.kind &&
              (part.kind === "text" || part.kind === "thought") &&
              (candidate.kind === "text" || candidate.kind === "thought") &&
              candidate.text.trim() === part.text.trim()
            );
          });
        })();
        if (!isDuplicateRetryAttempt) {
          prev.parts.push(...parts);
        }
        prev.completedAt = createdAt;
        continue;
      }
      messages.push({
        id: entry.id,
        role,
        parts,
        complete: true,
        createdAt,
        ...(role === "assistant" ? { completedAt: createdAt } : {}),
        ...(messageError ? { error: messageError } : {}),
      });
    } else if (entry.type === "model_change" && entry.provider && entry.modelId) {
      model = { provider: entry.provider, modelId: entry.modelId };
    }
  }
  return { messages, model };
}
