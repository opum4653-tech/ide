 






















import type { SlotMap } from "@ninide/ui-slots";

export type { SlotMap };

 
export { TiptapEditor, toEditorHtml, fromEditorHtml } from "./components/TiptapEditor";
export type { TiptapEditorProps, EditorValueFormat } from "./components/TiptapEditor";
export { EditorToolbar } from "./components/EditorToolbar";
export type { EditorToolbarProps } from "./components/EditorToolbar";
export { BubbleToolbar, selectionRect } from "./components/BubbleToolbar";
export type { BubbleToolbarProps } from "./components/BubbleToolbar";
export { FloatingToolbar, emptyBlockRect } from "./components/FloatingToolbar";
export type { FloatingToolbarProps } from "./components/FloatingToolbar";
export { EditorPopup } from "./components/EditorPopup";
export type { EditorPopupProps } from "./components/EditorPopup";
export { ToolbarButton } from "./components/ToolbarButton";
export type { ToolbarButtonProps } from "./components/ToolbarButton";
export { SuggestionMenu } from "./components/SuggestionMenu";
export type { SuggestionMenuProps } from "./components/SuggestionMenu";
export { MermaidNodeView } from "./components/MermaidNodeView";
export { DraftEditor } from "./components/DraftEditor";
export type { DraftEditorProps } from "./components/DraftEditor";

 
export {
  buildEditorExtensions,
  getLowlight,
  type BuildEditorExtensionsOptions,
} from "./extensions";
export { MermaidBlock, DEFAULT_MERMAID_CODE } from "./extensions/mermaid-block";
export type { MermaidBlockOptions } from "./extensions/mermaid-block";
export {
  createSlashCommandExtension,
  createSlashCommandMenuRenderer,
  type SlashCommandExtensionOptions,
  type SlashCommandMenuState,
} from "./extensions/slash-command";
export {
  createMentionExtensions,
  createMentionMenuRenderer,
  type MentionExtensionOptions,
} from "./extensions/mention-suggestion";
export {
  applySlashCommand,
  slashCommandNeedsEnv,
  type SlashCommandEnv,
  type SlashRange,
} from "./extensions/apply-slash-command";

 
export {
  markdownToHtml,
  htmlToMarkdown,
  renderInline,
  escapeHtml,
  unescapeHtml,
  shouldSyncExternalValue,
  MarkdownStreamBuffer,
} from "./lib/markdown-bridge";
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
} from "./lib/slash-command";
export {
  detectMentionTrigger,
  filterMentionItems,
  gatherMentionItems,
  isMentionItem,
  mentionToMarkdown,
  type EditorMentionItem,
  type EditorMentionSource,
  type MentionTrigger,
} from "./lib/mention";
export {
  mergeToolbarActions,
  runToolbarAction,
  toolbarActionActive,
  toolbarActionDisabled,
  type EditorToolbarAction,
} from "./lib/toolbar-actions";
export {
  useEditorMentionSources,
  useEditorSlashCommands,
  useEditorToolbarActions,
} from "./lib/use-editor-slots";
export {
  computePopupPosition,
  createSuggestionPopup,
  type PopupPosition,
  type RectLike,
  type SuggestionPopup,
} from "./lib/suggestion-popup";
export { useEditorTick, hasTextSelection, isCurrentBlockEmpty } from "./lib/use-editor-tick";
export { useEditorStream, type EditorStream, type UseEditorStreamOptions } from "./lib/use-editor-stream";
export { loadMermaid, resetMermaidLoader } from "./lib/mermaid-loader";

 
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
} from "./extensions/code-highlight";
