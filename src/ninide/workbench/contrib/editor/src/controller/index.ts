/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";

export type { SlotMap };

export { TiptapEditor, toEditorHtml, fromEditorHtml } from "../components/TiptapEditor";
export type { TiptapEditorProps, EditorValueFormat } from "../components/TiptapEditor";
export { EditorToolbar } from "../components/EditorToolbar";
export type { EditorToolbarProps } from "../components/EditorToolbar";
export { BubbleToolbar, selectionRect } from "../components/BubbleToolbar";
export type { BubbleToolbarProps } from "../components/BubbleToolbar";
export { FloatingToolbar, emptyBlockRect } from "../components/FloatingToolbar";
export type { FloatingToolbarProps } from "../components/FloatingToolbar";
export { EditorPopup } from "../components/EditorPopup";
export type { EditorPopupProps } from "../components/EditorPopup";
export { ToolbarButton } from "../components/ToolbarButton";
export type { ToolbarButtonProps } from "../components/ToolbarButton";
export { SuggestionMenu } from "../components/SuggestionMenu";
export type { SuggestionMenuProps } from "../components/SuggestionMenu";
export { MermaidNodeView } from "../components/MermaidNodeView";
export { DraftEditor } from "../components/DraftEditor";
export type { DraftEditorProps } from "../components/DraftEditor";

export {
  buildEditorExtensions,
  getLowlight,
  type BuildEditorExtensionsOptions,
} from "../extensions";
export { MermaidBlock, DEFAULT_MERMAID_CODE } from "../extensions/mermaidBlock";
export type { MermaidBlockOptions } from "../extensions/mermaidBlock";
export {
  createSlashCommandExtension,
  createSlashCommandMenuRenderer,
  type SlashCommandExtensionOptions,
  type SlashCommandMenuState,
} from "../extensions/slashCommand";
export {
  createMentionExtensions,
  createMentionMenuRenderer,
  type MentionExtensionOptions,
} from "../extensions/mentionSuggestion";
export {
  applySlashCommand,
  slashCommandNeedsEnv,
  type SlashCommandEnv,
  type SlashRange,
} from "../extensions/applySlashCommand";

export {
  markdownToHtml,
  htmlToMarkdown,
  renderInline,
  escapeHtml,
  unescapeHtml,
  shouldSyncExternalValue,
  MarkdownStreamBuffer,
} from "../lib/markdownBridge";
export {
  DEFAULT_SLASH_COMMANDS,
  detectSlashTrigger,
  filterSlashCommands,
  groupSlashCommands,
  mergeSlashCommandContributions,
  moveSlashSelection,
  type EditorSlashCommand,
  type EditorSlashCommandContribution,
  type EditorSlashCommandRun,
  type EditorSlashCommandRunContext,
  type SlashCommandKind,
  type SlashTrigger,
} from "../lib/slashCommand";
export {
  detectMentionTrigger,
  filterMentionItems,
  gatherMentionItems,
  isMentionItem,
  mentionToMarkdown,
  type EditorMentionItem,
  type EditorMentionSource,
  type MentionTrigger,
} from "../lib/mention";
export {
  mergeToolbarActions,
  runToolbarAction,
  toolbarActionActive,
  toolbarActionDisabled,
  type EditorToolbarAction,
} from "../lib/toolbarActions";
export {
  useEditorMentionSources,
  useEditorSlashCommands,
  useEditorToolbarActions,
} from "../lib/useEditorSlots";
export {
  computePopupPosition,
  createSuggestionPopup,
  type PopupPosition,
  type RectLike,
  type SuggestionPopup,
} from "../lib/suggestionPopup";
export { useEditorTick, hasTextSelection, isCurrentBlockEmpty } from "../lib/useEditorTick";
export { useEditorStream, type EditorStream, type UseEditorStreamOptions } from "../lib/useEditorStream";
export { loadMermaid, resetMermaidLoader } from "../lib/mermaidLoader";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "editor.body": {
      kind: "single";
      scope: "session-maybe";
      owner: {
        value?: string;
        format?: "html" | "markdown";
        editable?: boolean;
        placeholder?: string;
      };
    };

    "editor.toolbar": {
      kind: "list";
      scope: "session-maybe";
      owner: { editorId?: string };
    };
     
    "editor.slash-commands": {
      kind: "list";
      scope: "session-maybe";
      owner: Record<string, never>;
    };
     
    "editor.mention-sources": {
      kind: "list";
      scope: "session-maybe";
      owner: { query: string };
    };

    "editor.draft": { kind: "single"; scope: "root" };
  }
}

export {
  CodeHighlight,
  buildCodeDecorations,
  CODE_HIGHLIGHT_PLUGIN_KEY,
  type CodeHighlightOptions,
} from "../extensions/codeHighlight";
