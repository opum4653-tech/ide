/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Button } from "@app/ui-primitives";
import { invoke } from "@app/platform/electron-api";

interface StatusLineStateResponse {
  config?: { command?: string; padding?: number; refreshInterval?: number };
  text?: string;
  error?: string;
}

export function AgentsStatusLineCard() {
  const [command, setCommand] = useState("");
  const [padding, setPadding] = useState("0");
  const [refreshInterval, setRefreshInterval] = useState("");
  const [preview, setPreview] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void invoke<StatusLineStateResponse>("statusLine:get", {})
      .then((res) => {
        if (res?.config?.command) setCommand(res.config.command);
        if (typeof res?.config?.padding === "number") setPadding(String(res.config.padding));
        if (typeof res?.config?.refreshInterval === "number") setRefreshInterval(String(res.config.refreshInterval));
        if (res?.text || res?.error) setPreview(res.text || res.error || "");
      })
      .catch(() => undefined);
  }, []);

  const handleSave = () => {
    setSaving(true);
    setMessage(null);
    const paddingValue = Number(padding);
    const refreshValue = refreshInterval.trim() === "" ? undefined : Number(refreshInterval);
    void invoke<StatusLineStateResponse>("statusLine:set", {
      command,
      padding: Number.isFinite(paddingValue) ? paddingValue : 0,
      ...(refreshValue !== undefined ? { refreshInterval: refreshValue } : {}),
    })
      .then((res) => {
        setPreview(res?.text || res?.error || "");
        setMessage(command.trim() ? "Status line saved." : "Status line cleared.");
      })
      .catch((err) => {
        setMessage(err instanceof Error ? err.message : "Could not save status line.");
      })
      .finally(() => setSaving(false));
  };

  return (
    <>
      <h3 className="settings-group-heading">Status Line</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Custom Status Line Command</div>
            <div className="settings-group__desc">
              Runs a shell command and shows its output in the status bar. The command gets session data as JSON on stdin.
              Saving here approves this command.
            </div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <input
              type="text"
              className="settings-input"
              aria-label="Status line command"
              data-testid="statusline-command"
              placeholder="node ~/.claude/statusline.js"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
          </div>
        </div>
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Padding and Refresh</div>
            <div className="settings-group__desc">Side padding in spaces (0 to 20). Refresh interval in seconds; leave empty to run only on events.</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <input
              type="number"
              className="settings-input settings-input--narrow"
              aria-label="Status line padding"
              min={0}
              max={20}
              value={padding}
              onChange={(e) => setPadding(e.target.value)}
            />
            <input
              type="number"
              className="settings-input settings-input--narrow"
              aria-label="Status line refresh interval"
              min={1}
              max={3600}
              placeholder="seconds"
              value={refreshInterval}
              onChange={(e) => setRefreshInterval(e.target.value)}
            />
            <Button size="sm" variant="primary" disabled={saving} onClick={handleSave}>
              Save
            </Button>
          </div>
        </div>
        {(preview || message) && (
          <div className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">Preview</div>
              <div className="settings-group__desc" data-testid="statusline-preview">
                {preview || message}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
