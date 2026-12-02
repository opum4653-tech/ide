/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import { ChevronLeftIcon } from "@ninide/ui-primitives/icons";
import { mcpConfigPath, mcpConfigRead, mcpConfigSave } from "@ninide/ui-contract/pi-client";
import { useSessionStore } from "@ninide/ui-state/session-store";
import { confirm } from "@ninide/platform/electron-api";

const EMPTY = "{\n  \"mcpServers\": {}\n}";

export function McpConfigEditor({
  onBack, onSaved, onToast,
}: {
  onBack: () => void;
  onSaved?: () => void;
  onToast?: (m: string) => void;
}) {
  const [filePath, setFilePath] = useState("");
  const [content, setContent] = useState("");
  const [original, setOriginal] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const gutterRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const [p, file] = await Promise.all([mcpConfigPath(), mcpConfigRead()]);
        setFilePath(p || file.filePath);
        setContent(file.content || EMPTY);
        setOriginal(file.content || EMPTY);
      } catch (e) {
        onToast?.(localize("experts.mcp.readConfigFailed", "Failed to read config: {0}", String(e).replace(/^Error:\s*/, "")));
        setContent(EMPTY);
        setOriginal(EMPTY);
      } finally {
        setLoading(false);
      }
    })();
  }, [onToast]);

  const hasChanges = content !== original;
  const lineCount = content.split("\n").length;

  const syncGutter = () => {
    if (gutterRef.current && taRef.current) gutterRef.current.scrollTop = taRef.current.scrollTop;
  };

  const doBack = async () => {
    if (hasChanges && !await confirm(localize("experts.mcp.discardConfirm", "You have unsaved changes. Discard them?"), { tone: "warning" })) return;
    onBack();
  };

  const doSave = async () => {
    const trimmed = content.trim();
    if (trimmed) {
      try { JSON.parse(trimmed); }
      catch (e) { setError(localize("experts.mcp.invalidJson", "Invalid JSON: {0}", (e as Error).message)); return; }
    }
    setError("");
    setSaving(true);
    try {

      await mcpConfigSave(content, useSessionStore.getState().sessionId ?? undefined);
      setOriginal(content);
      onToast?.(localize("experts.mcp.syncing", "Saved; syncing to MCP service…"));
      onSaved?.();
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mcp-editor">
      <div className="mcp-editor-head">
        <button type="button" className="mcp-editor-back" onClick={doBack}>
          <ChevronLeftIcon size="sm" /><span>{localize("experts.mcp.backToList", "Back to MCP List")}</span>
        </button>
        <div className="mcp-editor-actions">
          <button type="button" className="um-btn um-btn--grey" onClick={doBack}>{localize("common.cancel", "Cancel")}</button>
          <button type="button" className="um-btn um-btn--primary"
            disabled={!hasChanges || saving} onClick={doSave}>
            {saving ? localize("common.saving", "Saving…") : localize("common.save", "Save")}
          </button>
        </div>
      </div>
      <div className="mcp-editor-path">
        <span className="mcp-editor-path-label">{localize("experts.mcp.configPath", "Config File Path")}</span>
        <span className="mcp-editor-path-value">{filePath}</span>
        {hasChanges && <span className="mcp-editor-unsaved">{localize("experts.mcp.unsaved", "Unsaved")}</span>}
      </div>
      <div className="mcp-editor-body">
        {loading ? (
          <div className="ec-loading" role="status" aria-busy="true">
            <Skeleton count={8} height={18} />
          </div>
        ) : (
          <div className="mcp-code">
            <div ref={gutterRef} className="mcp-code-gutter" aria-hidden>
              {Array.from({ length: lineCount }, (_, i) => (
                <div key={i} className="mcp-code-ln">{i + 1}</div>
              ))}
            </div>
            <textarea
              ref={taRef}
              className="mcp-code-input"
              spellCheck={false}
              value={content}
              onScroll={syncGutter}
              onChange={(e) => { setContent(e.target.value); setError(""); }}
            />
          </div>
        )}
        {error && <div className="mcp-editor-error">{error}</div>}
      </div>
    </div>
  );
}
