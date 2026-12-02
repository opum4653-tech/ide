/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
import { ListTodo } from "lucide-react";
import { localize } from "@ninide/nls";
import { groupSlashCommands, type EditorSlashCommand } from "../lib/slashCommand";
import styles from "../styles/SuggestionMenu.module.css";

export interface SuggestionMenuProps {
  items: readonly EditorSlashCommand[];
  query: string;
  activeIndex: number;
  onHover: (index: number) => void;
  onPick: (command: EditorSlashCommand) => void;
   
  emptyLabel?: string;
   
  grouped?: boolean;
  className?: string;
}

export function SuggestionMenu({
  items,
  query,
  activeIndex,
  onHover,
  onPick,
  emptyLabel = localize("editor.suggestion.empty", "No matching items"),
  grouped = true,
  className,
}: SuggestionMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-index="${activeIndex}"]`,
    );
    node?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  if (items.length === 0) {
    return (
      <div
        className={[styles.menu, className].filter(Boolean).join(" ")}
        role="listbox"
        aria-label={localize("editor.suggestion.ariaLabel", "Command suggestions")}
      >
        <div className={styles.empty}>{emptyLabel}</div>
      </div>
    );
  }

  let flatIndex = -1;
  const groups = grouped
    ? groupSlashCommands(items)
    : [{ group: "", commands: [...items] }];

  return (
    <div
      ref={listRef}
      className={[styles.menu, className].filter(Boolean).join(" ")}
      role="listbox"
      aria-label={localize("editor.suggestion.ariaLabel", "Command suggestions")}
      data-query={query}
    >
      {groups.map((group) => (
        <div className={styles.group} key={group.group || "__flat"}>
          {group.group ? <div className={styles.groupTitle}>{group.group}</div> : null}
          {group.commands.map((command) => {
            flatIndex += 1;
            const index = flatIndex;
            const active = index === activeIndex;
            return (
              <button
                type="button"
                key={command.id}
                data-index={index}
                role="option"
                aria-selected={active}
                className={active ? `${styles.item} ${styles.itemActive}` : styles.item}
                onMouseEnter={() => onHover(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(command)}
              >
                <span className={styles.icon} aria-hidden>
                  {command.icon === "Task" ? <ListTodo size={16} /> : command.icon}
                </span>
                <span className={styles.text}>
                  <span className={styles.title}>{command.title}</span>
                  {command.description ? (
                    <span className={styles.description}>{command.description}</span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
