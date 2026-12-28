/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { agentTemplate, deleteAgent, getAgent, listAgents, readAgentDefaults, saveAgent, writeAgentDefaults } from "../../../../platform/agent/node/extensions/extensionResources";
import type { AgentDefaults } from "../../../../platform/agent/node/extensions/extensionResources";
import { emitRendererEvent } from "./agentHostProxy";
import {
  absolutePath,
  enumValue,
  optionalCwd,
  optionalFiniteNumber,
  optionalStringArray,
  recordValue,
  requiredBoolean,
  requiredString,
  stringValue,
} from "../validation";

export function registerAgentsIpc(): void {
  ipcMain.handle("agents_list", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "agents list payload");
    return listAgents(optionalCwd(input));
  });
  ipcMain.handle("agents_get", async (_e, args: { path: string; cwd?: string | null }) => {
    const input = recordValue(args, "agent get payload");
    return getAgent(
      requiredString(input.path, "agent path"),
      input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd"),
    );
  });
  ipcMain.handle("agents_save", async (_e, args: { name: string; raw: string; cwd?: string | null }) => {
    const input = recordValue(args, "agent save payload");
    return saveAgent(
      requiredString(input.name, "agent name"),
      requiredString(input.raw, "agent content"),
      input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd"),
    );
  });
  ipcMain.handle("agents_delete", async (_e, args: { path: string; cwd?: string | null }) => {
    const input = recordValue(args, "agent delete payload");
    return deleteAgent(
      requiredString(input.path, "agent path"),
      input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd"),
    );
  });
  ipcMain.handle("agents_template", async (_e, args: { name: string; description: string; systemPrompt: string }) => {
    const input = recordValue(args, "agent template payload");
    return agentTemplate(
      requiredString(input.name, "agent name"),
      requiredString(input.description, "agent description"),
      requiredString(input.systemPrompt, "agent prompt"),
    );
  });
  ipcMain.handle("agents_defaults_get", async () => readAgentDefaults());
  ipcMain.handle("agents_defaults_save", async (_e, args: unknown) => {
    const input = recordValue(args, "agents defaults payload");
    const defaults = input.defaults === undefined ? {} : recordValue(input.defaults, "defaults");
    const patch: Partial<AgentDefaults> = {};
    if (defaults.defaultModel !== undefined) patch.defaultModel = stringValue(defaults.defaultModel, "defaultModel");
    if (defaults.exploreSubagentModel !== undefined) patch.exploreSubagentModel = stringValue(defaults.exploreSubagentModel, "exploreSubagentModel");
    if (defaults.workerSubagentModel !== undefined) patch.workerSubagentModel = stringValue(defaults.workerSubagentModel, "workerSubagentModel");
    if (defaults.browserSubagentModel !== undefined) patch.browserSubagentModel = stringValue(defaults.browserSubagentModel, "browserSubagentModel");
    if (defaults.fastModel !== undefined) patch.fastModel = stringValue(defaults.fastModel, "fastModel");
    if (defaults.defaultThinkingLevel !== undefined) {
      patch.defaultThinkingLevel = enumValue(defaults.defaultThinkingLevel, "defaultThinkingLevel", ["off", "minimal", "low", "medium", "high", "xhigh"] as const);
    }
    if (defaults.autoModeEnabled !== undefined) patch.autoModeEnabled = requiredBoolean(defaults.autoModeEnabled, "autoModeEnabled");
    if (defaults.autoModeStrategy !== undefined) {
      patch.autoModeStrategy = enumValue(defaults.autoModeStrategy, "autoModeStrategy", ["balanced", "cost", "speed", "quality"] as const);
    }
    if (defaults.fallbackModels !== undefined) {
      patch.fallbackModels = optionalStringArray(defaults.fallbackModels, "fallbackModels") ?? [];
    }
    if (defaults.promptCachingMode !== undefined) {
      patch.promptCachingMode = enumValue(defaults.promptCachingMode, "promptCachingMode", ["auto", "aggressive", "off"] as const);
    }
    if (defaults.dailyBudgetUsd !== undefined) patch.dailyBudgetUsd = optionalFiniteNumber(defaults.dailyBudgetUsd, "dailyBudgetUsd", 0, 0, 100_000);
    if (defaults.monthlyBudgetUsd !== undefined) patch.monthlyBudgetUsd = optionalFiniteNumber(defaults.monthlyBudgetUsd, "monthlyBudgetUsd", 0, 0, 1_000_000);
    if (defaults.budgetAutoDowngrade !== undefined) patch.budgetAutoDowngrade = requiredBoolean(defaults.budgetAutoDowngrade, "budgetAutoDowngrade");
    if (defaults.defaultPermission !== undefined) patch.defaultPermission = stringValue(defaults.defaultPermission, "defaultPermission");
    if (defaults.rememberToolApprovals !== undefined) patch.rememberToolApprovals = requiredBoolean(defaults.rememberToolApprovals, "rememberToolApprovals");
    if (defaults.outputStyle !== undefined) patch.outputStyle = stringValue(defaults.outputStyle, "outputStyle");
    const saved = await writeAgentDefaults(patch);
    emitRendererEvent("app://defaults-changed", saved);
    return saved;
  });
}
