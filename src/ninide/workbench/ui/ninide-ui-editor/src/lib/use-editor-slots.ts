 












import { useSlotPayloads } from "@ninide/ui-runtime/client";
import type { EditorToolbarAction } from "./toolbar-actions";
import type { EditorSlashCommandContribution } from "./slash-command";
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
