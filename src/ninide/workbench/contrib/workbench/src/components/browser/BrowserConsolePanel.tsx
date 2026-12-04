/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { AlertTriangle, Copy, Info, ListFilter, XCircle } from "lucide-react";
import { Tooltip } from "@ninide/ui-primitives";
import type { BrowserConsoleLogEntry } from "../../controller/browserController";

interface BrowserConsolePanelProps {
  logs: readonly BrowserConsoleLogEntry[];
  onEval: (expression: string) => Promise<{ ok: boolean; output: string; isError: boolean }>;
}

const LEVEL_ICONS = {
  all: { label: "All console messages", Icon: ListFilter },
  error: { label: "Errors only", Icon: XCircle },
  warn: { label: "Warnings only", Icon: AlertTriangle },
  info: { label: "Info & log messages", Icon: Info },
} as const;

export function BrowserConsolePanel({ logs, onEval }: BrowserConsolePanelProps) {
  const [levelFilter, setLevelFilter] = useState<"all" | "error" | "warn" | "info">("all");
  const [query, setQuery] = useState("");
  const [expr, setExpr] = useState("");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [evaluating, setEvaluating] = useState(false);

  const visible = logs.filter((entry) => {
    if (levelFilter === "error" && entry.level !== "error") return false;
    if (levelFilter === "warn" && entry.level !== "warn") return false;
    if (levelFilter === "info" && (entry.level === "error" || entry.level === "warn")) return false;
    if (query.trim()) {
      const hay = `${entry.text ?? entry.message ?? ""} ${entry.source ?? ""}`.toLowerCase();
      if (!hay.includes(query.trim().toLowerCase())) return false;
    }
    return true;
  });

  const handleRun = async () => {
    const clean = expr.trim();
    if (!clean || evaluating) return;
    setEvaluating(true);
    setCmdHistory((prev) => [clean, ...prev].slice(0, 30));
    setHistIdx(-1);
    setExpr("");
    try {
      await onEval(clean);
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="browser-dev-panel">
      <div className="browser-dev-panel__toolbar">
        {(["all", "error", "warn", "info"] as const).map((lvl) => {
          const { label, Icon } = LEVEL_ICONS[lvl];
          return (
            <Tooltip key={lvl} content={label} side="top">
              <button
                type="button"
                className={`browser-icon-btn${levelFilter === lvl ? " browser-icon-btn--active" : ""}`}
                aria-label={label}
                onClick={() => setLevelFilter(lvl)}
              >
                <Icon size={12} />
              </button>
            </Tooltip>
          );
        })}

        <input
          type="text"
          className="browser-dev-panel__input"
          placeholder="Filter console..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <Tooltip content="Copy visible logs" side="top">
          <button
            type="button"
            className="browser-icon-btn"
            aria-label="Copy visible logs"
            disabled={visible.length === 0}
            onClick={() => {
              const txt = visible.map((v) => `[${v.level.toUpperCase()}] ${v.text ?? v.message ?? ""}`).join("\n");
              navigator.clipboard?.writeText(txt).catch(() => {});
            }}
          >
            <Copy size={12} />
          </button>
        </Tooltip>
      </div>

      <div className="browser-dev-panel__scroll">
        {visible.length === 0 ? (
          <div className="browser-preview__console-empty">No console messages match filter.</div>
        ) : (
          visible.map((entry) => (
            <div key={entry.id} className={`browser-preview__console-row browser-preview__console-row--${entry.level}`}>
              <span className="browser-preview__console-time">{entry.level.toUpperCase()}</span>
              <span className="browser-preview__console-msg">
                {entry.text ?? entry.message}
                {entry.source ? ` (${entry.source}${entry.line ? `:${entry.line}` : ""})` : ""}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="browser-console-repl">
        <span className="browser-console-repl__prompt">&gt;</span>
        <input
          type="text"
          className="browser-console-repl__input"
          placeholder="Evaluate JavaScript in active page (Enter to run, Up/Down history)..."
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleRun();
            } else if (e.key === "ArrowUp" && cmdHistory.length > 0) {
              e.preventDefault();
              const nextIdx = Math.min(cmdHistory.length - 1, histIdx + 1);
              setHistIdx(nextIdx);
              setExpr(cmdHistory[nextIdx] ?? "");
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              if (histIdx <= 0) {
                setHistIdx(-1);
                setExpr("");
              } else {
                const nextIdx = histIdx - 1;
                setHistIdx(nextIdx);
                setExpr(cmdHistory[nextIdx] ?? "");
              }
            }
          }}
        />
      </div>
    </div>
  );
}
