/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import {
  clearDiagnosticsLogs,
  exportDiagnosticsReport,
  fetchDiagnosticsReportText,
  fetchDiagnosticsSummary,
  openDiagnosticsFolder,
  type DiagnosticsSummaryResponse,
} from "@app/platform/electron-api";
import { setToast } from "@app/ui-state/toast-store";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import { RefreshCw, Copy, Download, FolderOpen, Trash2 } from "lucide-react";

export function DiagnosticsSettingsPanel() {
  const [summary, setSummary] = useState<DiagnosticsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "error" | "freeze">("all");
  const [copied, setCopied] = useState(false);
  const diagnosticsVersion = useLiveStatusStore((s) => s.diagnosticsVersion);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchDiagnosticsSummary(250);
      setSummary(next);
    } catch (err) {
      setToast(`Failed to load diagnostics: ${String(err)}`, { kind: "warning" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, diagnosticsVersion]);

  const handleCopyReport = useCallback(async () => {
    try {
      const text = await fetchDiagnosticsReportText(200);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
        setToast("Copied full diagnostic report to clipboard.", { kind: "info" });
      }
    } catch (err) {
      setToast(`Copy failed: ${String(err)}`, { kind: "warning" });
    }
  }, []);

  const handleExport = useCallback(async () => {
    try {
      const res = await exportDiagnosticsReport();
      if (res.ok && res.path) {
        setToast(`Saved diagnostic report (${Math.round((res.bytes ?? 0) / 1024)} KB)`);
      }
    } catch (err) {
      setToast(`Export failed: ${String(err)}`, { kind: "warning" });
    }
  }, []);

  const handleOpenFolder = useCallback(async () => {
    const res = await openDiagnosticsFolder();
    if (!res.ok) {
      setToast(res.error || "Logs folder unavailable", { kind: "warning" });
    }
  }, []);

  const handleClear = useCallback(async () => {
    try {
      const res = await clearDiagnosticsLogs();
      if (res.ok) {
        await reload();
        setToast("Cleared diagnostic logs and incident reports.");
      }
    } catch {
      // user canceled confirmation
    }
  }, [reload]);

  const filteredLines = (summary?.recentLines ?? []).filter((line) => {
    if (filter === "error") return /\[(ERROR|FATAL)\]/i.test(line);
    if (filter === "freeze") return /\[freeze\]|unresponsive|stalled/i.test(line);
    return true;
  });

  return (
    <div className="settings-section">
      <h2 className="settings-section__title">Diagnostics & Debug Logs</h2>
      <p className="settings-section__desc">
        Continuous crash, freeze, UI error, and agent diagnostics recorded automatically to disk for permanent troubleshooting.
      </p>

      <div className="settings-section__body">
        <div className="settings-row">
          <div className="settings-row__label">
            <span>Diagnostic Report & Folder</span>
            <span className="settings-row__hint">
              {summary?.diagnosticsLogPath ?? "Resolving logs path..."}
            </span>
          </div>
          <div className="settings-row__control" style={{ marginLeft: "auto", display: "flex", gap: "var(--wb-control-gap, 4px)", flexWrap: "nowrap" }}>
            <button type="button" className="settings-btn settings-btn--primary" onClick={() => void handleCopyReport()}>
              <Copy size={13} aria-hidden="true" />
              <span style={{ marginLeft: 4 }}>{copied ? "Copied" : "Copy Report"}</span>
            </button>
            <button type="button" className="settings-btn" onClick={() => void handleExport()}>
              <Download size={13} aria-hidden="true" />
              <span style={{ marginLeft: 4 }}>Export</span>
            </button>
            <button type="button" className="settings-btn" onClick={() => void handleOpenFolder()}>
              <FolderOpen size={13} aria-hidden="true" />
              <span style={{ marginLeft: 4 }}>Open Folder</span>
            </button>
            <button type="button" className="settings-btn" onClick={() => void reload()} disabled={loading}>
              <RefreshCw size={13} aria-hidden="true" />
            </button>
            <button type="button" className="settings-btn" onClick={() => void handleClear()} title="Clear logs">
              <Trash2 size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-row__label">
            <span>Recorded Crash / Freeze Incidents ({summary?.incidents.length ?? 0})</span>
            <span className="settings-row__hint">
              Saved individually under {summary?.incidentsDir ?? "logs/incidents"}
            </span>
          </div>
        </div>

        {summary && summary.incidents.length > 0 && (
          <div
            style={{
              maxHeight: 160,
              overflowY: "auto",
              border: "1px solid var(--wb-border-subtle)",
              borderRadius: "var(--wb-radius-md, 6px)",
              background: "var(--wb-card-bg)",
              padding: "8px 10px",
              marginBottom: 12,
              fontSize: "var(--wb-font-size-sm)",
            }}
          >
            {summary.incidents.slice(0, 12).map((inc) => (
              <div key={inc.id} style={{ padding: "4px 0", borderBottom: "1px solid var(--wb-border-subtle)" }}>
                <div style={{ fontWeight: 600, color: "var(--wb-text-strong)" }}>
                  [{inc.kind}] {inc.summary}
                </div>
                <div style={{ fontSize: "var(--wb-font-size-xs)", color: "var(--wb-text-secondary)" }}>
                  {inc.capturedAt}
                  {inc.activeTool ? ` | tool=${inc.activeTool}` : ""}
                  {inc.stallMs ? ` | blocked=${inc.stallMs}ms` : ""}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="settings-row" style={{ alignItems: "center" }}>
          <div className="settings-row__label">
            <span>Recent Flight Recorder Tail ({filteredLines.length})</span>
            <span className="settings-row__hint">Filter by errors/crashes or freezes/stalls</span>
          </div>
          <div className="settings-row__control" style={{ marginLeft: "auto", display: "flex", gap: "var(--wb-control-gap, 4px)" }}>
            {(["all", "error", "freeze"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={filter === tab ? "settings-btn settings-btn--primary" : "settings-btn"}
                onClick={() => setFilter(tab)}
              >
                {tab === "all" ? "All" : tab === "error" ? "Errors" : "Freezes"}
              </button>
            ))}
          </div>
        </div>

        <pre
          style={{
            margin: "6px 0 0",
            padding: "10px 12px",
            maxHeight: 280,
            overflow: "auto",
            border: "1px solid var(--wb-border-subtle)",
            borderRadius: "var(--wb-radius-md, 6px)",
            background: "var(--wb-card-bg)",
            color: "var(--wb-text-primary)",
            fontSize: "var(--wb-font-size-xs)",
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {filteredLines.length === 0
            ? "(No diagnostic log entries recorded yet)"
            : filteredLines.slice(-150).join("\n")}
        </pre>
      </div>
    </div>
  );
}
