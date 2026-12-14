/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@app/nls";
import { ModalShell } from "@app/ui-dialogs";
import { Spinner } from "@app/ui-primitives";
import {
  executeExternalHandoff,
  type DetectedExternalHandoff,
  type ExecuteExternalHandoffResult,
} from "@app/ui-contract/pi-client";

export interface HandoffModalProps {
  handoff: DetectedExternalHandoff | null;
  onClose: () => void;
  onCompleted: (result: ExecuteExternalHandoffResult) => Promise<void> | void;
  onError?: (msg: string) => void;
}

export function HandoffModal({ handoff, onClose, onCompleted, onError }: HandoffModalProps) {
  const [includeSkills, setIncludeSkills] = useState(true);
  const [includeHandoffDoc, setIncludeHandoffDoc] = useState(true);
  const [includeRules, setIncludeRules] = useState(true);
  const [includeMcp, setIncludeMcp] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!handoff) return;
    setIncludeSkills(handoff.skills.length > 0);
    setIncludeHandoffDoc(true);
    setIncludeRules(handoff.rules.length > 0);
    setIncludeMcp(false);
    setBusy(false);
  }, [handoff]);

  if (!handoff) return null;

  const hasSecretMcp = handoff.mcpServers.some((s) => s.hasSecretEnv);
  const summary = handoff.sessionSummary;

  const handleImport = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await executeExternalHandoff({
        handoff,
        includeSkills: includeSkills && handoff.skills.length > 0,
        includeRules: includeRules && handoff.rules.length > 0,
        includeMcp: includeMcp && handoff.mcpServers.length > 0,
        includeHandoffDoc,
      });
      await onCompleted(result);
    } catch (e) {
      onError?.(`Import failed: ${String(e).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={Boolean(handoff)}
      tone="info"
      size="md"
      role="dialog"
      ariaLabel={`Import and continue from ${handoff.label}`}
      busy={busy}
      onClose={onClose}
    >
      <div className="monaco-dialog-box" data-testid="external-handoff-modal">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onClose}
            disabled={busy}
            aria-label={localize("common.close", "Close")}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container handoff-modal__body">
            <h2 className="dialog-message">Import &amp; Continue from {handoff.label}</h2>
            {handoff.cwd && (
              <p className="handoff-modal__path" title={handoff.cwd}>
                Workspace: {handoff.cwd}
              </p>
            )}

            {summary?.goalOrLastUser && (
              <div className="handoff-modal__preview">
                <strong>Last detected task</strong>
                <p>{summary.goalOrLastUser}</p>
              </div>
            )}

            <div className="handoff-modal__checks">
              <label className="handoff-modal__check">
                <input
                  type="checkbox"
                  checked={includeHandoffDoc}
                  onChange={(e) => setIncludeHandoffDoc(e.target.checked)}
                  disabled={busy}
                />
                <span>
                  <strong>Handoff Summary Document</strong>
                  <small>Builds secret-scrubbed resume context + live git state so the agent continues cleanly</small>
                </span>
              </label>

              {handoff.skills.length > 0 && (
                <label className="handoff-modal__check">
                  <input
                    type="checkbox"
                    checked={includeSkills}
                    onChange={(e) => setIncludeSkills(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    <strong>Skills ({handoff.skills.length})</strong>
                    <small>
                      Copied into NinIDE&apos;s official skills folder:{" "}
                      {handoff.skills.slice(0, 4).map((s) => s.name).join(", ")}
                      {handoff.skills.length > 4 ? ` +${handoff.skills.length - 4} more` : ""}
                    </small>
                  </span>
                </label>
              )}

              {handoff.rules.length > 0 && (
                <label className="handoff-modal__check">
                  <input
                    type="checkbox"
                    checked={includeRules}
                    onChange={(e) => setIncludeRules(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    <strong>Workspace / Agent Rules ({handoff.rules.length})</strong>
                    <small>{handoff.rules.map((r) => r.name).join(", ")}</small>
                  </span>
                </label>
              )}

              {handoff.mcpServers.length > 0 && (
                <label className="handoff-modal__check">
                  <input
                    type="checkbox"
                    checked={includeMcp}
                    onChange={(e) => setIncludeMcp(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    <strong>MCP Servers ({handoff.mcpServers.length})</strong>
                    <small>
                      {handoff.mcpServers.map((m) => m.name).join(", ")}
                      {hasSecretMcp ? " · Secret env literals will be sanitized" : ""}
                    </small>
                  </span>
                </label>
              )}
            </div>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleImport()}
              disabled={busy}
              autoFocus
            >
              {busy ? (
                <>
                  <Spinner size={12} label="Importing" />
                  <span>Importing...</span>
                </>
              ) : (
                "Import & Continue"
              )}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
