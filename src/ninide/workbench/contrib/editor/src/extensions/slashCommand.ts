/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Extension } from "@tiptap/core";
import { localize } from "@ninide/nls";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { createRoot } from "react-dom/client";
import { createElement, type ReactNode } from "react";
import {
  DEFAULT_SLASH_COMMANDS,
  filterSlashCommands,
  type EditorSlashCommand,
} from "../lib/slashCommand";
import { createSuggestionPopup } from "../lib/suggestionPopup";
import { SuggestionMenu } from "../components/SuggestionMenu";
import { applySlashCommand, type SlashCommandEnv } from "./applySlashCommand";

export interface SlashCommandMenuState {
  items: EditorSlashCommand[];
  query: string;
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  onPick: (command: EditorSlashCommand) => void;
   
  rect: DOMRect | null;
}

export interface SlashCommandSuggestionProps {
  items: EditorSlashCommand[];
  query: string;
  clientRect?: (() => DOMRect | null) | null;
  command: (command: EditorSlashCommand) => void;
}

export interface SlashCommandExtensionOptions {
   
  commands?: readonly EditorSlashCommand[];
   
  getItems?: (query: string) => EditorSlashCommand[] | Promise<EditorSlashCommand[]>;
   
  renderMenu?: (state: SlashCommandMenuState) => ReactNode;
   
  env?: SlashCommandEnv;
   
  char?: string;
   
  onSelect?: (command: EditorSlashCommand) => void;
}

export function createSlashCommandMenuRenderer(
  options: SlashCommandExtensionOptions = {},
): () => {
  onStart: (props: SlashCommandSuggestionProps) => void;
  onUpdate: (props: SlashCommandSuggestionProps) => void;
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
  onExit: () => void;
} {
  return () => {
    let popup: ReturnType<typeof createSuggestionPopup> | null = null;
    let state: SlashCommandMenuState = {
      items: [],
      query: "",
      activeIndex: 0,
      setActiveIndex: () => {},
      onPick: () => {},
      rect: null,
    };
    let pick: ((command: EditorSlashCommand) => void) | null = null;

    const draw = () => {
      if (!popup) return;
      const node =
        options.renderMenu !== undefined
          ? options.renderMenu(state)
          : createElement(SuggestionMenu, {
              items: state.items,
              query: state.query,
              activeIndex: state.activeIndex,
              onHover: state.setActiveIndex,
              onPick: state.onPick,
              emptyLabel: localize("editor.slashCommand.empty", "No matching commands"),
            });
      popup.render(node);
    };

    const ensure = () => {
      if (popup) return popup;
      popup = createSuggestionPopup({
        createRenderer: (container) => {
          const root = createRoot(container);
          return {
            render: (node) => root.render(node),
            unmount: () => root.unmount(),
          };
        },
      });
      return popup;
    };

    return {
      onStart(props) {
        const instance = ensure();
        pick = (command) => props.command(command);
        state = {
          items: props.items,
          query: props.query,
          activeIndex: 0,
          setActiveIndex: (index) => {
            state = { ...state, activeIndex: index };
            draw();
          },
          onPick: (command) => pick?.(command),
          rect: props.clientRect?.() ?? null,
        };
        draw();
        instance.position(state.rect);
      },
      onUpdate(props) {
        const instance = ensure();
        pick = (command) => props.command(command);
        const activeIndex = Math.min(state.activeIndex, Math.max(0, props.items.length - 1));
        state = {
          ...state,
          items: props.items,
          query: props.query,
          activeIndex,
          rect: props.clientRect?.() ?? null,
        };
        draw();
        instance.position(state.rect);
      },
      onKeyDown(props) {
        const { event } = props;
        if (event.key === "Escape") {
          popup?.destroy();
          popup = null;
          return true;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const delta = event.key === "ArrowDown" ? 1 : -1;
          const length = state.items.length;
          if (length === 0) return true;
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

export function createSlashCommandExtension(
  options: SlashCommandExtensionOptions = {},
): Extension {
  const commands = options.commands ?? DEFAULT_SLASH_COMMANDS;
  const char = options.char ?? "/";

  return Extension.create({
    name: "slashCommand",

    addProseMirrorPlugins() {
      const editor = this.editor;
      const suggestion: Partial<SuggestionOptions<EditorSlashCommand>> = {
        editor,

        pluginKey: new PluginKey("obSlashCommand"),
        char,
        allowSpaces: false,
        startOfLine: false,
        items: async ({ query }) => {
          if (options.getItems) {
            try {
              const remote = await options.getItems(query);
              if (remote.length > 0) return filterSlashCommands(remote, query);
            } catch {
               
            }
          }
          return filterSlashCommands(commands, query);
        },
        command: ({ editor: target, range, props }) => {
          applySlashCommand(target, props, range, options.env);
          options.onSelect?.(props);
        },
        render: createSlashCommandMenuRenderer(options),
      };
      return [Suggestion({ ...(suggestion as SuggestionOptions<EditorSlashCommand>) })];
    },
  });
}
