/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { localize } from "@ninide/nls";
import type { Editor, Extensions } from "@tiptap/core";
import {
  buildEditorExtensions,
  type BuildEditorExtensionsOptions,
} from "../extensions";
import type { MentionExtensionOptions } from "../extensions/mentionSuggestion";
import {
  htmlToMarkdown,
  markdownToHtml,
  shouldSyncExternalValue,
} from "../lib/markdownBridge";
import {
  DEFAULT_SLASH_COMMANDS,
  mergeSlashCommandContributions,
} from "../lib/slashCommand";
import { gatherMentionItems, type EditorMentionSource } from "../lib/mention";
import type { EditorToolbarAction } from "../lib/toolbarActions";
import {
  useEditorMentionSources,
  useEditorSlashCommands,
  useEditorToolbarActions,
} from "../lib/useEditorSlots";
import { EditorToolbar } from "./EditorToolbar";
import { BubbleToolbar } from "./BubbleToolbar";
import { FloatingToolbar } from "./FloatingToolbar";
import styles from "../styles/TiptapEditor.module.css";

export type EditorValueFormat = "html" | "markdown";

export interface TiptapEditorProps {
   
  value?: string;
  format?: EditorValueFormat;
   
  onChange?: (value: string, editor: Editor) => void;
   
  onReady?: (editor: Editor) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  placeholder?: string;
  editable?: boolean;
  autofocus?: boolean;
   
  extensions?: BuildEditorExtensionsOptions;
   
  extraExtensions?: Extensions;
   
  mention?: MentionExtensionOptions;
   
  toolbarActions?: readonly EditorToolbarAction[];
   
  toolbar?: boolean | ReactNode;
   
  bubbleMenu?: boolean;
   
  floatingMenu?: boolean;
   
  footer?: ReactNode;
   
  onRequestLink?: (currentHref: string | null) => string | null | Promise<string | null>;
  ariaLabel?: string;
  className?: string;
  minHeight?: number;
}

export function toEditorHtml(value: string, format: EditorValueFormat): string {
  return format === "markdown" ? markdownToHtml(value) : value;
}

export function fromEditorHtml(html: string, format: EditorValueFormat): string {
  return format === "markdown" ? htmlToMarkdown(html) : html;
}

export function TiptapEditor({
  value = "",
  format = "markdown",
  onChange,
  onReady,
  onFocus,
  onBlur,
  placeholder,
  editable = true,
  autofocus = false,
  extensions,
  extraExtensions,
  mention,
  toolbar = true,
  bubbleMenu = true,
  floatingMenu = true,
  footer,
  onRequestLink,
  toolbarActions: toolbarActionsProp,
  ariaLabel = localize("editor.tiptap.ariaLabel", "Editor"),
  className,
  minHeight,
}: TiptapEditorProps) {
   
  const slotToolbarActions = useEditorToolbarActions();
  const slotSlashCommands = useEditorSlashCommands();
  const slotMentionSources = useEditorMentionSources();
  const lastEmittedRef = useRef<string>(value);
  const composingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onReadyRef = useRef(onReady);
  const formatRef = useRef(format);
  onChangeRef.current = onChange;
  onReadyRef.current = onReady;
  formatRef.current = format;

  const toolbarActions = toolbarActionsProp ?? slotToolbarActions;

  const resolvedSlashCommands = useMemo(() => {
    const explicit = extensions?.slashCommands;
    if (explicit === false) return false;
    if (slotSlashCommands.length === 0) return explicit;
    const base = explicit?.commands ?? DEFAULT_SLASH_COMMANDS;
    return { ...(explicit ?? {}), commands: mergeSlashCommandContributions(base, slotSlashCommands) };
  }, [extensions?.slashCommands, slotSlashCommands]);

  const resolvedMention = useMemo((): MentionExtensionOptions | undefined => {
    if (slotMentionSources.length === 0) return mention;
    const contributed = (query: string) => gatherMentionItems(slotMentionSources, query);
    if (!mention) return { getItems: contributed };
    const base = mention.getItems;
    return {
      ...mention,
      getItems: async (query: string) => [
        ...(await base(query)),
        ...(await contributed(query)),
      ],
    };
  }, [mention, slotMentionSources]);

  const builtExtensions = useMemo(
    () =>
      buildEditorExtensions({
        ...extensions,
        placeholder,
        mention: resolvedMention,
        slashCommands: resolvedSlashCommands,
        extra: extraExtensions,
      }),
     
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(extensions ?? {}), placeholder, resolvedMention, resolvedSlashCommands, extraExtensions],
  );

  const editor = useEditor({
    extensions: builtExtensions,
    content: toEditorHtml(value, format),
    editable,
    autofocus,
    editorProps: {
      attributes: {
        class: "ob-editor-content",
        "aria-label": ariaLabel,
        role: "textbox",
        "aria-multiline": "true",
      },
    },
    onUpdate: ({ editor: instance }) => {
      const next = fromEditorHtml(instance.getHTML(), formatRef.current);
      lastEmittedRef.current = next;
      onChangeRef.current?.(next, instance);
    },
    onFocus: () => onFocus?.(),
    onBlur: () => onBlur?.(),
  });

  useEffect(() => {
    if (editor) onReadyRef.current?.(editor);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const should = shouldSyncExternalValue({
      focused: editor.isFocused,
      composing: composingRef.current,
      lastEmitted: lastEmittedRef.current,
      newValue: value,
    });
    if (!should) return;
    lastEmittedRef.current = value;
    editor.commands.setContent(toEditorHtml(value, format), { emitUpdate: false });
  }, [editor, value, format]);

  const handleCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);
  const handleCompositionEnd = useCallback(() => {
    composingRef.current = false;
  }, []);

  const toolbarNode =
    toolbar === true
      ? <EditorToolbar editor={editor} actions={toolbarActions} />
      : toolbar === false
        ? null
        : toolbar;

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      style={minHeight ? { minHeight } : undefined}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      data-editable={editable ? "true" : "false"}
    >
      {toolbarNode}
      <div className={styles.surface}>
        <EditorContent editor={editor} className={styles.content} />
      </div>
      {bubbleMenu ? <BubbleToolbar editor={editor} onRequestLink={onRequestLink} /> : null}
      {floatingMenu ? <FloatingToolbar editor={editor} /> : null}
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>
  );
}
