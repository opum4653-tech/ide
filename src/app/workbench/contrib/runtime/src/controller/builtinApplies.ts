/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiPlugin } from "@app/ui-slots";
import {
  serializeBuiltinUiSlotTrack,
  toAppPluginManifest,
  type BuiltinUiPluginSlotTrack,
} from "./slotPluginManifest";

export const BUILTIN_UI_APPLIES: ReadonlyArray<BuiltinUiPluginSlotTrack> = [
  { pkg: "@app/ui-account", load: () => import("@app/ui-account/client").then((m) => m.apply), description: "Account sidebar / profile / login surface." },
  { pkg: "@app/ui-billing", load: () => import("@app/ui-billing/client").then((m) => m.apply), description: "Billing dashboard + plan / quota surface." },
  { pkg: "@app/ui-collaboration", load: () => import("@app/ui-collaboration/client").then((m) => m.apply), description: "Multi-user collaboration: rooms, inboxes, presence." },
  { pkg: "@app/ui-conversation", load: () => import("@app/ui-conversation/client").then((m) => m.apply), description: "Chat surface — composer, history, agent responses." },
  { pkg: "@app/ui-dialogs", load: () => import("@app/ui-dialogs/client").then((m) => m.apply), description: "Modal dialogs (confirm / input / form)." },
  { pkg: "@app/ui-editor", load: () => import("@app/ui-editor/client").then((m) => m.apply), description: "TipTap rich-text / markdown editor + slash commands + mentions." },
  { pkg: "@app/ui-files", load: () => import("@app/ui-files/client").then((m) => m.apply), description: "Workspace file browser + metadata." },
  { pkg: "@app/ui-files-tree", load: () => import("@app/ui-files-tree/client").then((m) => m.apply), description: "Virtualized, multi-select file / knowledge tree." },
  { pkg: "@app/ui-home", load: () => import("@app/ui-home/client").then((m) => m.apply), description: "Home / dashboard surface." },
  { pkg: "@app/ui-layout", load: () => import("@app/ui-layout/client").then((m) => m.apply), description: "Layout chrome (panels, splits, resize). " },
  { pkg: "@app/ui-library", load: () => import("@app/ui-library/client").then((m) => m.apply), description: "Library — user library hub (files / knowledge / cloud / inspiration) with pluggable sections." },
  { pkg: "@app/ui-markdown", load: () => import("@app/ui-markdown/client").then((m) => m.apply), description: "Markdown renderer + editor primitives." },
  { pkg: "@app/ui-mcp", load: () => import("@app/ui-mcp/client").then((m) => m.apply), description: "MCP server picker / plugin panel." },
  { pkg: "@app/ui-modules", load: () => import("@app/ui-modules/client").then((m) => m.apply), description: "Module registry + activation surface." },
  { pkg: "@app/ui-onboarding", load: () => import("@app/ui-onboarding/client").then((m) => m.apply), description: "First-run wizard, product tour, data-dir prompt, feedback." },
  { pkg: "@app/ui-primitives", load: () => import("@app/ui-primitives/client").then((m) => m.apply), description: "Shared design primitives (Button / Menu / Input)." },
  { pkg: "@app/ui-settings", load: () => import("@app/ui-settings/client").then((m) => m.apply), description: "Generic settings surface (theme / language / privacy)." },
  { pkg: "@app/ui-settings-models", load: () => import("@app/ui-settings-models/client").then((m) => m.apply), description: "Model selection + provider CRUD surface." },
  { pkg: "@app/ui-shared", load: () => import("@app/ui-shared/client").then((m) => m.apply), description: "Shared cross-package UI utilities." },
  { pkg: "@app/ui-shell", load: () => import("@app/ui-shell/client").then((m) => m.apply), description: "Outer shell chrome (titlebar / statusbar)." },
  { pkg: "@app/ui-sidebar", load: () => import("@app/ui-sidebar/client").then((m) => m.apply), description: "Sidebar nav + secondary actions." },
  { pkg: "@app/ui-workbench", load: () => import("@app/ui-workbench/client").then((m) => m.apply), description: "Workbench view (split panes + tabs)." },
];

export function toBUILTIN_UI_PLUGIN_MANIFESTS(): readonly ReturnType<typeof toAppPluginManifest>[] {
  return BUILTIN_UI_APPLIES.map(toAppPluginManifest);
}

export function serializeBUILTIN_UI_PLUGIN_SLOT_TRACKS(): ReturnType<typeof serializeBuiltinUiSlotTrack>[] {
  return BUILTIN_UI_APPLIES.map(serializeBuiltinUiSlotTrack);
}

export type BuiltinUiApplyEntry = UiPlugin & {
   
  name: string;
};
