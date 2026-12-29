/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import type { Editor } from "@tiptap/core";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ComposerLinkExtension } from "../controller/composerLinkExtension";
import {
  isSafeHttpUrl,
  serializeComposerDoc,
  textToComposerDoc,
} from "../controller/linkUtils";
import { ComposerLinkPopover, type ActiveComposerLink } from "./ComposerLinkPopover";

const FILE_TYPE_RE =
  /^(application\/pdf|text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))$/i;
const LONG_PASTE_CHAR_THRESHOLD = 1500;
const LONG_PASTE_LINE_THRESHOLD = 25;

function isLongTextPaste(text: string): boolean {
  if (text.length >= LONG_PASTE_CHAR_THRESHOLD) return true;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lines++;
      if (lines >= LONG_PASTE_LINE_THRESHOLD) return true;
    }
  }
  return false;
}

function getPlainCursorOffset(editor: Editor): number {
  const { from } = editor.state.selection;
  return editor.state.doc.textBetween(0, from, "\n", "").length;
}

function getLinkRangeAtPos(
  editor: Editor,
  pos: number,
  targetHref: string,
): { from: number; to: number; text: string } | null {
  const doc = editor.state.doc;
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  let found: { from: number; to: number; text: string } | null = null;
  doc.descendants((node, nodePos) => {
    if (!node.isText) return;
    const mark = node.marks.find(
      (m) => m.type.name === "link" && m.attrs.href === targetHref,
    );
    if (!mark) return;
    const start = nodePos;
    const end = nodePos + node.nodeSize;
    if (clamped >= start && clamped <= end) {
      found = { from: start, to: end, text: node.text ?? "" };
      return false;
    }
    if (!found) {
      found = { from: start, to: end, text: node.text ?? "" };
    }
  });
  return found;
}

export interface ComposerRichInputHandle {
  focus: () => void;
  focusEnd: () => void;
  getElement: () => HTMLElement | null;
}

export interface ComposerRichInputProps {
  value: string;
  disabled?: boolean;
  placeholder: string;
  placeholderVisible?: boolean;
  ariaLabel?: string;
  className?: string;
  slashVisible: boolean;
  submitWithCtrlEnter?: boolean;
  onChange: (nextText: string, cursorOffset: number) => void;
  onCursorChange: (cursorOffset: number) => void;
  onSend: () => void;
  onHistoryNav?: (direction: "up" | "down") => boolean;
  onPasteFile?: (file: File) => void;
  onToast?: (msg: string) => void;
}

export const ComposerRichInput = forwardRef<ComposerRichInputHandle, ComposerRichInputProps>(
  function ComposerRichInput(
    {
      value,
      disabled = false,
      placeholder,
      placeholderVisible = true,
      ariaLabel = "Chat message input",
      className,
      slashVisible,
      submitWithCtrlEnter = false,
      onChange,
      onCursorChange,
      onSend,
      onHistoryNav,
      onPasteFile,
      onToast,
    },
    forwardedRef,
  ) {
    const rootRef = useRef<HTMLDivElement>(null);
    const lastEmittedRef = useRef<string>(value);
    const onChangeRef = useRef(onChange);
    const onCursorRef = useRef(onCursorChange);
    const onSendRef = useRef(onSend);
    const onHistoryNavRef = useRef(onHistoryNav);
    const onPasteFileRef = useRef(onPasteFile);
    const slashVisibleRef = useRef(slashVisible);
    const submitWithCtrlEnterRef = useRef(submitWithCtrlEnter);
    onChangeRef.current = onChange;
    onCursorRef.current = onCursorChange;
    onSendRef.current = onSend;
    onHistoryNavRef.current = onHistoryNav;
    onPasteFileRef.current = onPasteFile;
    slashVisibleRef.current = slashVisible;
    submitWithCtrlEnterRef.current = submitWithCtrlEnter;

    const [activeLink, setActiveLink] = useState<ActiveComposerLink | null>(null);

    const openLinkPopoverFromDom = useCallback(
      (editor: Editor, anchor: HTMLElement, posHint?: number) => {
        const href = anchor.getAttribute("href") ?? "";
        if (!isSafeHttpUrl(href)) return;
        let resolvedPos = posHint;
        if (resolvedPos === undefined) {
          try {
            resolvedPos = editor.view.posAtDOM(anchor, 0);
          } catch {
            resolvedPos = editor.state.selection.from;
          }
        }
        const range = getLinkRangeAtPos(editor, resolvedPos, href);
        if (!range) return;
        const rect = anchor.getBoundingClientRect();
        setActiveLink({
          href,
          text: range.text,
          from: range.from,
          to: range.to,
          rect: {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          },
        });
      },
      [],
    );

    const extensions = useMemo(
      () => [
        StarterKit.configure({
          blockquote: false,
          bold: false,
          bulletList: false,
          code: false,
          codeBlock: false,
          heading: false,
          horizontalRule: false,
          italic: false,
          link: false,
          orderedList: false,
          strike: false,
          underline: false,
        }),
        ComposerLinkExtension.configure({
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: "https",
          validate: (href: string) => isSafeHttpUrl(href),
          HTMLAttributes: {
            class: "wb-composer-link",
            rel: "noopener noreferrer nofollow",
          },
        }),
      ],
      [],
    );

    const editor = useEditor({
      extensions,
      content: textToComposerDoc(value),
      editable: !disabled,
      editorProps: {
        attributes: {
          class: "wb-composer__prose",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": ariaLabel,
          "data-testid": "composer-rich-input",
        },
        handleKeyDown: (view, event) => {
          if (event.isComposing) return false;
          const shouldSubmit = submitWithCtrlEnterRef.current
            ? event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
            : event.key === "Enter" && !event.shiftKey && !event.altKey;
          if (shouldSubmit) {
            if (slashVisibleRef.current) return false;
            event.preventDefault();
            onSendRef.current();
            return true;
          }
          if (!slashVisibleRef.current && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            const { from, to } = view.state.selection;
            const docSize = view.state.doc.content.size;
            const atStart = from <= 1 && to <= 1;
            const atEnd = from >= docSize - 1 && to >= docSize - 1;
            if (event.key === "ArrowUp" && atStart && onHistoryNavRef.current?.("up")) {
              event.preventDefault();
              return true;
            }
            if (event.key === "ArrowDown" && atEnd && onHistoryNavRef.current?.("down")) {
              event.preventDefault();
              return true;
            }
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const items = Array.from(event.clipboardData?.items ?? []);
          const fileItem = items.find(
            (it) => it.kind === "file" && (it.type.startsWith("image/") || FILE_TYPE_RE.test(it.type)),
          );
          if (fileItem && onPasteFileRef.current) {
            const file = fileItem.getAsFile();
            if (file) {
              event.preventDefault();
              onPasteFileRef.current(file);
              return true;
            }
          }
          const plain = event.clipboardData?.getData("text/plain") ?? "";
          if (plain && isLongTextPaste(plain) && onPasteFileRef.current) {
            event.preventDefault();
            onPasteFileRef.current(new File([plain], "pasted-text.txt", { type: "text/plain" }));
            return true;
          }
          return false;
        },
        handleClick: (view, pos, event) => {
          const target = event.target as HTMLElement | null;
          if (!target || !editorRef.current) return false;
          const anchor = target.closest("a.wb-composer-link") as HTMLElement | null;
          if (anchor) {
            event.preventDefault();
            event.stopPropagation();
            openLinkPopoverFromDom(editorRef.current, anchor, pos);
            return true;
          }
          const icon = target.closest(".wb-composer-link__icon") as HTMLElement | null;
          if (icon) {
            const nextAnchor = icon.nextElementSibling?.closest("a.wb-composer-link") as HTMLElement | null;
            if (nextAnchor) {
              event.preventDefault();
              event.stopPropagation();
              openLinkPopoverFromDom(editorRef.current, nextAnchor, pos);
              return true;
            }
          }
          setActiveLink(null);
          onCursorRef.current(view.state.doc.textBetween(0, pos, "\n", "").length);
          return false;
        },
      },
      onUpdate: ({ editor: instance }) => {
        const nextText = serializeComposerDoc(instance.state.doc);
        lastEmittedRef.current = nextText;
        onChangeRef.current(nextText, getPlainCursorOffset(instance));
      },
      onSelectionUpdate: ({ editor: instance }) => {
        onCursorRef.current(getPlainCursorOffset(instance));
      },
    });

    const editorRef = useRef<Editor | null>(null);
    editorRef.current = editor;

    useEffect(() => {
      if (!editor || editor.isDestroyed) return;
      editor.setEditable(!disabled);
    }, [editor, disabled]);

    useEffect(() => {
      if (!editor || editor.isDestroyed) return;
      if (value === lastEmittedRef.current) return;
      lastEmittedRef.current = value;
      editor.commands.setContent(textToComposerDoc(value), { emitUpdate: false });
      if (activeLink) setActiveLink(null);
    }, [editor, value, activeLink]);

    useImperativeHandle(
      forwardedRef,
      () => ({
        focus: () => {
          editorRef.current?.commands.focus();
        },
        focusEnd: () => {
          editorRef.current?.commands.focus("end");
        },
        getElement: () => rootRef.current,
      }),
      [],
    );

    const handleUpdateLinkText = useCallback(
      (link: ActiveComposerLink, nextText: string) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return;
        ed.chain()
          .focus()
          .insertContentAt(
            { from: link.from, to: link.to },
            {
              type: "text",
              text: nextText,
              marks: [{ type: "link", attrs: { href: link.href } }],
            },
          )
          .run();
      },
      [],
    );

    const handleUpdateLinkHref = useCallback(
      (link: ActiveComposerLink, nextHref: string) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return;
        ed.chain()
          .focus()
          .setTextSelection({ from: link.from, to: link.to })
          .setLink({ href: nextHref })
          .run();
      },
      [],
    );

    return (
      <div
        ref={rootRef}
        className={["wb-composer__input", "wb-composer__rich-input", className]
          .filter(Boolean)
          .join(" ")}
        data-disabled={disabled ? "true" : "false"}
      >
        {value.length === 0 && placeholder ? (
          <span
            className={
              "wb-composer__placeholder" +
              (placeholderVisible ? "" : " wb-composer__placeholder--hidden")
            }
            aria-hidden="true"
          >
            {placeholder}
          </span>
        ) : null}
        <EditorContent editor={editor} />
        <ComposerLinkPopover
          link={activeLink}
          onClose={() => setActiveLink(null)}
          onUpdateText={handleUpdateLinkText}
          onUpdateHref={handleUpdateLinkHref}
          onToast={onToast}
        />
      </div>
    );
  },
);
