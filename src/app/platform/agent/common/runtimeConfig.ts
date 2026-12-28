/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ChatTextSize = "compact" | "default" | "large";
export type NewMessageBehavior = "queue" | "interrupt";
export type QueuedManualBehavior = "interrupt" | "next_turn";
export type AgentRunMode = "ask" | "auto_review" | "full_access";
export type ReadAccessScope = "workspace" | "system" | "prompt";
export type CompactionThreshold = "70" | "80" | "90" | "off";

export type ReviewProviderKind = "github" | "origin" | "graphite";
export type PrLinkDestination = "in_app" | "browser";
export type ReviewApproach = "quick" | "thorough";
export type BrowserAutomationMode = "external" | "off";
export type HttpCompatibilityMode = "http2" | "http1" | "auto";
export type LiveVoiceProvider = "auto" | "gemini" | "openai";

import {
  DEFAULT_COMPUTER_USE_CURSOR_THEME,
  isComputerUseCursorThemeId,
  type ComputerUseCursorThemeId,
} from "./contracts/cursorThemes";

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

  // Worktrees
  maxWorktrees: number;
  maxWorktreeSizeGb: number;
  autoPruneWorktrees: boolean;

  // Source Control & Agent Git
  reviewProvider: ReviewProviderKind;
  prLinkDestination: PrLinkDestination;
  autoReviewOnCommit: boolean;
  reviewIncludeSubmodules: boolean;
  reviewIncludeUntracked: boolean;
  reviewApproach: ReviewApproach;
  commitAttribution: boolean;
  prAttribution: boolean;
  branchPrefix: string;
  protectMainBranch: boolean;
  blockForcePush: boolean;

  // Browser & Network
  browserAutomationMode: BrowserAutomationMode;
  browserProtection: boolean;
  openLocalLinksInBrowser: boolean;
  httpMode: HttpCompatibilityMode;
  proxyUrl: string;

  // Code Intelligence & Context Shield
  tabEnabled: boolean;
  tabDelayMs: number;
  tabModel: string;
  indexForInstantGrep: boolean;
  hierarchicalIgnore: boolean;
  ignoreSymlinks: boolean;
  autoShieldSensitiveFiles: boolean;
  autoRepoMap: boolean;
  customSecretPatterns: string[];

  // Voice & Audio Chimes
  voiceChatEnabled: boolean;
  liveVoiceEnabled: boolean;
  liveVoiceProvider: LiveVoiceProvider;
  voiceName: string;
  voiceSpeed: number;
  voiceLanguage: string;
  voiceMicDeviceId: string;
  voiceSubmitKeywords: string[];
  voiceAutoRead: boolean;
  voiceSkipCodeBlocks: boolean;
  voiceSpeakerButtonEnabled: boolean;
  chimeMuted: boolean;
  chimeVolume: number;
  chimeTaskSent: boolean;
  chimeResultArrives: boolean;
  chimeNeedsDecision: boolean;
  chimeError: boolean;

  // Checkpoints & Post-Edit Self-Verification
  maxCheckpoints: number;
  autoVerifyTypes: boolean;
  autoVerifyTests: boolean;
  autoVerifyLint: boolean;
  verifyMaxRetries: number;

  // Dual-model Architect / Editor Routing
  architectEditorEnabled: boolean;
  editorModelId: string;

  // Post-mutation self-critique UI chip
  criticVerdictChip: boolean;

  // Workspace Privacy Lock
  localOnlyMode: boolean;
  autoRetryOnFailure: boolean;

  // Computer Use Visual Pointer Theme
  computerUseCursorTheme: ComputerUseCursorThemeId;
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

  maxWorktrees: 25,
  maxWorktreeSizeGb: 50,
  autoPruneWorktrees: true,

  reviewProvider: "github",
  prLinkDestination: "in_app",
  autoReviewOnCommit: false,
  reviewIncludeSubmodules: true,
  reviewIncludeUntracked: true,
  reviewApproach: "quick",
  commitAttribution: true,
  prAttribution: true,
  branchPrefix: "app/",
  protectMainBranch: true,
  blockForcePush: true,

  browserAutomationMode: "external",
  browserProtection: false,
  openLocalLinksInBrowser: true,
  httpMode: "http2",
  proxyUrl: "",

  tabEnabled: true,
  tabDelayMs: 120,
  tabModel: "",
  indexForInstantGrep: true,
  hierarchicalIgnore: true,
  ignoreSymlinks: false,
  autoShieldSensitiveFiles: true,
  autoRepoMap: true,
  customSecretPatterns: [],

  voiceChatEnabled: true,
  liveVoiceEnabled: true,
  liveVoiceProvider: "auto",
  voiceName: "",
  voiceSpeed: 1,
  voiceLanguage: "auto",
  voiceMicDeviceId: "default",
  voiceSubmitKeywords: ["submit"],
  voiceAutoRead: false,
  voiceSkipCodeBlocks: true,
  voiceSpeakerButtonEnabled: true,
  chimeMuted: false,
  chimeVolume: 0.6,
  chimeTaskSent: true,
  chimeResultArrives: true,
  chimeNeedsDecision: true,
  chimeError: true,

  maxCheckpoints: 30,
  autoVerifyTypes: false,
  autoVerifyTests: false,
  autoVerifyLint: false,
  verifyMaxRetries: 2,
  architectEditorEnabled: false,
  editorModelId: "",
  criticVerdictChip: true,
  localOnlyMode: false,
  autoRetryOnFailure: true,
  computerUseCursorTheme: DEFAULT_COMPUTER_USE_CURSOR_THEME,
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

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Number(n.toFixed(2))));
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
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
  const reviewProvider =
    input.reviewProvider === "github" || input.reviewProvider === "origin" || input.reviewProvider === "graphite"
      ? input.reviewProvider
      : base.reviewProvider;
  const prLinkDestination =
    input.prLinkDestination === "in_app" || input.prLinkDestination === "browser"
      ? input.prLinkDestination
      : base.prLinkDestination;
  const reviewApproach =
    input.reviewApproach === "quick" || input.reviewApproach === "thorough"
      ? input.reviewApproach
      : base.reviewApproach;
  const browserAutomationMode: BrowserAutomationMode =
    input.browserAutomationMode === "off"
      ? "off"
      : input.browserAutomationMode === "browser_tab" ||
          input.browserAutomationMode === "headless" ||
          input.browserAutomationMode === "external"
        ? "external"
        : base.browserAutomationMode;
  const httpMode =
    input.httpMode === "http2" || input.httpMode === "http1" || input.httpMode === "auto"
      ? input.httpMode
      : base.httpMode;
  const liveVoiceProvider =
    input.liveVoiceProvider === "auto" || input.liveVoiceProvider === "gemini" || input.liveVoiceProvider === "openai"
      ? input.liveVoiceProvider
      : base.liveVoiceProvider;

  return {
    chatTextSize,
    submitWithCtrlEnter: boolOr(input.submitWithCtrlEnter, base.submitWithCtrlEnter),
    newMessageBehavior,
    queuedManualBehavior,
    codeBlockWordWrap: boolOr(input.codeBlockWordWrap, base.codeBlockWordWrap),
    agentAutocomplete: boolOr(input.agentAutocomplete, base.agentAutocomplete),
    autoApproveModeTransitions: boolOr(input.autoApproveModeTransitions, base.autoApproveModeTransitions),
    includeThirdPartyConfigs: boolOr(input.includeThirdPartyConfigs, base.includeThirdPartyConfigs),
    webSearchEnabled: boolOr(input.webSearchEnabled, base.webSearchEnabled),
    autoAcceptWebSearch: boolOr(input.autoAcceptWebSearch, base.autoAcceptWebSearch),
    webFetchEnabled: boolOr(input.webFetchEnabled, base.webFetchEnabled),
    waitForMcpAuth: boolOr(input.waitForMcpAuth, base.waitForMcpAuth),
    runMode,
    readAccess,
    fileDeletionProtection: boolOr(input.fileDeletionProtection, base.fileDeletionProtection),
    externalFileProtection: boolOr(input.externalFileProtection, base.externalFileProtection),
    allowlists: {
      shell: sanitizeStringList(rawAllow.shell, base.allowlists.shell),
      mcp: sanitizeStringList(rawAllow.mcp, base.allowlists.mcp),
      fetch: sanitizeStringList(rawAllow.fetch, base.allowlists.fetch),
      read: sanitizeStringList(rawAllow.read, base.allowlists.read),
    },
    inlineDiffs: boolOr(input.inlineDiffs, base.inlineDiffs),
    autoFormatOnFinish: boolOr(input.autoFormatOnFinish, base.autoFormatOnFinish),
    legacyTerminalTool: boolOr(input.legacyTerminalTool, base.legacyTerminalTool),
    toolbarOnSelection: boolOr(input.toolbarOnSelection, base.toolbarOnSelection),
    themedDiffBackgrounds: boolOr(input.themedDiffBackgrounds, base.themedDiffBackgrounds),
    terminalHint: boolOr(input.terminalHint, base.terminalHint),
    postEditDiagnostics: boolOr(input.postEditDiagnostics, base.postEditDiagnostics),
    loopBreakerEnabled: boolOr(input.loopBreakerEnabled, base.loopBreakerEnabled),
    loopBreakerMaxRepeats: clampInt(input.loopBreakerMaxRepeats, 2, 10, base.loopBreakerMaxRepeats),
    secretScrubberEnabled: boolOr(input.secretScrubberEnabled, base.secretScrubberEnabled),
    preMutationCheckpoints: boolOr(input.preMutationCheckpoints, base.preMutationCheckpoints),
    maxSubagentConcurrency: clampInt(input.maxSubagentConcurrency, 1, 6, base.maxSubagentConcurrency),
    compactionThreshold,

    maxWorktrees: clampInt(input.maxWorktrees, 1, 200, base.maxWorktrees),
    maxWorktreeSizeGb: clampInt(input.maxWorktreeSizeGb, 0, 1000, base.maxWorktreeSizeGb),
    autoPruneWorktrees: boolOr(input.autoPruneWorktrees, base.autoPruneWorktrees),

    reviewProvider,
    prLinkDestination,
    autoReviewOnCommit: boolOr(input.autoReviewOnCommit, base.autoReviewOnCommit),
    reviewIncludeSubmodules: boolOr(input.reviewIncludeSubmodules, base.reviewIncludeSubmodules),
    reviewIncludeUntracked: boolOr(input.reviewIncludeUntracked, base.reviewIncludeUntracked),
    reviewApproach,
    commitAttribution: boolOr(input.commitAttribution, base.commitAttribution),
    prAttribution: boolOr(input.prAttribution, base.prAttribution),
    branchPrefix: typeof input.branchPrefix === "string" ? input.branchPrefix.slice(0, 64) : base.branchPrefix,
    protectMainBranch: boolOr(input.protectMainBranch, base.protectMainBranch),
    blockForcePush: boolOr(input.blockForcePush, base.blockForcePush),

    browserAutomationMode,
    browserProtection: boolOr(input.browserProtection, base.browserProtection),
    openLocalLinksInBrowser: boolOr(input.openLocalLinksInBrowser, base.openLocalLinksInBrowser),
    httpMode,
    proxyUrl: typeof input.proxyUrl === "string" ? input.proxyUrl.trim().slice(0, 512) : base.proxyUrl,

    tabEnabled: boolOr(input.tabEnabled, base.tabEnabled),
    tabDelayMs: clampInt(input.tabDelayMs, 20, 2000, base.tabDelayMs),
    tabModel: typeof input.tabModel === "string" ? input.tabModel.trim().slice(0, 256) : base.tabModel,
    indexForInstantGrep: boolOr(input.indexForInstantGrep, base.indexForInstantGrep),
    hierarchicalIgnore: boolOr(input.hierarchicalIgnore, base.hierarchicalIgnore),
    ignoreSymlinks: boolOr(input.ignoreSymlinks, base.ignoreSymlinks),
    autoShieldSensitiveFiles: boolOr(input.autoShieldSensitiveFiles, base.autoShieldSensitiveFiles),
    autoRepoMap: boolOr(input.autoRepoMap, base.autoRepoMap),
    customSecretPatterns: sanitizeStringList(input.customSecretPatterns, base.customSecretPatterns),

    voiceChatEnabled: boolOr(input.voiceChatEnabled, base.voiceChatEnabled),
    liveVoiceEnabled: boolOr(input.liveVoiceEnabled, base.liveVoiceEnabled),
    liveVoiceProvider,
    voiceName: typeof input.voiceName === "string" ? input.voiceName.slice(0, 128) : base.voiceName,
    voiceSpeed: clampFloat(input.voiceSpeed, 0.5, 2, base.voiceSpeed),
    voiceLanguage: typeof input.voiceLanguage === "string" && input.voiceLanguage.trim() ? input.voiceLanguage.trim() : base.voiceLanguage,
    voiceMicDeviceId: typeof input.voiceMicDeviceId === "string" && input.voiceMicDeviceId.trim() ? input.voiceMicDeviceId.trim() : base.voiceMicDeviceId,
    voiceSubmitKeywords: sanitizeStringList(input.voiceSubmitKeywords, base.voiceSubmitKeywords),
    voiceAutoRead: boolOr(input.voiceAutoRead, base.voiceAutoRead),
    voiceSkipCodeBlocks: boolOr(input.voiceSkipCodeBlocks, base.voiceSkipCodeBlocks),
    voiceSpeakerButtonEnabled: boolOr(input.voiceSpeakerButtonEnabled, base.voiceSpeakerButtonEnabled),
    chimeMuted: boolOr(input.chimeMuted, base.chimeMuted),
    chimeVolume: clampFloat(input.chimeVolume, 0, 1, base.chimeVolume),
    chimeTaskSent: boolOr(input.chimeTaskSent, base.chimeTaskSent),
    chimeResultArrives: boolOr(input.chimeResultArrives, base.chimeResultArrives),
    chimeNeedsDecision: boolOr(input.chimeNeedsDecision, base.chimeNeedsDecision),
    chimeError: boolOr(input.chimeError, base.chimeError),

    maxCheckpoints: clampInt(input.maxCheckpoints, 5, 200, base.maxCheckpoints),
    autoVerifyTypes: boolOr(input.autoVerifyTypes, base.autoVerifyTypes),
    autoVerifyTests: boolOr(input.autoVerifyTests, base.autoVerifyTests),
    autoVerifyLint: boolOr(input.autoVerifyLint, base.autoVerifyLint),
    verifyMaxRetries: clampInt(input.verifyMaxRetries, 0, 5, base.verifyMaxRetries),
    architectEditorEnabled: boolOr(input.architectEditorEnabled, base.architectEditorEnabled),
    editorModelId: typeof input.editorModelId === "string" ? input.editorModelId.trim().slice(0, 256) : base.editorModelId,
    criticVerdictChip: boolOr(input.criticVerdictChip, base.criticVerdictChip),
    localOnlyMode: boolOr(input.localOnlyMode, base.localOnlyMode),
    autoRetryOnFailure: boolOr(input.autoRetryOnFailure, base.autoRetryOnFailure),
    computerUseCursorTheme: isComputerUseCursorThemeId(input.computerUseCursorTheme)
      ? input.computerUseCursorTheme
      : base.computerUseCursorTheme,
  };
}
