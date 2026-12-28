/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  buildPortableBrainSections,
  detectModelFamily,
  type HostAddonPort,
  type ModelPromptFamily,
} from "@app/agent";
import { product } from "@app/product";
import type { AgentExecutionMode } from "../tools/router/catalog";
import { getPreferredEditGuidance } from "../tools/fs/write/multiEditTool";

export { detectModelFamily, type ModelPromptFamily };

export interface AgentBrainPromptInput {
  mode: AgentExecutionMode;
  modelId?: string;
  providerId?: string;
  activeTools?: readonly string[];
  cwd: string;
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  modelSupportsReasoning?: boolean;
  architectEditorEnabled?: boolean;
  editorModelId?: string;
}

/**
 * Composes NinIDE's agent prompt sections by delegating core agent instructions to the portable
 * `@app/agent` prompt composer while injecting concise IDE-specific rules through `HostAddonPort`.
 */
export function buildAgentBrainSections(input: AgentBrainPromptInput): string[] {
  const hostAddon: HostAddonPort = {
    identityTitle: `You are ${product.nameShort}'s coding agent inside the workspace. State only directly observed files, symbols, and tool results.`,
    fileLinkExample: "[modelPrompts.ts](src/app/platform/agent/node/context/modelPrompts.ts#L12)",
    toolGuidanceOverrides: {
      anthropic: getPreferredEditGuidance("anthropic"),
      openai: getPreferredEditGuidance("openai"),
      gemini: getPreferredEditGuidance("gemini"),
      deepseek: getPreferredEditGuidance("deepseek"),
      default: getPreferredEditGuidance("default"),
    },
    extraToolNotes: [
      "- Delegate multi-step build/test verification loops via `executionSubagent` when beneficial.",
      "- Browser & Desktop GUI: use `externalBrowser` (Playwright) for http/https web UI checks; use `chromeAgent` with `extensionPath` containing `manifest.json` only for unpacked Chrome extensions; ALWAYS use `computerUse` for Windows desktop apps, Windows Settings (`ms-settings:`), Explorer, Notepad, or native GUI controls (never send `ms-settings:` to `externalBrowser`).",
      "- UI/Engineering invariants: follow `docs/uiRules.md` (`UnifiedChatCard`, `globals.css` `--wb-*` tokens), prefer official installed packages/APIs, keep files modular (`<= 800` LOC via `scripts/checkArchitecture.ts`), and delete temporary verification scripts after tests.",
    ],
  };

  return buildPortableBrainSections(
    {
      mode: input.mode,
      modelId: input.modelId,
      providerId: input.providerId,
      activeTools: input.activeTools,
      cwd: input.cwd,
      thinkingLevel: input.thinkingLevel,
      modelSupportsReasoning: input.modelSupportsReasoning,
      architectEditorEnabled: input.architectEditorEnabled,
      editorModelId: input.editorModelId,
    },
    hostAddon,
  );
}
