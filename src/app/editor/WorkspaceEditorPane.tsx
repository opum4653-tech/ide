/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { parsePatch } from "diff";
import { Check, Code2, FileDiff, MessageSquare, Save, Sparkles, X } from "lucide-react";
import { FilePreview, MonacoCodePreview, MonacoDiffView } from "@app/workbench";
import { MarkdownWidget } from "@app/markdown";
import {
  isBrainArtifactPath,
  requestEditorInlineCompletion,
  runEditorInlineEdit,
  setEditorTelemetry,
  useAgentRuntimeConfig,
} from "@app/contract/ninsorAgentClient";
import { useSessionStore } from "@app/state/sessionStore";
import { codeLanguage, detectPreviewKind, isTextEditableKind } from "@app/platform/files/fileKind";
import { ArtifactPlanBar } from "./ArtifactPlanBar";
import { MarkdownFilePreview } from "./MarkdownFilePreview";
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
            title={tab.isBrainArtifact ? tab.title : tab.path}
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

function reconstructDiffPair(patch: string): { original: string; modified: string } | null {
  if (!patch.trim()) return null;
  try {
    const parsed = parsePatch(patch);
    const original: string[] = [];
    const modified: string[] = [];
    for (const file of parsed) {
      for (const hunk of file.hunks) {
        for (const line of hunk.lines) {
          if (line.startsWith("-")) original.push(line.slice(1));
          else if (line.startsWith("+")) modified.push(line.slice(1));
          else {
            const ctx = line.startsWith(" ") ? line.slice(1) : line;
            original.push(ctx);
            modified.push(ctx);
          }
        }
      }
    }
    if (original.length === 0 && modified.length === 0) return null;
    return { original: original.join("\n"), modified: modified.join("\n") };
  } catch {
    return null;
  }
}

export function WorkspaceEditorPane({
  tab,
  cwd,
  onClose,
  onToast,
}: {
  tab: WorkspaceEditorTab;
  cwd?: string;
  onClose?: () => void;
  onToast?: (msg: string) => void;
}) {
  const runtimeCfg = useAgentRuntimeConfig();
  const proposal = useSessionStore((s) => (s.sessionId ? s.planProposals[s.sessionId] : undefined));
  const updateContent = useWorkspaceTabsStore((s) => s.updateContent);
  const saveTab = useWorkspaceTabsStore((s) => s.saveTab);
  const setActiveTab = useWorkspaceTabsStore((s) => s.setActiveTab);

  const dirty = tab.kind === "file" && tab.content !== tab.savedContent;
  const previewKind = tab.kind === "file" ? detectPreviewKind(tab.path) : "code";
  const isMarkdownFile = tab.kind === "file" && previewKind === "markdown";
  const isBrainDoc =
    tab.kind === "file" &&
    (Boolean(tab.isBrainArtifact) || isBrainArtifactPath(tab.path) || proposal?.planFilePath === tab.path);
  const isBrainHtmlWidget = isBrainDoc && /\.(html?|svg)$/i.test(tab.path);
  const isBinaryOrMediaFile =
    tab.kind === "file" && !isBrainHtmlWidget && !isTextEditableKind(previewKind);
  const docTheme =
    typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark"
      ? "dark"
      : "light";
  const [inlineDiff, setInlineDiff] = useState<{
    original: string;
    modified: string;
    label: string;
  } | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);

  useEffect(() => {
    setInlineDiff(null);
    setInlineBusy(false);
  }, [tab.id]);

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
      new CustomEvent("app:insert-composer-text", { detail: { text: prompt, append: true } }),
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
      {isBrainDoc ? (
        <ArtifactPlanBar
          tab={tab}
          cwd={cwd}
          onClose={onClose}
          onToast={onToast}
        />
      ) : (
        <div className="workspace-editor-pane__header">
          <span className="workspace-editor-pane__path" title={isMarkdownFile ? tab.title : tab.path}>
            {isMarkdownFile ? tab.title : tab.path}
          </span>
          <div className="workspace-editor-pane__actions">
            {inlineDiff ? (
              <>
                <button
                  type="button"
                  className="workspace-editor-pane__btn workspace-editor-pane__btn--primary"
                  onClick={() => {
                    updateContent(tab.id, inlineDiff.modified);
                    setInlineDiff(null);
                    onToast?.(`Applied inline edit (${inlineDiff.label})`);
                  }}
                  title="Apply inline AI diff"
                >
                  <Check size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Apply</span>
                </button>
                <button
                  type="button"
                  className="workspace-editor-pane__btn"
                  onClick={() => setInlineDiff(null)}
                  title="Discard inline AI diff"
                >
                  <X size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Discard</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="workspace-editor-pane__btn"
                disabled={inlineBusy}
                onClick={() => handleAskAi()}
                title="Send file reference to AI Chat"
              >
                <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>{inlineBusy ? "Editing…" : "Ask AI"}</span>
              </button>
            )}
            {tab.kind === "file" && !isMarkdownFile && !isBinaryOrMediaFile && !inlineDiff && (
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
            {onClose && (
              <button
                type="button"
                className="session-review-panel__close"
                onClick={onClose}
                aria-label={`Close ${tab.title}`}
                title={`Close ${tab.title}`}
                data-testid="workspace-editor-close"
              >
                <X size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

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
        ) : (() => {
          const pair = reconstructDiffPair(tab.patch ?? "");
          return pair ? (
            <div className="workspace-editor-pane__editor">
              <MonacoDiffView
                original={pair.original}
                modified={pair.modified}
                filename={tab.path}
                language={codeLanguage(tab.path)}
                className="workspace-editor-pane__monaco"
              />
            </div>
          ) : (
            <div className="workspace-editor-pane__empty">No uncommitted diff lines found.</div>
          );
        })()
      ) : inlineDiff ? (
        <div className="workspace-editor-pane__editor">
          <MonacoDiffView
            original={inlineDiff.original}
            modified={inlineDiff.modified}
            filename={tab.path}
            language={tab.language}
            className="workspace-editor-pane__monaco"
          />
        </div>
      ) : isBrainHtmlWidget ? (
        <div className="workspace-markdown-preview" data-testid="workspace-widget-preview">
          <MarkdownWidget html={tab.content} title={tab.title} theme={docTheme} inline={false} />
        </div>
      ) : isMarkdownFile ? (
        <MarkdownFilePreview
          path={tab.path}
          content={tab.content}
          cwd={cwd}
          onToast={onToast}
        />
      ) : isBinaryOrMediaFile ? (
        <div className="workspace-editor-pane__preview" data-testid="workspace-media-preview">
          <FilePreview filename={tab.title} content={tab.content} onCopyText={(t) => void navigator.clipboard?.writeText(t)} />
        </div>
      ) : (
        <div className="workspace-editor-pane__editor">
          <MonacoCodePreview
            value={tab.content}
            language={tab.language}
            filename={tab.path}
            readOnly={false}
            initialLine={tab.line}
            initialEndLine={tab.endLine}
            selectionNonce={tab.selectionNonce}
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
              setInlineBusy(true);
              void runEditorInlineEdit({
                path: tab.path,
                language: tab.language,
                content: tab.content,
                selectionText,
                startLine,
                endLine,
                instruction: promptText,
              })
                .then((res) => {
                  setInlineDiff({
                    original: res.originalContent,
                    modified: res.modifiedContent,
                    label: `L${startLine}–L${endLine}`,
                  });
                })
                .catch((err) => {
                  onToast?.(
                    `Inline edit unavailable: ${err instanceof Error ? err.message : String(err)}`,
                  );
                })
                .finally(() => {
                  setInlineBusy(false);
                });
            }}
            onInlineCompletion={async ({ filename: reqFile, language: reqLang, value: reqVal, cursorLine, cursorColumn }) => {
              const res = await requestEditorInlineCompletion({
                path: reqFile || tab.path,
                language: reqLang,
                content: reqVal,
                cursorLine,
                cursorColumn,
              }).catch(() => null);
              return res?.completion || null;
            }}
          />
        </div>
      )}
    </div>
  );
}
