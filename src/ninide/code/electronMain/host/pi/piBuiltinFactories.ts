/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { shouldCompact } from "@earendil-works/pi-agent-core";
import { buildNinIDECompactionSettings } from "../agent/mainAgent/ninideCompactionSettings";
import ninIDEApplyPatch, { type NinIDEApplyPatchConfig } from "../agent/tools/applyPatch";
import ninIDEMemory, { type NinIDEMemoryConfig } from "../agent/tools/memory";
import ninIDEWebTools, { type WebToolsConfig } from "../agent/tools/webTools";
import ninIDEGitTools, { type GitToolsConfig } from "../agent/tools/gitTools";
import ninIDEDiagnosticsTools, { type DiagnosticsToolsConfig } from "../agent/tools/diagnosticsTools";
import ninIDERepoMapTools, { type RepoMapToolsConfig } from "../agent/tools/repomapTools";
import ninIDEFsTools, { type FsToolsConfig } from "../agent/tools/fs";
import ninIDEAstTools, { type AstToolsConfig } from "../agent/tools/ast";
import ninIDEGitExt, { type GitExtConfig } from "../agent/tools/git";
import ninIDETermTools, { type TermToolsConfig } from "../agent/tools/terminal";
import ninIDEBuildTools, { type BuildToolsConfig } from "../agent/tools/toolchain";
import ninIDEDebugTools, { type DebugToolsConfig } from "../agent/tools/debug";
import ninIDEBrowserTools, { type BrowserToolsConfig } from "../agent/tools/browser";
import ninIDEDataTools, { type DataToolsConfig } from "../agent/tools/data";
import ninIDEFlowTools, { type FlowToolsConfig } from "../agent/tools/workflow";
import ninIDEOrchTools, { type OrchToolsConfig } from "../agent/subagents/orchestration";
import ninIDERouter from "../agent/tools/router";
import ninIDEContextEngine, { type ContextEngineConfig } from "../agent/context";
import ninIDEGuard, { type GuardConfig } from "../agent/tools/guard";
import { sessionMetadataBridgeFactory } from "../agent/tools/sessionMetadataBridge";
import { modelBridgeFactory } from "../agent/tools/modelBridge";
import { calendarPiFactory } from "../agent/tools/calendarPiExtension";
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
  "ninide-apply-patch": (_emit, config, _options) => {
    const cfg = (config as Partial<NinIDEApplyPatchConfig> | undefined) ?? {};
    if (!cfg.trustedCwd) throw new Error("ninide-apply-patch: trustedCwd is required");
    return ninIDEApplyPatch({ trustedCwd: cfg.trustedCwd, dryRun: cfg.dryRun });
  },
  "ninide-pi-observability": ((emit, config, _options): ExtensionFactory => (pi: ExtensionAPI) => {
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
  "ninide-pi-context-status": ((emit, _config, _options): ExtensionFactory => (pi: ExtensionAPI) => {
    const api = pi as unknown as ExtensionEventApi;
    api.on("context", (payload) => emit("pi/context", summaryPayload(payload)));
    api.on("turn_end", (_payload, context) => {
      const usage = context.getContextUsage?.();
      emit("pi/context-status", usage ? summaryPayload(usage) : { available: false });
    });
    api.on("session_compact", (payload) => emit("pi/context-compacted", summaryPayload(payload)));
  }),
  "ninide-pi-context-guard": (emit, config, _options) => (pi) => {
    const api = pi as unknown as ExtensionEventApi;
    const threshold = config && typeof config === "object" && typeof (config as { thresholdTokens?: unknown }).thresholdTokens === "number"
      ? Math.max(1, Number((config as { thresholdTokens: number }).thresholdTokens))
      : 100_000;
    let previousTokens: number | null = null;
    api.on("turn_end", (_payload, context) => {
      const usage = context.getContextUsage?.();
      const tokens = typeof usage?.tokens === "number" ? usage.tokens : null;
      if (tokens === null) return;
      const crossed = previousTokens !== null && previousTokens <= threshold && tokens > threshold;
      previousTokens = tokens;

      const compactionSettings = buildNinIDECompactionSettings();
      const shouldCompactNow = shouldCompact(tokens, threshold, compactionSettings);
      if (!crossed || !shouldCompactNow || !context.compact) return;
      emit("pi/context-compaction-requested", { thresholdTokens: threshold, tokens });
      context.compact();
    });
  },
  "ninide-pi-telemetry-bridge": (_emit, _config, options) => {
    if (!options?.telemetrySink) return () => {};
    return createTelemetryBridgeExtension(options.telemetrySink);
  },
  "ninide-pi-compact-announce": (_emit, _config, _options): ExtensionFactory => (pi) => {
    const api = pi as unknown as {
      on?: (event: string, handler: (payload: unknown) => void) => void;
      sendUserMessage?: (text: string, options?: { source?: string }) => void;
    };
    if (typeof api.on !== "function" || typeof api.sendUserMessage !== "function") return;
    api.on("session_compact", (raw) => {
      const ev = raw as {
        compactionEntry?: { tokensBefore?: number; tokensAfter?: number; summary?: string };
        reason?: "manual" | "threshold" | "overflow";
        willRetry?: boolean;
      };
      const before = ev.compactionEntry?.tokensBefore;
      const after = ev.compactionEntry?.tokensAfter;
      const reason = ev.reason ?? "manual";
      const willRetry = ev.willRetry ?? false;
      const reclaimed =
        typeof before === "number" && typeof after === "number" ? before - after : null;
      const lines: string[] = [];
      lines.push(`[NinIDE] Context compacted (${reason}${willRetry ? ", retrying automatically" : ""})`);
      if (reclaimed !== null && reclaimed > 0) {
        lines.push(`Tokens saved: ${reclaimed} (${before} → ${after})`);
      }
      const summary = ev.compactionEntry?.summary;
      if (typeof summary === "string" && summary.trim()) {
        const oneLine = summary.replace(/\s+/g, " ").trim();
        lines.push(`Summary: ${oneLine.length > 240 ? oneLine.slice(0, 240) + "…" : oneLine}`);
      }
      api.sendUserMessage!(lines.join("\n"), { source: "extension" });
    });
  },
  "ninide-pi-session-metadata": (_emit, _config, _options) => sessionMetadataBridgeFactory,
  "ninide-pi-model-bridge": (_emit, _config, _options) => modelBridgeFactory,
  "ninide-pi-calendar": (_emit, _config, _options) => calendarPiFactory,
  "ninide-memory": (_emit, config, _options) => ninIDEMemory((config as Partial<NinIDEMemoryConfig> | undefined) ?? {}),
  "ninide-web-tools": (_emit, config, _options) => ninIDEWebTools((config as Partial<WebToolsConfig> | undefined) ?? {}),
  "ninide-git-tools": (_emit, config, _options) => ninIDEGitTools((config as Partial<GitToolsConfig> | undefined) ?? {}),
  "ninide-diagnostics-tools": (_emit, config, _options) => ninIDEDiagnosticsTools((config as Partial<DiagnosticsToolsConfig> | undefined) ?? {}),
  "ninide-repomap-tools": (_emit, config, _options) => ninIDERepoMapTools((config as Partial<RepoMapToolsConfig> | undefined) ?? {}),
  ninideFsTools: (_emit, config, _options) => ninIDEFsTools((config as Partial<FsToolsConfig> | undefined) ?? {}),
  ninideAstTools: (_emit, config, _options) => ninIDEAstTools((config as Partial<AstToolsConfig> | undefined) ?? {}),
  ninideGitExt: (_emit, config, _options) => ninIDEGitExt((config as Partial<GitExtConfig> | undefined) ?? {}),
  ninideTermTools: (_emit, config, _options) => ninIDETermTools((config as Partial<TermToolsConfig> | undefined) ?? {}),
  ninideBuildTools: (_emit, config, _options) => ninIDEBuildTools((config as Partial<BuildToolsConfig> | undefined) ?? {}),
  ninideDebugTools: (_emit, config, _options) => ninIDEDebugTools((config as Partial<DebugToolsConfig> | undefined) ?? {}),
  ninideBrowserTools: (_emit, config, _options) => ninIDEBrowserTools((config as Partial<BrowserToolsConfig> | undefined) ?? {}),
  ninideDataTools: (_emit, config, _options) => ninIDEDataTools((config as Partial<DataToolsConfig> | undefined) ?? {}),
  ninideFlowTools: (_emit, config, _options) => ninIDEFlowTools((config as Partial<FlowToolsConfig> | undefined) ?? {}),
  ninideOrchTools: (_emit, config, _options) => ninIDEOrchTools((config as Partial<OrchToolsConfig> | undefined) ?? {}),
  ninideRouter: () => ninIDERouter(),
  ninideContextEngine: (_emit, config, _options) => ninIDEContextEngine((config as Partial<ContextEngineConfig> | undefined) ?? {}),
  ninideGuard: (_emit, config, _options) => ninIDEGuard((config as Partial<GuardConfig> | undefined) ?? {}),
};

export function builtinPiExtensionIds(): string[] {
  return Object.keys(builtinPiExtensionFactories);
}
