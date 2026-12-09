/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { product } from "@app/product";
import { agentPermissionBridge } from "../../bridges/agentPermissionBridge";
import { getAgentRuntimeConfig } from "../mainAgent/core/agentRuntimeConfig";
import { normalizeAgentMode } from "../tools/router/catalog";
import { buildDynamicEnvBlock, getActiveEditorContext } from "./envSnapshot";
import { buildIntentGuidanceSection } from "./intentPrompts";
import { buildAgentBrainSections } from "./modelPrompts";
import { loadWorkspaceRules } from "./rulesLoader";
import { formatWorkingMemoryBlock, getWorkingMemorySnapshot } from "./sessionTracker";
import { formatScopedMemoryDirectoryHint } from "../../../memory/scopedMemory";

export function buildIdeIdentityPrompt(baseCwd: string): string {
  return `You are ${product.nameShort}, an AI coding assistant in ${baseCwd}.`;
}

export async function buildComposedAgentSystemPrompt(opts: {
  baseSystemPrompt?: string;
  baseCwd: string;
  promptText?: string;
  mode?: unknown;
  model?: { id?: string; provider?: string; reasoning?: boolean };
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  activeTools?: readonly string[];
  sessionId?: string;
}): Promise<string> {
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
    loadWorkspaceRules(opts.baseCwd, activeFiles).catch(() => []),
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

export function registerPromptBuilder(pi: ExtensionAPI, baseCwd: string): void {
  const api = pi as unknown as {
    getActiveTools?: () => string[];
    getThinkingLevel?: () => "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
    on: ExtensionAPI["on"];
  };
  pi.on("before_agent_start", async (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const rawMode = await Promise.resolve(agentPermissionBridge.readMode()).catch(() => "agent");
    const ctxTyped = ctx as {
      model?: { id?: string; provider?: string; reasoning?: boolean };
      getThinkingLevel?: () => "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
      sessionManager?: { getSessionId?: () => string };
    } | undefined;
    const promptText =
      "prompt" in event && typeof event.prompt === "string" ? event.prompt : undefined;
    const systemPrompt = await buildComposedAgentSystemPrompt({
      baseSystemPrompt: event.systemPrompt,
      baseCwd: activeCwd,
      promptText,
      mode: rawMode,
      model: ctxTyped?.model,
      thinkingLevel: ctxTyped?.getThinkingLevel?.() ?? api.getThinkingLevel?.(),
      activeTools: api.getActiveTools?.(),
      sessionId: ctxTyped?.sessionManager?.getSessionId?.(),
    });
    return { systemPrompt };
  });
}
