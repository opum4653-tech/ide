/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import type { DiffContent } from "@app/shared-types";
import { DropdownMenu } from "@app/ui-primitives";
import { checkCommandRisk, riskLabel } from "@app/platform/security/command-risk";
import type { PrecheckResult } from "@app/platform/security/sandbox-guard";
import {
  computeUnifiedDiff,
  hunksToUnifiedLines,
  parsePatchToDiffLines,
  summarizeDiff,
  type DiffLine,
} from "@app/platform/files/unified-diff";
import { AlertTriangle, Check, ChevronDown, Shield, X } from "lucide-react";
import type { NormalizedTerminalInvocation } from "../controller/toolInvocation";
import { AnsiText } from "./AnsiText";

export const OUTPUT_COLLAPSE_LINE_LIMIT = 14;

export function InlineHeaderApproval({
  allowAlways,
  busy,
  commandHint,
  onResolve,
}: {
  allowAlways: boolean;
  busy: boolean;
  commandHint?: string;
  onResolve: (cancelled: boolean, kind: "allow" | "allow_session" | "allow_always" | "deny") => Promise<void>;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const shortTarget = (() => {
    const raw = commandHint?.trim();
    if (!raw) return undefined;
    if (/[\\/]/.test(raw) && !/\s/.test(raw)) {
      const base = raw.split(/[\\/]/).filter(Boolean).pop();
      if (base) return base;
    }
    return raw.length > 26 ? `${raw.slice(0, 23)}...` : raw;
  })();

  return (
    <div
      className="chat-card__approval-actions"
      data-testid="chat-card-inline-approval"
      onClick={(e) => e.stopPropagation()}
    >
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
          <Check size={11} strokeWidth={2.2} aria-hidden="true" />
          <span>Allow</span>
        </button>
        {allowAlways && (
          <DropdownMenu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            onClose={() => setMenuOpen(false)}
            align="right"
            preferredPosition="auto"
            className="chat-card__approval-dropdown"
            ariaLabel="Permission allow scope"
            trigger={
              <button
                type="button"
                className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-caret"
                disabled={busy}
                aria-label="More allow options"
                aria-expanded={menuOpen}
              >
                <ChevronDown size={11} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            <button
              type="button"
              role="menuitem"
              className="app-dropdown__item"
              onClick={() => {
                setMenuOpen(false);
                void onResolve(false, "allow_session");
              }}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Check size={12} strokeWidth={2} />
              </span>
              <span className="app-dropdown__item-label">Allow in this session</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="app-dropdown__item"
              onClick={() => {
                setMenuOpen(false);
                void onResolve(false, "allow_always");
              }}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Shield size={12} strokeWidth={2} />
              </span>
              <span className="app-dropdown__item-label">
                {shortTarget ? `Always allow "${shortTarget}"` : "Always allow in workspace"}
              </span>
            </button>
          </DropdownMenu>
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
        <X size={11} strokeWidth={2} aria-hidden="true" />
        <span>Deny</span>
      </button>
    </div>
  );
}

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
  onResolve: (cancelled: boolean, kind: "allow" | "allow_session" | "allow_always" | "deny") => Promise<void>;
}) {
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
      <InlineHeaderApproval
        allowAlways={allowAlways}
        busy={busy}
        commandHint={commandHint}
        onResolve={onResolve}
      />
    </div>
  );
}

export function TerminalToolCardBody({
  termInfo,
  risk,
  sandbox,
  visibleOutputText,
  isLongOutput,
  fullOutput,
  totalLines,
  onToggleFullOutput,
}: {
  termInfo: NormalizedTerminalInvocation;
  risk: ReturnType<typeof checkCommandRisk> | null;
  sandbox: PrecheckResult | null;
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
