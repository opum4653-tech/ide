/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { Code2, FileDiff, X } from "lucide-react";
import { ModalShell } from "@app/dialogs";
import { useWorkspaceTabsStore } from "./workspaceTabsController";

export interface OpenedEditorsModalProps {
  open: boolean;
  onClose: () => void;
}

export function OpenedEditorsModal({ open, onClose }: OpenedEditorsModalProps) {
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeTabId = useWorkspaceTabsStore((s) => s.activeTabId);
  const setActiveTab = useWorkspaceTabsStore((s) => s.setActiveTab);
  const closeTab = useWorkspaceTabsStore((s) => s.closeTab);
  const promoteTab = useWorkspaceTabsStore((s) => s.promoteTab);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const filteredTabs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.path.toLowerCase().includes(q),
    );
  }, [tabs, query]);

  return (
    <ModalShell
      open={open}
      size="md"
      ariaLabel="Opened Editors"
      className="wb-quick-input"
      onClose={onClose}
    >
      <div className="wb-quick-input__container" data-testid="opened-editors-modal">
        <div className="wb-quick-input__header">
          <input
            type="text"
            className="wb-quick-input__box"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "Enter" && filteredTabs.length > 0) {
                e.preventDefault();
                setActiveTab(filteredTabs[0]!.id);
                onClose();
              }
            }}
            placeholder="Filter opened editors by name or path…"
            aria-label="Filter opened editors"
            data-testid="opened-editors-filter"
          />
          <button
            type="button"
            className="session-review-panel__close"
            onClick={onClose}
            aria-label="Close opened editors"
            title="Close"
          >
            <X size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="wb-quick-input__list" role="listbox" aria-label="Opened editors list">
          {filteredTabs.length === 0 ? (
            <div className="wb-quick-input__message" data-testid="opened-editors-empty">
              {tabs.length === 0 ? "No opened editors." : "No matching opened editors."}
            </div>
          ) : (
            filteredTabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              const isDirty = tab.kind === "file" && tab.content !== tab.savedContent;
              return (
                <div
                  key={tab.id}
                  role="option"
                  aria-selected={isActive}
                  className={
                    "app-dropdown__item wb-opened-editor-row" +
                    (isActive ? " app-dropdown__item--active" : "")
                  }
                  data-testid={`opened-editor-row-${tab.id}`}
                >
                  <button
                    type="button"
                    className="wb-opened-editor-row__trigger"
                    onClick={() => {
                      setActiveTab(tab.id);
                      onClose();
                    }}
                    onDoubleClick={() => {
                      promoteTab(tab.id);
                      setActiveTab(tab.id);
                      onClose();
                    }}
                  >
                    <span className="app-dropdown__item-icon" aria-hidden="true">
                      {tab.kind === "diff" ? (
                        <FileDiff size={14} strokeWidth={1.75} />
                      ) : (
                        <Code2 size={14} strokeWidth={1.75} />
                      )}
                    </span>
                    <span
                      className={
                        "app-dropdown__item-label" +
                        (tab.isPreview ? " wb-opened-editor-row__label--preview" : "")
                      }
                    >
                      {tab.title}
                      {isDirty ? " ●" : ""}
                    </span>
                    <span className="wb-quick-input__row-detail" title={tab.path}>
                      {tab.path}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="session-review-panel__close"
                    aria-label={`Close ${tab.title}`}
                    title={`Close ${tab.title}`}
                    data-testid={`opened-editor-close-${tab.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                  >
                    <X size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalShell>
  );
}
