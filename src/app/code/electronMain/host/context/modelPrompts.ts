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
import type { AgentExecutionMode } from "../../../../../../packages/agents/tools/src/router/catalog";
import { getPreferredEditGuidance } from "../../../../../../packages/agents/tools/src/fs/write/multiEditTool";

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
 * `@app/agent` prompt composer while injecting IDE-specific rules (`externalBrowser`, `docs/uiRules.md`)
 * strictly through `HostAddonPort`.
 */
export function buildAgentBrainSections(input: AgentBrainPromptInput): string[] {
  const hostAddon: HostAddonPort = {
    identityTitle: `You are ${product.nameShort}'s coding agent inside the workspace. State only directly observed files, symbols, and tool results.`,
    fileLinkExample: "[modelPrompts.ts](src/app/code/electronMain/host/agent/context/modelPrompts.ts#L12)",
    toolGuidanceOverrides: {
      anthropic: getPreferredEditGuidance("anthropic"),
      openai: getPreferredEditGuidance("openai"),
      gemini: getPreferredEditGuidance("gemini"),
      deepseek: getPreferredEditGuidance("deepseek"),
      default: getPreferredEditGuidance("default"),
    },
    extraToolNotes: [
      "- Delegate multi-step build/test verification loops via `executionSubagent` when beneficial.",
      "- Browser rule: NinIDE has no built-in browser. You CAN open and drive a real Chromium/Chrome/Edge window through Playwright: call `externalBrowser` for live web/localhost UI inspection, interaction, screenshots and reviews. No browser extension is required. It keeps the browser open. Never reply that you cannot open or test in a browser while this tool is available; call the tool or report the exact tool error.",
      "- If `externalBrowser` reports that the browser failed to launch, report the exact error instead of switching tools.",
      "- Chrome extension rule: `chromeAgent` is the ONLY tool that loads unpacked extensions. Pass the folder containing `manifest.json` as `extensionPath` (absolute or workspace-relative). Nested popup HTML with valid `../` asset references is supported; do not reject it. `externalBrowser` works in a real installed browser profile and cannot load an unpacked extension, so never fall back to `externalBrowser` to load an extension. If `chromeAgent` fails, report its exact error instead of switching tools.",
      "- UI/chat changes MUST follow `docs/uiRules.md` (`UnifiedChatCard`, `globals.css` `--wb-*` tokens).",
      "- Official-first rule: ALWAYS prefer official installed packages and official platform/editor/runtime APIs over writing custom code unless no official package/API supports the capability.",
      "- Modularity rule: NEVER build 800-2000+ line monolithic files; split distinct processes into clean subfolders of small focused modules imported together via ES/TS modules (`<= 800` LOC enforced by `scripts/checkArchitecture.ts`).",
      "- Clean-workspace rule: ALWAYS delete temporary test scripts, probes, or throwaway fixtures created for verification once testing finishes (permanent tests belong strictly in `test/` folders).",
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
