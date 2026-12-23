/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { shouldCompact } from "@earendil-works/pi-coding-agent";
import { buildAppCompactionSettings } from "../../../../../../packages/agents/main/src/compactionSettings";
import appApplyPatch, { type AppApplyPatchConfig } from "../../../../../../packages/agents/tools/src/fs/write/applyPatch";
import appMemory, { type AppMemoryConfig } from "../../../../../../packages/agents/tools/src/common/memory";
import appWebTools, { type WebToolsConfig } from "../../../../../../packages/agents/tools/src/browser/webTools";
import appGitTools, { type GitToolsConfig } from "../../../../../../packages/agents/tools/src/git/core/gitTools";
import appDiagnosticsTools, { type DiagnosticsToolsConfig } from "../../../../../../packages/agents/tools/src/ast/lsp/diagnosticsTools";
import appRepoMapTools, { type RepoMapToolsConfig } from "../../../../../../packages/agents/tools/src/ast/symbols/repomapTools";
import appFsTools, { type FsToolsConfig } from "../../../../../../packages/agents/tools/src/fs";
import appAstTools, { type AstToolsConfig } from "../../../../../../packages/agents/tools/src/ast";
import appGitExt, { type GitExtConfig } from "../../../../../../packages/agents/tools/src/git";
import appTermTools, { type TermToolsConfig } from "../../../../../../packages/agents/tools/src/terminal";
import appBuildTools, { type BuildToolsConfig } from "../../../../../../packages/agents/tools/src/toolchain";
import appDebugTools, { type DebugToolsConfig } from "../../../../../../packages/agents/tools/src/debug";
import appBrowserTools, { type BrowserToolsConfig } from "../../../../../../packages/agents/tools/src/browser";
import appDataTools, { type DataToolsConfig } from "../../../../../../packages/agents/tools/src/data";
import appIdeTools, { type IdeToolsConfig } from "../../../../../../packages/agents/tools/src/ide";
import appNotebookTools, { type NotebookToolsConfig } from "../../../../../../packages/agents/tools/src/notebook";
import appFlowTools, { type FlowToolsConfig } from "../../../../../../packages/agents/tools/src/workflow";
import appOrchTools, { type OrchToolsConfig } from "../../../../../../packages/agents/main/subagents/orchestration/src";
import appRouter from "../../../../../../packages/agents/tools/src/router";
import appContextEngine, { type ContextEngineConfig } from "../context";
import appGuard, { type GuardConfig } from "../../../../../../packages/agents/tools/src/guard";
import { sessionMetadataBridgeFactory } from "../../../../../../packages/agents/tools/src/common/sessionMetadataBridge";
import { modelBridgeFactory } from "../../../../../../packages/agents/tools/src/common/modelBridge";
import { calendarPiFactory } from "../../../../../../packages/agents/tools/src/ide/calendarPiExtension";
import { createTelemetryBridgeExtension } from "./piTelemetryBridge";
import type { PiExtensionResolutionOptions } from "./piExtensionTypes";

type ExtensionEventApi = {
  on: (event: string, handler: (payload: unknown, context: PiExtensionContextApi) => unknown) => void;
};

type PiExtensionContextApi = {
  getContextUsage?: () => { tokens?: number; contextWindow?: number; percent?: number } | undefined;
  compact?: (options?: { customInstructions?: string }) => void;
};

function summaryPayload(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return { valueType: typeof payload };
  const value = payload as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const key of ["sessionId", "toolCallId", "toolName", "reason", "willRetry", "fromExtension", "name", "stopReason", "success"]) {
    if (typeof value[key] === "string" || typeof value[key] === "boolean") summary[key] = value[key];
  }
  for (const key of ["tokens", "contextWindow", "inputTokens", "outputTokens", "totalTokens"]) {
    if (typeof value[key] === "number" && Number.isFinite(value[key])) summary[key] = value[key];
  }
  if (Array.isArray(value.messages)) summary.messageCount = value.messages.length;
  if (Array.isArray(value.content)) summary.contentCount = value.content.length;
  return summary;
}

export const builtinPiExtensionFactories: Record<string, (emit: PiExtensionResolutionOptions["emit"], config: unknown, options: PiExtensionResolutionOptions) => ExtensionFactory> = {
  "app-apply-patch": (_emit, config, _options) => {
    const cfg = (config as Partial<AppApplyPatchConfig> | undefined) ?? {};
    if (!cfg.trustedCwd) throw new Error("app-apply-patch: trustedCwd is required");
    return appApplyPatch({
      trustedCwd: cfg.trustedCwd,
      dryRun: cfg.dryRun,
      ...(cfg.sandbox ? { sandbox: cfg.sandbox } : {}),
    });
  },
  "app-pi-observability": ((emit, config, _options): ExtensionFactory => (pi: ExtensionAPI) => {
    const api = pi as unknown as ExtensionEventApi;
    const includeToolEvents = config && typeof config === "object" && "toolEvents" in config
      ? Boolean((config as { toolEvents?: unknown }).toolEvents)
      : true;
    const forward = (type: string) => (payload: unknown) => emit(`pi/${type}`, summaryPayload(payload));
    api.on("agent_start", forward("agent-start"));
    api.on("agent_end", forward("agent-end"));
    api.on("model_select", forward("model-select"));
    api.on("session_info_changed", forward("session-info-changed"));
    api.on("session_tree", forward("session-tree"));
    api.on("session_before_fork", forward("session-before-fork"));
    api.on("before_provider_request", forward("provider-request"));
    api.on("after_provider_response", forward("provider-response"));
    if (includeToolEvents) {
      api.on("tool_execution_start", forward("tool-start"));
      api.on("tool_execution_end", forward("tool-end"));
    }
  }),
  "app-pi-context-status": ((emit, _config, _options): ExtensionFactory => (pi: ExtensionAPI) => {
    const api = pi as unknown as ExtensionEventApi;
    api.on("context", (payload) => emit("pi/context", summaryPayload(payload)));
    api.on("turn_end", (_payload, context) => {
      const usage = context.getContextUsage?.();
      emit("pi/context-status", usage ? summaryPayload(usage) : { available: false });
    });
    api.on("session_compact", (payload) => emit("pi/context-compacted", summaryPayload(payload)));
  }),
  "app-pi-context-guard": (emit, config, _options) => (pi) => {
    const api = pi as unknown as ExtensionEventApi;
    const threshold = config && typeof config === "object" && typeof (config as { thresholdTokens?: unknown }).thresholdTokens === "number"
      ? Math.max(1, Number((config as { thresholdTokens: number }).thresholdTokens))
      : 100_000;
    let previousTokens: number | null = null;
    api.on("turn_end", (_payload, context) => {
      const usage = context.getContextUsage?.();
      const tokens = typeof usage?.tokens === "number" ? usage.tokens : null;
      if (tokens === null) return;
      const effectiveWindow =
        typeof usage?.contextWindow === "number" && usage.contextWindow > 0
          ? usage.contextWindow
          : threshold;
      const crossed = previousTokens !== null && previousTokens <= effectiveWindow && tokens > effectiveWindow;
      previousTokens = tokens;

      const compactionSettings = buildAppCompactionSettings();
      const shouldCompactNow = shouldCompact(tokens, effectiveWindow, compactionSettings);
      if (!crossed || !shouldCompactNow || !context.compact) return;
      emit("pi/context-compaction-requested", { thresholdTokens: effectiveWindow, tokens });
      context.compact();
    });
  },
  "app-pi-telemetry-bridge": (_emit, _config, options) => {
    if (!options?.telemetrySink) return () => {};
    return createTelemetryBridgeExtension(options.telemetrySink);
  },
  "app-pi-compact-announce": (_emit, _config, _options): ExtensionFactory => (pi) => {
    const api = pi as unknown as {
      on?: (event: string, handler: (payload: unknown) => void) => void;
      sendUserMessage?: (text: string, options?: { source?: string; deliverAs?: "followUp" | "steer" }) => void;
    };
    if (typeof api.on !== "function" || typeof api.sendUserMessage !== "function") return;
    api.on("session_compact", (raw) => {
      const ev = raw as {
        compactionEntry?: { tokensBefore?: number; tokensAfter?: number; summary?: string };
        reason?: "manual" | "threshold" | "overflow";
        willRetry?: boolean;
      };
      if (ev.willRetry) return;
      const before = ev.compactionEntry?.tokensBefore;
      const after = ev.compactionEntry?.tokensAfter;
      const reason = ev.reason ?? "manual";
      const reclaimed =
        typeof before === "number" && typeof after === "number" ? before - after : null;
      const lines: string[] = [];
      lines.push(`[App] Context compacted (${reason})`);
      if (reclaimed !== null && reclaimed > 0) {
        lines.push(`Tokens saved: ${reclaimed} (${before} → ${after})`);
      }
      const summary = ev.compactionEntry?.summary;
      if (typeof summary === "string" && summary.trim()) {
        const oneLine = summary.replace(/\s+/g, " ").trim();
        lines.push(`Summary: ${oneLine.length > 240 ? oneLine.slice(0, 240) + "…" : oneLine}`);
      }
      void Promise.resolve(
        api.sendUserMessage!(lines.join("\n"), { source: "extension", deliverAs: "followUp" }),
      ).catch(() => undefined);
    });
  },
  "app-pi-session-metadata": (_emit, _config, _options) => sessionMetadataBridgeFactory,
  "app-pi-model-bridge": (_emit, _config, _options) => modelBridgeFactory,
  "app-pi-calendar": (_emit, _config, _options) => calendarPiFactory,
  "app-memory": (_emit, config, _options) => appMemory((config as Partial<AppMemoryConfig> | undefined) ?? {}),
  "app-web-tools": (_emit, config, _options) => appWebTools((config as Partial<WebToolsConfig> | undefined) ?? {}),
  "app-git-tools": (_emit, config, _options) => appGitTools((config as Partial<GitToolsConfig> | undefined) ?? {}),
  "app-diagnostics-tools": (_emit, config, _options) => appDiagnosticsTools((config as Partial<DiagnosticsToolsConfig> | undefined) ?? {}),
  "app-repomap-tools": (_emit, config, _options) => appRepoMapTools((config as Partial<RepoMapToolsConfig> | undefined) ?? {}),
  appFsTools: (_emit, config, _options) => appFsTools((config as Partial<FsToolsConfig> | undefined) ?? {}),
  appAstTools: (_emit, config, _options) => appAstTools((config as Partial<AstToolsConfig> | undefined) ?? {}),
  appGitExt: (_emit, config, _options) => appGitExt((config as Partial<GitExtConfig> | undefined) ?? {}),
  appTermTools: (_emit, config, _options) => appTermTools((config as Partial<TermToolsConfig> | undefined) ?? {}),
  appBuildTools: (_emit, config, _options) => appBuildTools((config as Partial<BuildToolsConfig> | undefined) ?? {}),
  appDebugTools: (_emit, config, _options) => appDebugTools((config as Partial<DebugToolsConfig> | undefined) ?? {}),
  appBrowserTools: (_emit, config, _options) => appBrowserTools((config as Partial<BrowserToolsConfig> | undefined) ?? {}),
  appDataTools: (_emit, config, _options) => appDataTools((config as Partial<DataToolsConfig> | undefined) ?? {}),
  appIdeTools: (_emit, config, _options) => appIdeTools((config as Partial<IdeToolsConfig> | undefined) ?? {}),
  appNotebookTools: (_emit, config, _options) => appNotebookTools((config as Partial<NotebookToolsConfig> | undefined) ?? {}),
  appFlowTools: (_emit, config, _options) => appFlowTools((config as Partial<FlowToolsConfig> | undefined) ?? {}),
  appOrchTools: (_emit, config, _options) => appOrchTools((config as Partial<OrchToolsConfig> | undefined) ?? {}),
  appRouter: () => appRouter(),
  appContextEngine: (_emit, config, _options) => appContextEngine((config as Partial<ContextEngineConfig> | undefined) ?? {}),
  appGuard: (_emit, config, _options) => appGuard((config as Partial<GuardConfig> | undefined) ?? {}),
};

export function builtinPiExtensionIds(): string[] {
  return Object.keys(builtinPiExtensionFactories);
}
