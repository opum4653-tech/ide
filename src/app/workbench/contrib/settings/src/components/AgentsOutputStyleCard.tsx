/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Select } from "@app/ui-primitives";
import { invoke } from "@app/platform/electron-api";

interface OutputStyleOption {
  name: string;
  description?: string;
  source: string;
  builtIn: boolean;
}

export function AgentsOutputStyleCard({ cwd }: { cwd?: string }) {
  const [styles, setStyles] = useState<OutputStyleOption[]>([]);
  const [active, setActive] = useState("Default");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void invoke<{ active: string; styles: OutputStyleOption[] }>(
      "outputStyles:list",
      cwd ? { cwd } : {},
    )
      .then((res) => {
        setStyles(res?.styles ?? []);
        setActive(res?.active ?? "Default");
      })
      .catch(() => undefined);
  }, [cwd]);

  const handleChange = (name: string) => {
    setActive(name);
    setError(null);
    void invoke<{ active: string }>("outputStyles:set", { name, ...(cwd ? { cwd } : {}) })
      .then((res) => {
        if (res?.active) setActive(res.active);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Could not save output style.");
      });
  };

  const activeStyle = styles.find((style) => style.name === active);

  return (
    <>
      <h3 className="settings-group-heading">Output Style</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Response Style</div>
            <div className="settings-group__desc">
              {activeStyle?.description ??
                "Sets the agent's role, tone, and response format for the main conversation. Custom styles load from .claude/output-styles."}
              {activeStyle ? ` (${activeStyle.source})` : ""}
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Output Style"
              data-testid="agent-output-style"
              className="settings-select"
              value={active}
              onValueChange={handleChange}
              options={styles.map((style) => ({
                value: style.name,
                label: style.source === "builtin" ? style.name : `${style.name} (${style.source})`,
              }))}
            />
          </div>
        </div>
        {error && (
          <div className="settings-group__row">
            <div className="settings-group__desc">{error}</div>
          </div>
        )}
      </div>
    </>
  );
}
