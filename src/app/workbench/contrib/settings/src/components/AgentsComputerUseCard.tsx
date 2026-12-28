/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CursorPointerGraphic } from "@app/primitives";
import {
  COMPUTER_USE_CURSOR_THEMES,
  getComputerUseCursorTheme,
  type ComputerUseCursorThemeId,
} from "@app/platformAgent/common";
import type {
  AgentRuntimeConfig,
  AgentRuntimeConfigPatch,
} from "@app/contract/ninsorAgentClient";

interface AgentsComputerUseCardProps {
  config: AgentRuntimeConfig;
  onUpdateConfig: (patch: AgentRuntimeConfigPatch) => void;
}

export function AgentsComputerUseCard({
  config,
  onUpdateConfig,
}: AgentsComputerUseCardProps) {
  const activeTheme = getComputerUseCursorTheme(config.computerUseCursorTheme);

  return (
    <>
      <h3 className="settings-group-heading">Computer Use Pointer</h3>
      <div
        className="settings-cursor-schemes"
        role="group"
        aria-label="Computer Use mouse pointer schemes"
      >
        {COMPUTER_USE_CURSOR_THEMES.map((scheme) => {
          const selected = scheme.id === activeTheme.id;
          return (
            <button
              key={scheme.id}
              type="button"
              aria-pressed={selected}
              data-testid={`cursor-scheme-tile-${scheme.id}`}
              className={
                "settings-cursor-scheme" +
                (selected ? " settings-cursor-scheme--selected" : "")
              }
              onClick={() =>
                onUpdateConfig({ computerUseCursorTheme: scheme.id as ComputerUseCursorThemeId })
              }
              title={`${scheme.label}: ${scheme.description}`}
            >
              <span className="settings-cursor-scheme__icon" aria-hidden="true">
                <CursorPointerGraphic themeId={scheme.id} size={18} />
              </span>
              <span className="settings-cursor-scheme__label">{scheme.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
