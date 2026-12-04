/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Code2, FileDiff, MessageSquare, Save, Sparkles, X } from "lucide-react";
import { MonacoCodePreview, MonacoDiffView } from "@ninide/ui-workbench";
import { setEditorTelemetry, useAgentRuntimeConfig } from "@ninide/ui-contract/pi-client";
import { codeLanguage } from "@ninide/platform/files/file-kind";
import { useWorkspaceTabsStore, type WorkspaceEditorTab } from "./workspaceTabsController";

interface WorkspaceEditorTabStripProps {
  hasSettingsTab: boolean;
  onSelectChat: () => void;
}

export function WorkspaceEditorTabStrip({
  hasSettingsTab,
  onSelectChat,
}: WorkspaceEditorTabStripProps) {
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeTabId = useWorkspaceTabsStore((s) => s.activeTabId);
  const setActiveTab = useWorkspaceTabsStore((s) => s.setActiveTab);
  const closeTab = useWorkspaceTabsStore((s) => s.closeTab);

  if (tabs.length === 0 || hasSettingsTab) return null;

  return (
    <div className="workspace-editor-tabs" role="tablist" aria-label="Workspace editor tabs">
      <div
        role="tab"
        tabIndex={0}
        aria-selected={activeTabId === null}
        className={
          "workspace-editor-tab" + (activeTabId === null ? " workspace-editor-tab--active" : "")
        }
        onClick={() => {
          setActiveTab(null);
          onSelectChat();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            setActiveTab(null);
            onSelectChat();
          }
        }}
      >
        <span className="workspace-editor-tab__label">
          <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Chat</span>
        </span>
      </div>
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        const dirty = tab.kind === "file" && tab.content !== tab.savedContent;
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            aria-selected={active}
            className={"workspace-editor-tab" + (active ? " workspace-editor-tab--active" : "")}
            title={tab.path}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setActiveTab(tab.id);
            }}
          >
            <span className="workspace-editor-tab__label">
              {tab.kind === "diff" ? (
                <FileDiff size={14} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Code2 size={14} strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {tab.title}
                {dirty ? " ●" : ""}
              </span>
            </span>
            <button
              type="button"
              className="workspace-editor-tab__close"
              onClick={(e) => {
                e.stopPropagation();
                closeTab(tab.id);
              }}
              aria-label={`Close ${tab.title}`}
              title={`Close ${tab.title}`}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function DiffLinesView({ patch }: { patch: string }) {
  if (!patch.trim()) {
    return <div className="workspace-editor-pane__empty">No uncommitted diff lines found.</div>;
  }
  const lines = patch.split(/\r?\n/);
  return (
    <pre className="workspace-diff-view">
      {lines.map((line, i) => {
        const cls = line.startsWith("+") && !line.startsWith("+++")
          ? "workspace-diff-line workspace-diff-line--add"
          : line.startsWith("-") && !line.startsWith("---")
            ? "workspace-diff-line workspace-diff-line--del"
            : line.startsWith("@@")
              ? "workspace-diff-line workspace-diff-line--hunk"
              : "workspace-diff-line";
        return (
          <div key={i} className={cls}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export function WorkspaceEditorPane({
  tab,
  cwd,
  onToast,
}: {
  tab: WorkspaceEditorTab;
  cwd?: string;
  onToast?: (msg: string) => void;
}) {
  const runtimeCfg = useAgentRuntimeConfig();
  const updateContent = useWorkspaceTabsStore((s) => s.updateContent);
  const saveTab = useWorkspaceTabsStore((s) => s.saveTab);
  const setActiveTab = useWorkspaceTabsStore((s) => s.setActiveTab);

  const dirty = tab.kind === "file" && tab.content !== tab.savedContent;

  const handleSave = async () => {
    const ok = await saveTab(tab.id, cwd);
    if (ok) onToast?.(`Saved ${tab.title}`);
  };

  const handleAskAi = (selectionText?: string, startLine?: number, endLine?: number) => {
    const snippet = selectionText?.trim();
    const loc = startLine ? ` (L${startLine}${endLine && endLine !== startLine ? `-${endLine}` : ""})` : "";
    const prompt = snippet
      ? `Regarding \`${tab.path}\`${loc}:\n\`\`\`${tab.language}\n${snippet}\n\`\`\`\n`
      : `Let's review \`${tab.path}\`. `;
    window.dispatchEvent(
      new CustomEvent("ninide:insert-composer-text", { detail: { text: prompt, append: true } }),
    );
    setActiveTab(null);
  };

  return (
    <div
      className="workspace-editor-pane"
      data-testid="workspace-editor-pane"
      data-inline-diffs={runtimeCfg.inlineDiffs ? "true" : "false"}
      data-themed-diff={runtimeCfg.themedDiffBackgrounds ? "true" : "false"}
    >
      <div className="workspace-editor-pane__header">
        <span className="workspace-editor-pane__path" title={tab.path}>
          {tab.path}
        </span>
        <div className="workspace-editor-pane__actions">
          <button
            type="button"
            className="workspace-editor-pane__btn"
            onClick={() => handleAskAi()}
            title="Send file reference to AI Chat"
          >
            <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Ask AI</span>
          </button>
          {tab.kind === "file" && (
            <button
              type="button"
              className="workspace-editor-pane__btn workspace-editor-pane__btn--primary"
              disabled={!dirty || tab.saving}
              onClick={() => void handleSave()}
              title="Save file (Ctrl+S)"
            >
              <Save size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{tab.saving ? "Saving…" : dirty ? "Save" : "Saved"}</span>
            </button>
          )}
        </div>
      </div>

      {tab.error ? (
        <div className="workspace-editor-pane__error">{tab.error}</div>
      ) : tab.loading ? (
        <div className="workspace-editor-pane__empty">Loading {tab.title}…</div>
      ) : tab.kind === "diff" ? (
        tab.originalContent !== undefined ? (
          <div className="workspace-editor-pane__editor">
            <MonacoDiffView
              original={tab.originalContent}
              modified={tab.content}
              filename={tab.path}
              language={codeLanguage(tab.path)}
              className="workspace-editor-pane__monaco"
            />
          </div>
        ) : (
          <DiffLinesView patch={tab.patch ?? ""} />
        )
      ) : (
        <div className="workspace-editor-pane__editor">
          <MonacoCodePreview
            value={tab.content}
            language={tab.language}
            filename={tab.path}
            readOnly={false}
            initialLine={tab.line}
            className="workspace-editor-pane__monaco"
            onChange={(next) => updateContent(tab.id, next)}
            onSave={() => void handleSave()}
            onSelectionAskAi={runtimeCfg.toolbarOnSelection ? (sel, start, end) => handleAskAi(sel, start, end) : undefined}
            onCursorChange={(info) => {
              void setEditorTelemetry({
                activeFile: tab.path,
                cursorLine: info.cursorLine,
                selectionPreview: info.selectionPreview,
              }).catch(() => undefined);
            }}
            onInlinePrompt={(promptText, selectionText, startLine, endLine) => {
              const formatted = `@${tab.path} (L${startLine}–L${endLine}): ${promptText}\n\`\`\`${tab.language}\n${selectionText}\n\`\`\``;
              window.dispatchEvent(
                new CustomEvent("ninide:insert-composer-text", {
                  detail: { text: formatted, append: true },
                }),
              );
              setActiveTab(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
