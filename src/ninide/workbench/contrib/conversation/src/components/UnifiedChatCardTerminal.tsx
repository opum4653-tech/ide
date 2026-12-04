/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import type { DiffContent } from "@ninide/shared-types";
import { checkCommandRisk, riskLabel } from "@ninide/platform/security/command-risk";
import type { PrecheckResult } from "@ninide/platform/security/sandbox-guard";
import {
  computeUnifiedDiff,
  hunksToUnifiedLines,
  parsePatchToDiffLines,
  summarizeDiff,
  type DiffLine,
} from "@ninide/platform/files/unified-diff";
import { AlertTriangle, Shield } from "lucide-react";
import type { NormalizedTerminalInvocation } from "../controller/toolInvocation";
import { AnsiText } from "./AnsiText";

export const OUTPUT_COLLAPSE_LINE_LIMIT = 14;

export function InlineCardApproval({
  title,
  allowAlways,
  busy,
  commandHint,
  onResolve,
}: {
  title: string;
  allowAlways: boolean;
  busy: boolean;
  commandHint?: string;
  onResolve: (cancelled: boolean, kind: "allow" | "allow_always" | "deny") => Promise<void>;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const compactHint = commandHint
    ? commandHint.length > 44 ? `${commandHint.slice(0, 41)}...` : commandHint
    : undefined;

  return (
    <div className="chat-card__approval" data-testid="chat-card-inline-approval">
      <div className="chat-card__approval-info">
        <span className="chat-card__approval-label">{title}</span>
        {commandHint && (
          <code className="chat-card__approval-preview" title={commandHint}>
            {commandHint}
          </code>
        )}
      </div>
      <div className="chat-card__approval-actions">
        <div className="chat-card__approval-split">
          <button
            type="button"
            className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-btn--split-main"
            disabled={busy}
            onClick={() => {
              setMenuOpen(false);
              void onResolve(false, "allow");
            }}
          >
            Allow
          </button>
          {allowAlways && (
            <button
              type="button"
              className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-caret"
              disabled={busy}
              aria-label="More allow options"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className="codicon codicon-chevron-down" aria-hidden="true" />
            </button>
          )}
          {menuOpen && allowAlways && (
            <div className="chat-card__approval-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="chat-card__approval-item"
                onClick={() => {
                  setMenuOpen(false);
                  void onResolve(false, "allow");
                }}
              >
                Allow in This Session
              </button>
              <button
                type="button"
                role="menuitem"
                className="chat-card__approval-item"
                onClick={() => {
                  setMenuOpen(false);
                  void onResolve(false, "allow_always");
                }}
              >
                {compactHint ? `Always Allow "${compactHint}"` : "Always Allow in Workspace"}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="chat-card__approval-btn chat-card__approval-btn--deny"
          disabled={busy}
          onClick={() => {
            setMenuOpen(false);
            void onResolve(true, "deny");
          }}
        >
          Deny
        </button>
      </div>
    </div>
  );
}

export function TerminalToolCardBody({
  termInfo,
  risk,
  sandbox,
  pendingMatchesCard,
  pendingTitle,
  allowAlways,
  approvalBusy,
  commandHint,
  onResolve,
  visibleOutputText,
  isLongOutput,
  fullOutput,
  totalLines,
  onToggleFullOutput,
}: {
  termInfo: NormalizedTerminalInvocation;
  risk: ReturnType<typeof checkCommandRisk> | null;
  sandbox: PrecheckResult | null;
  pendingMatchesCard: boolean;
  pendingTitle: string;
  allowAlways: boolean;
  approvalBusy: boolean;
  commandHint?: string;
  onResolve: (cancelled: boolean, kind: "allow" | "allow_always" | "deny") => Promise<void>;
  visibleOutputText: string;
  isLongOutput: boolean;
  fullOutput: boolean;
  totalLines: number;
  onToggleFullOutput: () => void;
}) {
  return (
    <div className="chat-card__terminal">
      {((risk && risk.level !== "low") || sandbox?.action === "deny") && (
        <div className="chat-card__risks">
          {risk && risk.level !== "low" && (
            <span
              className={risk.level === "high" ? "cmd-risk cmd-risk--high" : "cmd-risk cmd-risk--medium"}
              role="status"
            >
              <AlertTriangle size={12} aria-hidden="true" /> {riskLabel(risk.level)}
            </span>
          )}
          {sandbox?.action === "deny" && (
            <span
              className="cmd-risk cmd-risk--high"
              role="status"
              title={`Protected path: ${sandbox.reason} (${sandbox.target})`}
            >
              <Shield size={12} aria-hidden="true" /> Protected path
            </span>
          )}
        </div>
      )}
      {pendingMatchesCard && (
        <InlineCardApproval
          title={pendingTitle}
          allowAlways={allowAlways}
          busy={approvalBusy}
          commandHint={commandHint}
          onResolve={onResolve}
        />
      )}

      {termInfo.outputText ? (
        <div className="chat-card__output-wrap">
          <pre
            className="chat-card__output"
            data-testid="terminal-card-output"
          >
            <AnsiText text={visibleOutputText} />
          </pre>
          {isLongOutput && (
            <button
              type="button"
              className="chat-card__more-btn"
              onClick={onToggleFullOutput}
            >
              {fullOutput
                ? "Show fewer lines"
                : `Show all ${totalLines} lines`}
            </button>
          )}
        </div>
      ) : termInfo.isRunning ? (
        <div className="chat-card__muted">Waiting for terminal output…</div>
      ) : (
        <div className="chat-card__muted">No output</div>
      )}
    </div>
  );
}

export function DiffView({
  diff,
  onOpenPath,
}: {
  diff: DiffContent["diff"];
  onOpenPath?: (path: string) => void;
}) {
  const path = diff.path || "";
  const oldText = diff.old ?? "";
  const newText = diff.new ?? "";

  let lines: DiffLine[];
  if (diff.patch && diff.patch.trim()) {
    lines = parsePatchToDiffLines(diff.patch);
  } else if (diff.hunks && diff.hunks.length && !oldText && !newText) {
    lines = hunksToUnifiedLines(diff.hunks);
  } else {
    lines = computeUnifiedDiff(oldText, newText, 3);
  }

  const computed = summarizeDiff(lines);
  const summary = {
    added: typeof diff.added === "number" ? diff.added : computed.added,
    removed: typeof diff.removed === "number" ? diff.removed : computed.removed,
  };

  const pathEl = path ? (
    <button
      type="button"
      className="diff__path diff__path--clickable"
      onClick={() => onOpenPath?.(path)}
      title={`Open: ${path}`}
    >
      {path}
    </button>
  ) : (
    <div className="diff__path">(unknown path)</div>
  );

  return (
    <div className="diff">
      {pathEl}
      {lines.length > 0 && (
        <div className="diff__stats">
          <span className="diff__stats-add">+{summary.added}</span>
          <span className="diff__stats-del">-{summary.removed}</span>
        </div>
      )}
      <pre className="diff__body">
        {lines.map((l, i) => (
          <div key={i} className={`diff__line diff__line--${l.kind}`}>
            <span className="diff__line-num">
              {l.kind === "hunk" ? "···" : l.kind === "del" ? (l.oldLine ?? "") : (l.newLine ?? l.oldLine ?? "")}
            </span>
            <span className="diff__line-prefix">
              {l.kind === "add" ? "+" : l.kind === "del" ? "-" : " "}
            </span>
            <span className="diff__line-text">{l.text}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}
