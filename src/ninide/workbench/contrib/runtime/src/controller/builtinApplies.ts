/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiPlugin } from "@ninide/ui-slots";
import {
  serializeBuiltinUiSlotTrack,
  toNinIDEPluginManifest,
  type BuiltinUiPluginSlotTrack,
} from "./slotPluginManifest";

export const BUILTIN_UI_APPLIES: ReadonlyArray<BuiltinUiPluginSlotTrack> = [
  { pkg: "@ninide/ui-account", load: () => import("@ninide/ui-account/client").then((m) => m.apply), description: "Account sidebar / profile / login surface." },
  { pkg: "@ninide/ui-automation", load: () => import("@ninide/ui-automation/client").then((m) => m.apply), description: "Automation rule list + triggers (delegates to PI). " },
  { pkg: "@ninide/ui-billing", load: () => import("@ninide/ui-billing/client").then((m) => m.apply), description: "Billing dashboard + plan / quota surface." },
  { pkg: "@ninide/ui-collaboration", load: () => import("@ninide/ui-collaboration/client").then((m) => m.apply), description: "Multi-user collaboration: rooms, inboxes, presence." },
  { pkg: "@ninide/ui-conversation", load: () => import("@ninide/ui-conversation/client").then((m) => m.apply), description: "Chat surface — composer, history, agent responses." },
  { pkg: "@ninide/ui-dialogs", load: () => import("@ninide/ui-dialogs/client").then((m) => m.apply), description: "Modal dialogs (confirm / input / form)." },
  { pkg: "@ninide/ui-editor", load: () => import("@ninide/ui-editor/client").then((m) => m.apply), description: "TipTap rich-text / markdown editor + slash commands + mentions." },
  { pkg: "@ninide/ui-experts", load: () => import("@ninide/ui-experts/client").then((m) => m.apply), description: "Expert catalogue / configuration." },
  { pkg: "@ninide/ui-files", load: () => import("@ninide/ui-files/client").then((m) => m.apply), description: "Workspace file browser + metadata." },
  { pkg: "@ninide/ui-files-tree", load: () => import("@ninide/ui-files-tree/client").then((m) => m.apply), description: "Virtualized, multi-select file / knowledge tree." },
  { pkg: "@ninide/ui-home", load: () => import("@ninide/ui-home/client").then((m) => m.apply), description: "Home / dashboard surface." },
  { pkg: "@ninide/ui-layout", load: () => import("@ninide/ui-layout/client").then((m) => m.apply), description: "Layout chrome (panels, splits, resize). " },
  { pkg: "@ninide/ui-library", load: () => import("@ninide/ui-library/client").then((m) => m.apply), description: "Library — user library hub (files / knowledge / cloud / inspiration) with pluggable sections." },
  { pkg: "@ninide/ui-markdown", load: () => import("@ninide/ui-markdown/client").then((m) => m.apply), description: "Markdown renderer + editor primitives." },
  { pkg: "@ninide/ui-mcp", load: () => import("@ninide/ui-mcp/client").then((m) => m.apply), description: "MCP server picker / plugin panel." },
  { pkg: "@ninide/ui-modules", load: () => import("@ninide/ui-modules/client").then((m) => m.apply), description: "Module registry + activation surface." },
  { pkg: "@ninide/ui-onboarding", load: () => import("@ninide/ui-onboarding/client").then((m) => m.apply), description: "First-run wizard, product tour, data-dir prompt, feedback." },
  { pkg: "@ninide/ui-primitives", load: () => import("@ninide/ui-primitives/client").then((m) => m.apply), description: "Shared design primitives (Button / Menu / Input)." },
  { pkg: "@ninide/ui-settings", load: () => import("@ninide/ui-settings/client").then((m) => m.apply), description: "Generic settings surface (theme / language / privacy)." },
  { pkg: "@ninide/ui-settings-models", load: () => import("@ninide/ui-settings-models/client").then((m) => m.apply), description: "Model selection + provider CRUD surface." },
  { pkg: "@ninide/ui-shared", load: () => import("@ninide/ui-shared/client").then((m) => m.apply), description: "Shared cross-package UI utilities." },
  { pkg: "@ninide/ui-shell", load: () => import("@ninide/ui-shell/client").then((m) => m.apply), description: "Outer shell chrome (titlebar / statusbar)." },
  { pkg: "@ninide/ui-sidebar", load: () => import("@ninide/ui-sidebar/client").then((m) => m.apply), description: "Sidebar nav + secondary actions." },
  { pkg: "@ninide/ui-workbench", load: () => import("@ninide/ui-workbench/client").then((m) => m.apply), description: "Workbench view (split panes + tabs)." },
];

export function toBUILTIN_UI_PLUGIN_MANIFESTS(): readonly ReturnType<typeof toNinIDEPluginManifest>[] {
  return BUILTIN_UI_APPLIES.map(toNinIDEPluginManifest);
}

export function serializeBUILTIN_UI_PLUGIN_SLOT_TRACKS(): ReturnType<typeof serializeBuiltinUiSlotTrack>[] {
  return BUILTIN_UI_APPLIES.map(serializeBuiltinUiSlotTrack);
}

export type BuiltinUiApplyEntry = UiPlugin & {
   
  name: string;
};
