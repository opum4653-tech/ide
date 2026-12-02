/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { agentPermissionBridge } from "../../agentPermissionBridge";
import { normalizeAgentMode, type AgentExecutionMode } from "../router/catalog";
import { buildDynamicEnvBlock, getActiveEditorContext } from "./envSnapshot";
import { loadWorkspaceRules } from "./rulesLoader";

const MODE_DIRECTIVES: Readonly<Record<AgentExecutionMode, string>> = {
  agent:
    "Mode: AGENT (Full autonomous software engineering). Read files before editing, apply clean surgical edits, call toolSearch when specialized domain tools (git/ast/terminal/browser/debug/db/workflow) are needed, and verify changes with astTypecheck / testRun / verifyGate before reporting completion.",
  plan:
    "Mode: PLAN (Architecture & Analysis Only). Research the codebase thoroughly and produce a clear, verifiable implementation plan via planSet/taskSet with exact files, risks, and checks. Do NOT modify product files or run mutating commands.",
  debug:
    "Mode: DEBUG (Forensic Root-Cause Diagnostics). Reproduce failures empirically, inspect logs/stack traces/CDP debugger/compiler diagnostics, isolate exact root cause before targeted fixes, and prove the fix with failing->passing verification.",
  ask:
    "Mode: ASK (Direct Grounded Q&A). Answer directly from verified repository inspection using read-only tools. Do NOT modify files or execute mutating commands.",
};

export function registerPromptBuilder(pi: ExtensionAPI, baseCwd: string): void {
  pi.on("before_agent_start", async (event) => {
    let rawMode: unknown;
    try {
      rawMode = await agentPermissionBridge.readMode();
    } catch {
      rawMode = "agent";
    }
    const mode = normalizeAgentMode(rawMode);
    const activeFiles = getActiveEditorContext().activeFile ? [getActiveEditorContext().activeFile!] : [];
    const rules = await loadWorkspaceRules(baseCwd, activeFiles);
    const dynamicEnv = await buildDynamicEnvBlock(baseCwd);

    const staticSections: string[] = [
      event.systemPrompt ?? "",
      `<ninideAgentMode mode="${mode}">\n${MODE_DIRECTIVES[mode]}\n</ninideAgentMode>`,
    ];
    if (rules.length > 0) {
      staticSections.push(
        `<workspaceRules>\n${rules.map((r) => `<!-- source: ${r.source} -->\n${r.body}`).join("\n\n")}\n</workspaceRules>`,
      );
    }
    staticSections.push(
      `<toolDiscoveryHint>Core tools are loaded. Use toolSearch(query, pack) whenever you need specialized tools (fs, ast, git, terminal, toolchain, debug, browser, data, workflow, orchestration, mcp).</toolDiscoveryHint>`,
    );

    const combined = [...staticSections.filter((s) => s.trim()), dynamicEnv].join("\n\n");
    return { systemPrompt: combined };
  });
}
