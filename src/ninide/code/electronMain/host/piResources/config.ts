/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename, extname, isAbsolute, join } from "node:path";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { EmailAnalysisContextCitation } from "@ninide/capability-email";
import {
  agentRoot,
  assertResourcePath,
  readJson,
  writeJson,
} from "./shared";

export interface AgentDefaults {
  defaultModel: string;
  defaultPermission: string;
  rememberToolApprovals?: boolean;
}

const defaultAgentDefaults: AgentDefaults = {
  defaultModel: "",
  defaultPermission: "default",
  rememberToolApprovals: true,
};

export interface ExtensionPolicyConfig {
  allowlistPackageNames: string[];
  denylistPackageNames: string[];
}

export function readExtensionPolicyConfigSync(): ExtensionPolicyConfig {
  try {
    const raw = JSON.parse(readFileSync(join(agentRoot(), "ninide-extension-policy.json"), "utf8")) as Record<string, unknown>;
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
  await writeJson(join(agentRoot(), "ninide-extension-policy.json"), next, 0o600);
  return next;
}

export interface NinIDEPolicyConfig {
  rules: Array<{
    type: string;
    value: unknown;
    priority?: number;
    source?: string;
  }>;
}

export interface NinIDENotifyChannel {
  id: string;
  label: string;
  kind: "slack-webhook" | "discord-webhook" | "generic-webhook" | "email" | "desktop";
  endpoint?: string;
  enabled: boolean;
}

export interface NinIDESubagentsConfig {
  maxDepth?: number;
}

export async function readAgentDefaults(): Promise<AgentDefaults> {
  const settings = await readJson<Record<string, unknown>>(join(agentRoot(), "settings.json"), {});
  const ui = (settings.ui && typeof settings.ui === "object" ? settings.ui : {}) as Record<string, unknown>;
  return {
    defaultModel: typeof settings.defaultModel === "string" ? settings.defaultModel : defaultAgentDefaults.defaultModel,
    defaultPermission: typeof ui.default_selected_permission === "string" ? ui.default_selected_permission : defaultAgentDefaults.defaultPermission,
    rememberToolApprovals: typeof ui.remember_tool_approvals === "boolean" ? ui.remember_tool_approvals : defaultAgentDefaults.rememberToolApprovals,
  };
}

export async function writeAgentDefaults(value: Partial<AgentDefaults>): Promise<AgentDefaults> {
  const file = join(agentRoot(), "settings.json");
  const settings = await readJson<Record<string, unknown>>(file, {});
  const current = await readAgentDefaults();
  const next = { ...current, ...value };
  settings.defaultModel = next.defaultModel;
  settings.ui = {
    ...(settings.ui && typeof settings.ui === "object" ? settings.ui : {}),
    default_selected_permission: next.defaultPermission,
    remember_tool_approvals: next.rememberToolApprovals,
  };
  await writeJson(file, settings);
  return next;
}

export async function readSubagentsConfig(): Promise<NinIDESubagentsConfig | null> {
  return readJson<NinIDESubagentsConfig | null>(join(agentRoot(), "ninide-subagents.json"), null);
}

export async function writeSubagentsConfig(config: NinIDESubagentsConfig): Promise<NinIDESubagentsConfig> {
  await writeJson(join(agentRoot(), "ninide-subagents.json"), config, 0o600);
  return config;
}

export async function readPolicyConfig(): Promise<NinIDEPolicyConfig> {
  return readJson<NinIDEPolicyConfig>(join(agentRoot(), "ninide-policy.json"), { rules: [] });
}

export async function writePolicyConfig(config: NinIDEPolicyConfig): Promise<NinIDEPolicyConfig> {
  await writeJson(join(agentRoot(), "ninide-policy.json"), config, 0o600);
  return config;
}

export async function readNotifyChannels(): Promise<NinIDENotifyChannel[]> {
  return readJson<NinIDENotifyChannel[]>(join(agentRoot(), "ninide-notify-channels.json"), []);
}

export async function writeNotifyChannels(channels: NinIDENotifyChannel[]): Promise<NinIDENotifyChannel[]> {
  await writeJson(join(agentRoot(), "ninide-notify-channels.json"), channels, 0o600);
  return channels;
}

export async function readKnowledgeSources(): Promise<string[]> {
  return readJson<string[]>(join(agentRoot(), "ninide-knowledge-sources.json"), []);
}

export async function writeKnowledgeSources(sources: string[]): Promise<string[]> {
  await writeJson(join(agentRoot(), "ninide-knowledge-sources.json"), sources, 0o600);
  return sources;
}

export async function validateKnowledgeContextCitation(input: {
  sourceId: string;
  sourcePath?: string;
  quote?: string;
}): Promise<EmailAnalysisContextCitation> {

  const { extractOfficeText, isAnyKnowledgeFile, isOfficeFile } = await import("@ninide/files-kb");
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
  return readJson<string[]>(join(agentRoot(), "ninide-storage-sources.json"), []);
}

export async function writeStorageSources(sources: string[]): Promise<string[]> {
  await writeJson(join(agentRoot(), "ninide-storage-sources.json"), sources, 0o600);
  return sources;
}
