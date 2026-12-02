/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSlotPayloads } from "@ninide/ui-runtime/client";
import type { EditorToolbarAction } from "./toolbarActions";
import type { EditorSlashCommandContribution } from "./slashCommand";
import type { EditorMentionSource } from "./mention";

export function useEditorToolbarActions(): readonly EditorToolbarAction[] {
  return useSlotPayloads<EditorToolbarAction>("editor.toolbar");
}

export function useEditorSlashCommands(): readonly EditorSlashCommandContribution[] {
  return useSlotPayloads<EditorSlashCommandContribution>("editor.slash-commands");
}

export function useEditorMentionSources(): readonly EditorMentionSource[] {
  return useSlotPayloads<EditorMentionSource>("editor.mention-sources");
}
