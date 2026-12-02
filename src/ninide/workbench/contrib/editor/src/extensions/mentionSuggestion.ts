/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Extension, type Extensions } from "@tiptap/core";
import { localize } from "@ninide/nls";
import { Mention } from "@tiptap/extension-mention";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { createRoot } from "react-dom/client";
import { createElement, type ReactNode } from "react";
import {
  filterMentionItems,
  type EditorMentionItem,
} from "../lib/mention";
import { createSuggestionPopup } from "../lib/suggestionPopup";
import { SuggestionMenu } from "../components/SuggestionMenu";

export interface MentionExtensionOptions {
   
  getItems: (
    query: string,
  ) => EditorMentionItem[] | Promise<EditorMentionItem[]>;
   
  char?: string;
   
  renderMenu?: (state: {
    items: EditorMentionItem[];
    query: string;
    activeIndex: number;
    setActiveIndex: (index: number) => void;
    onPick: (item: EditorMentionItem) => void;
    rect: DOMRect | null;
  }) => ReactNode;
   
  onSelect?: (item: EditorMentionItem) => void;
}

export function createMentionMenuRenderer(options: MentionExtensionOptions) {
  return () => {
    let popup: ReturnType<typeof createSuggestionPopup> | null = null;
    let state = {
      items: [] as EditorMentionItem[],
      query: "",
      activeIndex: 0,
      rect: null as DOMRect | null,
    };
    let pick: ((item: EditorMentionItem) => void) | null = null;

    const draw = () => {
      if (!popup) return;
      popup.render(
        options.renderMenu !== undefined
          ? options.renderMenu({
              ...state,
              setActiveIndex: (index) => {
                state = { ...state, activeIndex: index };
                draw();
              },
              onPick: (item) => pick?.(item),
            })
          : createElement(SuggestionMenu, {
              items: state.items.map((item) => ({
                id: item.id,
                title: item.label,
                description: item.detail,
                icon: item.kind === "folder" ? "▸" : item.kind === "agent" ? "◈" : "▤",
                kind: "insert" as const,
                group: item.group ?? localize("editor.mention.defaultGroup", "Suggestions"),
              })),
              query: state.query,
              activeIndex: state.activeIndex,
              onHover: (index) => {
                state = { ...state, activeIndex: index };
                draw();
              },
              onPick: (command) => {
                const found = state.items.find((item) => item.id === command.id);
                if (found) pick?.(found);
              },
              emptyLabel: localize("editor.suggestion.empty", "No matching items"),
            }),
      );
    };

    const ensure = () => {
      if (popup) return popup;
      popup = createSuggestionPopup({
        createRenderer: (container) => {
          const root = createRoot(container);
          return { render: (node) => root.render(node), unmount: () => root.unmount() };
        },
      });
      return popup;
    };

    return {
      onStart(props: { items: EditorMentionItem[]; query: string; clientRect?: (() => DOMRect | null) | null; command: (item: EditorMentionItem) => void }) {
        const instance = ensure();
        pick = props.command;
        state = { items: props.items, query: props.query, activeIndex: 0, rect: props.clientRect?.() ?? null };
        draw();
        instance.position(state.rect);
      },
      onUpdate(props: { items: EditorMentionItem[]; query: string; clientRect?: (() => DOMRect | null) | null; command: (item: EditorMentionItem) => void }) {
        const instance = ensure();
        pick = props.command;
        state = {
          items: props.items,
          query: props.query,
          activeIndex: Math.min(state.activeIndex, Math.max(0, props.items.length - 1)),
          rect: props.clientRect?.() ?? null,
        };
        draw();
        instance.position(state.rect);
      },
      onKeyDown(props: { event: KeyboardEvent }) {
        const { event } = props;
        if (event.key === "Escape") {
          popup?.destroy();
          popup = null;
          return true;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const length = state.items.length;
          if (length === 0) return true;
          const delta = event.key === "ArrowDown" ? 1 : -1;
          state = { ...state, activeIndex: (state.activeIndex + delta + length) % length };
          draw();
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          const selected = state.items[state.activeIndex];
          if (!selected) return false;
          pick?.(selected);
          return true;
        }
        return false;
      },
      onExit() {
        popup?.destroy();
        popup = null;
        pick = null;
      },
    };
  };
}

export function createMentionExtensions(options: MentionExtensionOptions): Extensions {
  const char = options.char ?? "@";

  const mention = Mention.extend({ addProseMirrorPlugins: () => [] }).configure({
    HTMLAttributes: { class: "ob-editor-mention" },
  });

  const suggestion = Extension.create({
    name: "mentionSuggestion",
    addProseMirrorPlugins() {
      const config: Partial<SuggestionOptions<EditorMentionItem>> = {
        editor: this.editor,
        char,
        allowSpaces: false,
        items: async ({ query }) => {
          const items = await options.getItems(query);
          return filterMentionItems(items, query);
        },
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              {
                type: "mention",
                attrs: { id: props.id, label: props.label },
              },
              { type: "text", text: " " },
            ])
            .run();
          options.onSelect?.(props);
        },
        render: createMentionMenuRenderer(options),
      };
      return [Suggestion({ ...(config as SuggestionOptions<EditorMentionItem>) })];
    },
  });

  return [mention, suggestion];
}
