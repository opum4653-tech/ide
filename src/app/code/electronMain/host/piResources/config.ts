/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename, extname, isAbsolute, join } from "node:path";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { EmailAnalysisContextCitation } from "@app/capability-email";
import {
  agentRoot,
  assertResourcePath,
  readJson,
  writeJson,
} from "./shared";

export type ThinkingLevelName = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
export type AutoModeStrategy = "balanced" | "cost" | "speed" | "quality";
export type PromptCachingMode = "auto" | "aggressive" | "off";

export interface AgentDefaults {
  defaultModel: string;
  exploreSubagentModel?: string;
  workerSubagentModel?: string;
  browserSubagentModel?: string;
  fastModel?: string;
  defaultThinkingLevel?: ThinkingLevelName;
  autoModeEnabled?: boolean;
  autoModeStrategy?: AutoModeStrategy;
  fallbackModels?: string[];
  promptCachingMode?: PromptCachingMode;
  dailyBudgetUsd?: number;
  monthlyBudgetUsd?: number;
  budgetAutoDowngrade?: boolean;
  defaultPermission: string;
  rememberToolApprovals?: boolean;
  outputStyle?: string;
}

const defaultAgentDefaults: AgentDefaults = {
  defaultModel: "",
  exploreSubagentModel: "",
  workerSubagentModel: "",
  browserSubagentModel: "",
  fastModel: "",
  defaultThinkingLevel: "medium",
  autoModeEnabled: false,
  autoModeStrategy: "balanced",
  fallbackModels: [],
  promptCachingMode: "auto",
  dailyBudgetUsd: 0,
  monthlyBudgetUsd: 0,
  budgetAutoDowngrade: false,
  defaultPermission: "default",
  rememberToolApprovals: true,
};

export interface ExtensionPolicyConfig {
  allowlistPackageNames: string[];
  denylistPackageNames: string[];
}

export function readExtensionPolicyConfigSync(): ExtensionPolicyConfig {
  try {
    const raw = JSON.parse(readFileSync(join(agentRoot(), "app-extension-policy.json"), "utf8")) as Record<string, unknown>;
    const strings = (value: unknown): string[] => Array.isArray(value) ? [...new Set(value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim()))] : [];
    return { allowlistPackageNames: strings(raw.allowlistPackageNames), denylistPackageNames: strings(raw.denylistPackageNames) };
  } catch {
    return { allowlistPackageNames: [], denylistPackageNames: [] };
  }
}

export async function readExtensionPolicyConfig(): Promise<ExtensionPolicyConfig> {
  return readExtensionPolicyConfigSync();
}

export async function writeExtensionPolicyConfig(config: ExtensionPolicyConfig): Promise<ExtensionPolicyConfig> {
  const normalize = (values: unknown): string[] => Array.isArray(values) ? [...new Set(values.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim()))] : [];
  const next = { allowlistPackageNames: normalize(config.allowlistPackageNames), denylistPackageNames: normalize(config.denylistPackageNames) };
  await writeJson(join(agentRoot(), "app-extension-policy.json"), next, 0o600);
  return next;
}

export interface AppPolicyConfig {
  rules: Array<{
    type: string;
    value: unknown;
    priority?: number;
    source?: string;
  }>;
}

export interface AppNotifyChannel {
  id: string;
  label: string;
  kind: "slack-webhook" | "discord-webhook" | "generic-webhook" | "email" | "desktop";
  endpoint?: string;
  enabled: boolean;
}

export interface AppSubagentsConfig {
  maxDepth?: number;
}

export async function readAgentDefaults(): Promise<AgentDefaults> {
  const settings = await readJson<Record<string, unknown>>(join(agentRoot(), "settings.json"), {});
  const ui = (settings.ui && typeof settings.ui === "object" ? settings.ui : {}) as Record<string, unknown>;
  const routing = (settings.modelRouting && typeof settings.modelRouting === "object" ? settings.modelRouting : {}) as Record<string, unknown>;
  const thinking = routing.defaultThinkingLevel;
  const validThinking = thinking === "off" || thinking === "minimal" || thinking === "low" || thinking === "medium" || thinking === "high" || thinking === "xhigh"
    ? thinking
    : defaultAgentDefaults.defaultThinkingLevel;
  const strategy = routing.autoModeStrategy;
  const validStrategy = strategy === "balanced" || strategy === "cost" || strategy === "speed" || strategy === "quality"
    ? strategy
    : defaultAgentDefaults.autoModeStrategy;
  const caching = routing.promptCachingMode;
  const validCaching = caching === "auto" || caching === "aggressive" || caching === "off"
    ? caching
    : defaultAgentDefaults.promptCachingMode;
  const fallbacks = Array.isArray(routing.fallbackModels)
    ? routing.fallbackModels.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  return {
    defaultModel: typeof settings.defaultModel === "string" ? settings.defaultModel : defaultAgentDefaults.defaultModel,
    exploreSubagentModel: typeof routing.exploreSubagentModel === "string" ? routing.exploreSubagentModel : defaultAgentDefaults.exploreSubagentModel,
    workerSubagentModel: typeof routing.workerSubagentModel === "string" ? routing.workerSubagentModel : defaultAgentDefaults.workerSubagentModel,
    browserSubagentModel: typeof routing.browserSubagentModel === "string" ? routing.browserSubagentModel : defaultAgentDefaults.browserSubagentModel,
    fastModel: typeof routing.fastModel === "string" ? routing.fastModel : defaultAgentDefaults.fastModel,
    defaultThinkingLevel: validThinking,
    autoModeEnabled: typeof routing.autoModeEnabled === "boolean" ? routing.autoModeEnabled : defaultAgentDefaults.autoModeEnabled,
    autoModeStrategy: validStrategy,
    fallbackModels: fallbacks,
    promptCachingMode: validCaching,
    dailyBudgetUsd: typeof routing.dailyBudgetUsd === "number" && Number.isFinite(routing.dailyBudgetUsd) ? routing.dailyBudgetUsd : 0,
    monthlyBudgetUsd: typeof routing.monthlyBudgetUsd === "number" && Number.isFinite(routing.monthlyBudgetUsd) ? routing.monthlyBudgetUsd : 0,
    budgetAutoDowngrade: typeof routing.budgetAutoDowngrade === "boolean" ? routing.budgetAutoDowngrade : false,
    defaultPermission: typeof ui.default_selected_permission === "string" ? ui.default_selected_permission : defaultAgentDefaults.defaultPermission,
    rememberToolApprovals: typeof ui.remember_tool_approvals === "boolean" ? ui.remember_tool_approvals : defaultAgentDefaults.rememberToolApprovals,
    ...(typeof settings.outputStyle === "string" && settings.outputStyle.trim() ? { outputStyle: settings.outputStyle.trim() } : {}),
  };
}

export async function writeAgentDefaults(value: Partial<AgentDefaults>): Promise<AgentDefaults> {
  const file = join(agentRoot(), "settings.json");
  const settings = await readJson<Record<string, unknown>>(file, {});
  const current = await readAgentDefaults();
  const next = { ...current, ...value };
  settings.defaultModel = next.defaultModel;
  settings.modelRouting = {
    exploreSubagentModel: next.exploreSubagentModel ?? "",
    workerSubagentModel: next.workerSubagentModel ?? "",
    browserSubagentModel: next.browserSubagentModel ?? "",
    fastModel: next.fastModel ?? "",
    defaultThinkingLevel: next.defaultThinkingLevel ?? "medium",
    autoModeEnabled: next.autoModeEnabled ?? false,
    autoModeStrategy: next.autoModeStrategy ?? "balanced",
    fallbackModels: Array.isArray(next.fallbackModels) ? next.fallbackModels : [],
    promptCachingMode: next.promptCachingMode ?? "auto",
    dailyBudgetUsd: next.dailyBudgetUsd ?? 0,
    monthlyBudgetUsd: next.monthlyBudgetUsd ?? 0,
    budgetAutoDowngrade: next.budgetAutoDowngrade ?? false,
  };
  settings.ui = {
    ...(settings.ui && typeof settings.ui === "object" ? settings.ui : {}),
    default_selected_permission: next.defaultPermission,
    remember_tool_approvals: next.rememberToolApprovals,
  };
  if (typeof next.outputStyle === "string" && next.outputStyle.trim()) settings.outputStyle = next.outputStyle.trim();
  await writeJson(file, settings);
  return next;
}

export async function readSubagentsConfig(): Promise<AppSubagentsConfig | null> {
  return readJson<AppSubagentsConfig | null>(join(agentRoot(), "app-subagents.json"), null);
}

export async function writeSubagentsConfig(config: AppSubagentsConfig): Promise<AppSubagentsConfig> {
  await writeJson(join(agentRoot(), "app-subagents.json"), config, 0o600);
  return config;
}

export async function readPolicyConfig(): Promise<AppPolicyConfig> {
  return readJson<AppPolicyConfig>(join(agentRoot(), "app-policy.json"), { rules: [] });
}

export async function writePolicyConfig(config: AppPolicyConfig): Promise<AppPolicyConfig> {
  await writeJson(join(agentRoot(), "app-policy.json"), config, 0o600);
  return config;
}

export async function readNotifyChannels(): Promise<AppNotifyChannel[]> {
  return readJson<AppNotifyChannel[]>(join(agentRoot(), "app-notify-channels.json"), []);
}

export async function writeNotifyChannels(channels: AppNotifyChannel[]): Promise<AppNotifyChannel[]> {
  await writeJson(join(agentRoot(), "app-notify-channels.json"), channels, 0o600);
  return channels;
}

export async function readKnowledgeSources(): Promise<string[]> {
  return readJson<string[]>(join(agentRoot(), "app-knowledge-sources.json"), []);
}

export async function writeKnowledgeSources(sources: string[]): Promise<string[]> {
  await writeJson(join(agentRoot(), "app-knowledge-sources.json"), sources, 0o600);
  return sources;
}

export async function validateKnowledgeContextCitation(input: {
  sourceId: string;
  sourcePath?: string;
  quote?: string;
}): Promise<EmailAnalysisContextCitation> {

  const { extractOfficeText, isAnyKnowledgeFile, isOfficeFile } = await import("@app/files-kb");
  const configuredRoots = (await readKnowledgeSources()).filter((root): root is string => typeof root === "string" && isAbsolute(root));
  const requestedPath = input.sourcePath?.trim() || input.sourceId.trim();
  if (!requestedPath || !isAbsolute(requestedPath)) throw new Error("Knowledge base reference must point to an absolute path under an authorized root directory");
  const safePath = await assertResourcePath(requestedPath, configuredRoots);
  if (!isAnyKnowledgeFile(basename(safePath))) throw new Error("Unsupported knowledge base reference file type");
  const bytes = isOfficeFile(safePath) ? await readFile(safePath) : undefined;
  const text = bytes ? extractOfficeText(bytes, safePath) : await readFile(safePath, "utf8");
  if (text === null || text === undefined) throw new Error("Unable to read knowledge base reference file");
  if (input.quote?.trim()) {
    const normalizedText = text.replace(/\s+/g, " ").trim().toLocaleLowerCase();
    const normalizedQuote = input.quote.replace(/\s+/g, " ").trim().toLocaleLowerCase();
    if (!normalizedQuote || !normalizedText.includes(normalizedQuote)) throw new Error("Knowledge base excerpt does not match the actual file content");
  }
  return {
    sourceId: safePath,
    sourceTitle: basename(safePath, extname(safePath)),
    sourcePath: safePath,
    ...(input.quote?.trim() ? { quote: input.quote.slice(0, 1000) } : {}),
  };
}

export async function readStorageSources(): Promise<string[]> {
  return readJson<string[]>(join(agentRoot(), "app-storage-sources.json"), []);
}

export async function writeStorageSources(sources: string[]): Promise<string[]> {
  await writeJson(join(agentRoot(), "app-storage-sources.json"), sources, 0o600);
  return sources;
}
