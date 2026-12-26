/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type FeatureExtensionMode = "inlineModel" | "lazyAgentPack";

export interface BuiltinExtensionManifest {
  id: string;
  name: string;
  description: string;
  mode: FeatureExtensionMode;
  pack?: string;
  tools?: readonly string[];
  defaultEnabled: boolean;
}

export const BUILTIN_EXTENSIONS_CATALOG: readonly BuiltinExtensionManifest[] = [
  {
    id: "inlineedit",
    name: "Inline Code Edit",
    description: "In-editor Ctrl+K scoped selection editing via single-turn ModelRuntime diff generation.",
    mode: "inlineModel",
    defaultEnabled: true,
  },
  {
    id: "autocomplete",
    name: "Tab Ghost Text",
    description: "Debounced fill-in-the-middle inline ghost-text completions inside Monaco code tabs.",
    mode: "inlineModel",
    defaultEnabled: true,
  },
  {
    id: "debugloop",
    name: "Structured Debug Loop",
    description: "Hypothesis-driven temporary runtime log instrumentation, inspection, and cleanup.",
    mode: "lazyAgentPack",
    pack: "debug",
    tools: ["debugSetup", "debugCleanup"],
    defaultEnabled: true,
  },
  {
    id: "worktreerace",
    name: "Best-of-N Worktrees",
    description: "Trusted worktree bootstrap configuration and parallel branch comparison planning.",
    mode: "lazyAgentPack",
    pack: "git",
    tools: ["worktreeRace"],
    defaultEnabled: true,
  },
  {
    id: "diffreview",
    name: "Diff Bugbot Review",
    description: "Multi-perspective diff inspection emitting structured line-cited defect findings.",
    mode: "lazyAgentPack",
    pack: "git",
    tools: ["diffReview"],
    defaultEnabled: true,
  },
];

export function listBuiltinExtensionIds(): string[] {
  return BUILTIN_EXTENSIONS_CATALOG.map((ext) => ext.id);
}
