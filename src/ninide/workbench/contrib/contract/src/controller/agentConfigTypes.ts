/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ChatTextSize = "compact" | "default" | "large";
export type NewMessageBehavior = "queue" | "interrupt";
export type QueuedManualBehavior = "interrupt" | "next_turn";
export type AgentRunMode = "ask" | "auto_review" | "full_access";
export type ReadAccessScope = "workspace" | "system" | "prompt";
export type CompactionThreshold = "70" | "80" | "90" | "off";

export interface AgentAllowlists {
  shell: string[];
  mcp: string[];
  fetch: string[];
  read: string[];
}

export interface AgentRuntimeConfig {
  chatTextSize: ChatTextSize;
  submitWithCtrlEnter: boolean;
  newMessageBehavior: NewMessageBehavior;
  queuedManualBehavior: QueuedManualBehavior;
  codeBlockWordWrap: boolean;
  agentAutocomplete: boolean;
  autoApproveModeTransitions: boolean;
  includeThirdPartyConfigs: boolean;
  webSearchEnabled: boolean;
  autoAcceptWebSearch: boolean;
  webFetchEnabled: boolean;
  waitForMcpAuth: boolean;
  runMode: AgentRunMode;
  readAccess: ReadAccessScope;
  fileDeletionProtection: boolean;
  externalFileProtection: boolean;
  allowlists: AgentAllowlists;
  inlineDiffs: boolean;
  autoFormatOnFinish: boolean;
  legacyTerminalTool: boolean;
  toolbarOnSelection: boolean;
  themedDiffBackgrounds: boolean;
  terminalHint: boolean;
  postEditDiagnostics: boolean;
  loopBreakerEnabled: boolean;
  loopBreakerMaxRepeats: number;
  secretScrubberEnabled: boolean;
  preMutationCheckpoints: boolean;
  maxSubagentConcurrency: number;
  compactionThreshold: CompactionThreshold;
}

export type AgentRuntimeConfigPatch = Partial<Omit<AgentRuntimeConfig, "allowlists">> & {
  allowlists?: Partial<AgentAllowlists>;
};

export const DEFAULT_AGENT_RUNTIME_CONFIG: AgentRuntimeConfig = {
  chatTextSize: "default",
  submitWithCtrlEnter: false,
  newMessageBehavior: "queue",
  queuedManualBehavior: "interrupt",
  codeBlockWordWrap: false,
  agentAutocomplete: true,
  autoApproveModeTransitions: false,
  includeThirdPartyConfigs: true,
  webSearchEnabled: true,
  autoAcceptWebSearch: false,
  webFetchEnabled: true,
  waitForMcpAuth: true,
  runMode: "auto_review",
  readAccess: "system",
  fileDeletionProtection: false,
  externalFileProtection: true,
  allowlists: { shell: [], mcp: [], fetch: [], read: [] },
  inlineDiffs: false,
  autoFormatOnFinish: false,
  legacyTerminalTool: false,
  toolbarOnSelection: true,
  themedDiffBackgrounds: true,
  terminalHint: false,
  postEditDiagnostics: true,
  loopBreakerEnabled: true,
  loopBreakerMaxRepeats: 3,
  secretScrubberEnabled: true,
  preMutationCheckpoints: true,
  maxSubagentConcurrency: 3,
  compactionThreshold: "80",
};

function sanitizeStringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeAgentRuntimeConfig(
  raw: unknown,
  base: AgentRuntimeConfig = DEFAULT_AGENT_RUNTIME_CONFIG,
): AgentRuntimeConfig {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawAllow = (input.allowlists && typeof input.allowlists === "object"
    ? input.allowlists
    : {}) as Record<string, unknown>;

  const chatTextSize =
    input.chatTextSize === "compact" || input.chatTextSize === "large" || input.chatTextSize === "default"
      ? input.chatTextSize
      : base.chatTextSize;
  const newMessageBehavior =
    input.newMessageBehavior === "interrupt" || input.newMessageBehavior === "queue"
      ? input.newMessageBehavior
      : base.newMessageBehavior;
  const queuedManualBehavior =
    input.queuedManualBehavior === "next_turn" || input.queuedManualBehavior === "interrupt"
      ? input.queuedManualBehavior
      : base.queuedManualBehavior;
  const runMode =
    input.runMode === "ask" || input.runMode === "auto_review" || input.runMode === "full_access"
      ? input.runMode
      : base.runMode;
  const readAccess =
    input.readAccess === "workspace" || input.readAccess === "system" || input.readAccess === "prompt"
      ? input.readAccess
      : base.readAccess;
  const compactionThreshold =
    input.compactionThreshold === "70" ||
    input.compactionThreshold === "80" ||
    input.compactionThreshold === "90" ||
    input.compactionThreshold === "off"
      ? input.compactionThreshold
      : base.compactionThreshold;

  return {
    chatTextSize,
    submitWithCtrlEnter: typeof input.submitWithCtrlEnter === "boolean" ? input.submitWithCtrlEnter : base.submitWithCtrlEnter,
    newMessageBehavior,
    queuedManualBehavior,
    codeBlockWordWrap: typeof input.codeBlockWordWrap === "boolean" ? input.codeBlockWordWrap : base.codeBlockWordWrap,
    agentAutocomplete: typeof input.agentAutocomplete === "boolean" ? input.agentAutocomplete : base.agentAutocomplete,
    autoApproveModeTransitions: typeof input.autoApproveModeTransitions === "boolean" ? input.autoApproveModeTransitions : base.autoApproveModeTransitions,
    includeThirdPartyConfigs: typeof input.includeThirdPartyConfigs === "boolean" ? input.includeThirdPartyConfigs : base.includeThirdPartyConfigs,
    webSearchEnabled: typeof input.webSearchEnabled === "boolean" ? input.webSearchEnabled : base.webSearchEnabled,
    autoAcceptWebSearch: typeof input.autoAcceptWebSearch === "boolean" ? input.autoAcceptWebSearch : base.autoAcceptWebSearch,
    webFetchEnabled: typeof input.webFetchEnabled === "boolean" ? input.webFetchEnabled : base.webFetchEnabled,
    waitForMcpAuth: typeof input.waitForMcpAuth === "boolean" ? input.waitForMcpAuth : base.waitForMcpAuth,
    runMode,
    readAccess,
    fileDeletionProtection: typeof input.fileDeletionProtection === "boolean" ? input.fileDeletionProtection : base.fileDeletionProtection,
    externalFileProtection: typeof input.externalFileProtection === "boolean" ? input.externalFileProtection : base.externalFileProtection,
    allowlists: {
      shell: sanitizeStringList(rawAllow.shell, base.allowlists.shell),
      mcp: sanitizeStringList(rawAllow.mcp, base.allowlists.mcp),
      fetch: sanitizeStringList(rawAllow.fetch, base.allowlists.fetch),
      read: sanitizeStringList(rawAllow.read, base.allowlists.read),
    },
    inlineDiffs: typeof input.inlineDiffs === "boolean" ? input.inlineDiffs : base.inlineDiffs,
    autoFormatOnFinish: typeof input.autoFormatOnFinish === "boolean" ? input.autoFormatOnFinish : base.autoFormatOnFinish,
    legacyTerminalTool: typeof input.legacyTerminalTool === "boolean" ? input.legacyTerminalTool : base.legacyTerminalTool,
    toolbarOnSelection: typeof input.toolbarOnSelection === "boolean" ? input.toolbarOnSelection : base.toolbarOnSelection,
    themedDiffBackgrounds: typeof input.themedDiffBackgrounds === "boolean" ? input.themedDiffBackgrounds : base.themedDiffBackgrounds,
    terminalHint: typeof input.terminalHint === "boolean" ? input.terminalHint : base.terminalHint,
    postEditDiagnostics: typeof input.postEditDiagnostics === "boolean" ? input.postEditDiagnostics : base.postEditDiagnostics,
    loopBreakerEnabled: typeof input.loopBreakerEnabled === "boolean" ? input.loopBreakerEnabled : base.loopBreakerEnabled,
    loopBreakerMaxRepeats: clampInt(input.loopBreakerMaxRepeats, 2, 10, base.loopBreakerMaxRepeats),
    secretScrubberEnabled: typeof input.secretScrubberEnabled === "boolean" ? input.secretScrubberEnabled : base.secretScrubberEnabled,
    preMutationCheckpoints: typeof input.preMutationCheckpoints === "boolean" ? input.preMutationCheckpoints : base.preMutationCheckpoints,
    maxSubagentConcurrency: clampInt(input.maxSubagentConcurrency, 1, 6, base.maxSubagentConcurrency),
    compactionThreshold,
  };
}
