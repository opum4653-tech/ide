/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { product } from "@app/product";
import { agentPermissionBridge } from "../permissions/agentPermissionBridge";
import { getAgentRuntimeConfig } from "../agent/agentRuntimeConfig";
import { normalizeAgentMode } from "../tools/router/catalog";
import {
  buildDynamicEnvBlock,
  buildStaticEnvBlock,
  buildTurnEnvDeltaBlock,
  getActiveEditorContext,
} from "./envSnapshot";
import { buildIntentGuidanceSection } from "./intentPrompts";
import { buildAgentBrainSections } from "./modelPrompts";
import { loadWorkspaceRules } from "./rulesLoader";
import { formatWorkingMemoryBlock, getWorkingMemorySnapshot } from "./sessionTracker";
import { formatScopedMemoryDirectoryHint } from "../memory/scopedMemory";
import { budgetPromptSections, type PrioritizedPromptSection } from "./promptBudget";

export const DEFAULT_MAX_SYSTEM_PROMPT_TOKENS = 24_000;
export const DEFAULT_MAX_TURN_CONTEXT_TOKENS = 6_000;

export function buildIdeIdentityPrompt(baseCwd: string): string {
  return `You are ${product.nameShort}, an AI coding assistant in ${baseCwd}.`;
}

export interface AgentPromptOptions {
  baseSystemPrompt?: string;
  baseCwd: string;
  promptText?: string;
  mode?: unknown;
  model?: { id?: string; provider?: string; reasoning?: boolean };
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  activeTools?: readonly string[];
  sessionId?: string;
  maxSystemTokens?: number;
  maxTurnTokens?: number;
}

/**
 * Separates the prompt into a cache-stable static system prefix (preserving provider KV caches
 * across turns, aligned with OpenCode) and a per-turn volatile context message injected at the tail.
 */
export async function buildSplitAgentPromptParts(opts: AgentPromptOptions): Promise<{
  systemPrompt: string;
  turnContext: string;
}> {
  const mode = normalizeAgentMode(opts.mode);
  const runtimeCfg = getAgentRuntimeConfig();
  const brainSections = buildAgentBrainSections({
    mode,
    modelId: opts.model?.id,
    providerId: opts.model?.provider,
    activeTools: opts.activeTools,
    cwd: opts.baseCwd,
    thinkingLevel: opts.thinkingLevel,
    modelSupportsReasoning: opts.model?.reasoning,
    architectEditorEnabled: runtimeCfg.architectEditorEnabled,
    editorModelId: runtimeCfg.editorModelId,
  });

  const [rules, staticEnvBlock, scopedMemoriesBlock, turnEnvDelta] = await Promise.all([
    loadWorkspaceRules(opts.baseCwd, []).catch(() => []),
    buildStaticEnvBlock(opts.baseCwd).catch(() => ""),
    formatScopedMemoryDirectoryHint(opts.baseCwd, opts.sessionId).catch(() => ""),
    buildTurnEnvDeltaBlock(opts.baseCwd).catch(() => ""),
  ]);

  const rulesBlock = rules.length > 0
    ? [
        "<workspaceRules>",
        ...rules.map((doc) => `## ${doc.source}\n${doc.body}`),
        "</workspaceRules>",
      ].join("\n\n")
    : "";

  const editor = getActiveEditorContext();
  const editedFiles = getWorkingMemorySnapshot(opts.baseCwd).editedFiles;
  const activeFiles = [...new Set([...(editor.activeFile ? [editor.activeFile] : []), ...editedFiles])];
  const scopedRules =
    activeFiles.length > 0 || (opts.promptText && opts.promptText.trim().length > 0)
      ? await loadWorkspaceRules(opts.baseCwd, activeFiles, opts.promptText).catch(() => [])
      : [];
  const rootPaths = new Set(rules.map((r) => r.source));
  const extraRules = scopedRules.filter((r) => !rootPaths.has(r.source));
  const extraRulesBlock = extraRules.length > 0
    ? [
        "<scopedWorkspaceRules>",
        ...extraRules.map((doc) => `## ${doc.source}\n${doc.body}`),
        "</scopedWorkspaceRules>",
      ].join("\n\n")
    : "";

  const memoryBlock = formatWorkingMemoryBlock(opts.baseCwd);
  const intentBlock = opts.promptText ? buildIntentGuidanceSection(opts.promptText) : "";

  const systemBudget = budgetPromptSections(
    [
      {
        id: "identity",
        content: opts.baseSystemPrompt?.trim() || buildIdeIdentityPrompt(opts.baseCwd),
        priority: 100,
        required: true,
      },
      ...brainSections.map((content, idx): PrioritizedPromptSection => ({
        id: `brain-${idx}`,
        content,
        priority: 95 - idx,
        required: true,
      })),
      { id: "workspaceRules", content: rulesBlock, priority: 85 },
      { id: "staticEnv", content: staticEnvBlock, priority: 75 },
      { id: "scopedMemories", content: scopedMemoriesBlock, priority: 55 },
    ],
    opts.maxSystemTokens ?? DEFAULT_MAX_SYSTEM_PROMPT_TOKENS,
  );

  const turnBudget = budgetPromptSections(
    [
      { id: "intentGuidance", content: intentBlock, priority: 90, required: Boolean(intentBlock) },
      { id: "turnEnvDelta", content: turnEnvDelta, priority: 80 },
      { id: "extraWorkspaceRules", content: extraRulesBlock, priority: 65 },
      { id: "workingMemory", content: memoryBlock, priority: 45 },
    ],
    opts.maxTurnTokens ?? DEFAULT_MAX_TURN_CONTEXT_TOKENS,
  );

  return {
    systemPrompt: systemBudget.sections.join("\n\n"),
    turnContext: turnBudget.sections.join("\n\n"),
  };
}

export async function buildComposedAgentSystemPrompt(opts: AgentPromptOptions): Promise<string> {
  const mode = normalizeAgentMode(opts.mode);
  const runtimeCfg = getAgentRuntimeConfig();
  const brainSections = buildAgentBrainSections({
    mode,
    modelId: opts.model?.id,
    providerId: opts.model?.provider,
    activeTools: opts.activeTools,
    cwd: opts.baseCwd,
    thinkingLevel: opts.thinkingLevel,
    modelSupportsReasoning: opts.model?.reasoning,
    architectEditorEnabled: runtimeCfg.architectEditorEnabled,
    editorModelId: runtimeCfg.editorModelId,
  });

  const editor = getActiveEditorContext();
  const editedFiles = getWorkingMemorySnapshot(opts.baseCwd).editedFiles;
  const activeFiles = [...new Set([...(editor.activeFile ? [editor.activeFile] : []), ...editedFiles])];
  const [rules, envBlock, scopedMemoriesBlock] = await Promise.all([
    loadWorkspaceRules(opts.baseCwd, activeFiles, opts.promptText).catch(() => []),
    buildDynamicEnvBlock(opts.baseCwd).catch(() => ""),
    formatScopedMemoryDirectoryHint(opts.baseCwd, opts.sessionId).catch(() => ""),
  ]);

  const rulesBlock = rules.length > 0
    ? [
        "<workspaceRules>",
        ...rules.map((doc) => `## ${doc.source}\n${doc.body}`),
        "</workspaceRules>",
      ].join("\n\n")
    : "";

  const memoryBlock = formatWorkingMemoryBlock(opts.baseCwd);
  const intentBlock = opts.promptText ? buildIntentGuidanceSection(opts.promptText) : "";

  const parts = [
    opts.baseSystemPrompt?.trim() || buildIdeIdentityPrompt(opts.baseCwd),
    ...brainSections,
    rulesBlock,
    envBlock,
    scopedMemoriesBlock,
    memoryBlock,
    intentBlock,
  ].filter((part) => typeof part === "string" && part.trim().length > 0);

  return parts.join("\n\n");
}

export function registerPromptBuilder(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  const api = ninsorAgent as unknown as {
    getActiveTools?: () => string[];
    getThinkingLevel?: () => "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
    on: ExtensionAPI["on"];
  };
  ninsorAgent.on("before_agent_start", async (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const rawMode = await Promise.resolve(agentPermissionBridge.readMode()).catch(() => "agent");
    const ctxTyped = ctx as {
      model?: { id?: string; provider?: string; reasoning?: boolean };
      getThinkingLevel?: () => "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
      sessionManager?: { getSessionId?: () => string };
    } | undefined;
    const promptText =
      "prompt" in event && typeof event.prompt === "string" ? event.prompt : undefined;
    const { systemPrompt, turnContext } = await buildSplitAgentPromptParts({
      baseSystemPrompt: event.systemPrompt,
      baseCwd: activeCwd,
      promptText,
      mode: rawMode,
      model: ctxTyped?.model,
      thinkingLevel: ctxTyped?.getThinkingLevel?.() ?? api.getThinkingLevel?.(),
      activeTools: api.getActiveTools?.(),
      sessionId: ctxTyped?.sessionManager?.getSessionId?.(),
    });
    if (turnContext) {
      return {
        systemPrompt,
        message: {
          customType: "app-turn-context",
          content: turnContext,
          display: false,
        },
      };
    }
    return { systemPrompt };
  });
}
