/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiPlugin } from "@app/slots";
import {
  serializeBuiltinUiSlotTrack,
  toAppPluginManifest,
  type BuiltinUiPluginSlotTrack,
} from "./slotPluginManifest";

export const BUILTIN_UI_APPLIES: ReadonlyArray<BuiltinUiPluginSlotTrack> = [
  { pkg: "@app/account", load: () => import("@app/account/client").then((m) => m.apply), description: "Account sidebar / profile / login surface." },
  { pkg: "@app/billing", load: () => import("@app/billing/client").then((m) => m.apply), description: "Billing dashboard + plan / quota surface." },
  { pkg: "@app/collaboration", load: () => import("@app/collaboration/client").then((m) => m.apply), description: "Multi-user collaboration: rooms, inboxes, presence." },
  { pkg: "@app/conversation", load: () => import("@app/conversation/client").then((m) => m.apply), description: "Chat surface — composer, history, agent responses." },
  { pkg: "@app/dialogs", load: () => import("@app/dialogs/client").then((m) => m.apply), description: "Modal dialogs (confirm / input / form)." },
  { pkg: "@app/editor", load: () => import("@app/editor/client").then((m) => m.apply), description: "TipTap rich-text / markdown editor + slash commands + mentions." },
  { pkg: "@app/files", load: () => import("@app/files/client").then((m) => m.apply), description: "Workspace file browser + metadata." },
  { pkg: "@app/filesTree", load: () => import("@app/filesTree/client").then((m) => m.apply), description: "Virtualized, multi-select file / knowledge tree." },
  { pkg: "@app/home", load: () => import("@app/home/client").then((m) => m.apply), description: "Home / dashboard surface." },
  { pkg: "@app/layout", load: () => import("@app/layout/client").then((m) => m.apply), description: "Layout chrome (panels, splits, resize). " },
  { pkg: "@app/library", load: () => import("@app/library/client").then((m) => m.apply), description: "Library — user library hub (files / knowledge / cloud / inspiration) with pluggable sections." },
  { pkg: "@app/markdown", load: () => import("@app/markdown/client").then((m) => m.apply), description: "Markdown renderer + editor primitives." },
  { pkg: "@app/mcp", load: () => import("@app/mcp/client").then((m) => m.apply), description: "MCP server picker / plugin panel." },
  { pkg: "@app/modules", load: () => import("@app/modules/client").then((m) => m.apply), description: "Module registry + activation surface." },
  { pkg: "@app/onboarding", load: () => import("@app/onboarding/client").then((m) => m.apply), description: "First-run wizard, product tour, data-dir prompt, feedback." },
  { pkg: "@app/primitives", load: () => import("@app/primitives/client").then((m) => m.apply), description: "Shared design primitives (Button / Menu / Input)." },
  { pkg: "@app/settings", load: () => import("@app/settings/client").then((m) => m.apply), description: "Generic settings surface (theme / language / privacy)." },
  { pkg: "@app/settingsModels", load: () => import("@app/settingsModels/client").then((m) => m.apply), description: "Model selection + provider CRUD surface." },
  { pkg: "@app/shared", load: () => import("@app/shared/client").then((m) => m.apply), description: "Shared cross-package UI utilities." },
  { pkg: "@app/shell", load: () => import("@app/shell/client").then((m) => m.apply), description: "Outer shell chrome (titlebar / statusbar)." },
  { pkg: "@app/sidebar", load: () => import("@app/sidebar/client").then((m) => m.apply), description: "Sidebar nav + secondary actions." },
  { pkg: "@app/workbench", load: () => import("@app/workbench/client").then((m) => m.apply), description: "Workbench view (split panes + tabs)." },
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
