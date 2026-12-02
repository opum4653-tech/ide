/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RendererSlotView } from "@ninide/ui-workbench";

export interface PluginToolbarContribution {
  id: string;
  payload: {
    hidden?: boolean;
    label?: string;
    title?: string;
    description?: string;
    insertText?: string;
    placeholder?: string;
    onActivate?: () => void;
  };
}

export interface PluginToolbarAction {
  id: string;
  label: string;
  icon?: React.ReactNode;
  description?: string;
  insertText?: string;
  placeholder?: string;
  onClick?: (ctx: { insertText: (text: string) => void }) => void;
  onActivate?: () => void;
}

export interface PluginToolbarSlotEntry {
   
  component: React.ComponentType<unknown>;
  options: {
    id?: string;
    key?: string;
    name?: string;
  };
}

export interface PluginToolbarProps {
  contributions: readonly PluginToolbarContribution[];
  slots: readonly PluginToolbarSlotEntry[];
  toolbarActions: readonly PluginToolbarAction[];
   
  updateText: (next: string | ((prev: string) => string)) => void;
   
  textareaRef: { current: HTMLTextAreaElement | null };
   
  onPlaceholder?: (label: string) => void;
}

export function PluginToolbar(props: PluginToolbarProps) {
  const { contributions, slots, toolbarActions, updateText, textareaRef, onPlaceholder } = props;
  return (
    <>
      {contributions.map((contribution) => {
        const payload = contribution.payload;
         
        if (payload.hidden === true) return null;
        const label = payload.label ?? payload.title ?? contribution.id;
        return (
          <button
            key={contribution.id}
            type="button"
            className="wb-composer__plugin-action"
            title={payload.description ?? label}
            onClick={(event) => {
              event.stopPropagation();
              if (payload.insertText !== undefined) {
                updateText((prev) => {
                  const prefix = prev === "" || prev.endsWith(" ") ? "" : " ";
                  return prev + prefix + payload.insertText;
                });
                requestAnimationFrame(() => textareaRef.current?.focus());
              }
              if (payload.placeholder) onPlaceholder?.(payload.placeholder);
              if (typeof payload.onActivate === "function") payload.onActivate();
            }}
          >
            {label}
          </button>
        );
      })}
      {slots.map((entry) => (
        <RendererSlotView
          key={String(entry.options.id ?? entry.options.key ?? entry.options.name)}
          entry={entry}
          className="wb-composer__plugin-action"
        />
      ))}
      {null}
      {toolbarActions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="wb-composer__plugin-action"
          title={action.description ?? action.label}
          onClick={(event) => {
            event.stopPropagation();
            const insert = (snippet: string) => {
              updateText((prev) => {
                const prefix = prev === "" || prev.endsWith(" ") ? "" : " ";
                return prev + prefix + snippet;
              });
              requestAnimationFrame(() => textareaRef.current?.focus());
            };
            if (action.insertText !== undefined) insert(action.insertText);
            if (action.placeholder) onPlaceholder?.(action.placeholder);
            action.onClick?.({ insertText: insert });
            action.onActivate?.();
          }}
        >
          {action.icon ? <span aria-hidden="true">{action.icon}</span> : null}
          {action.label}
        </button>
      ))}
    </>
  );
}
