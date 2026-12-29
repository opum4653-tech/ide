/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CursorPointerGraphic, Select } from "@app/primitives";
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
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Pointer Scheme</div>
            <div className="settings-group__desc">{activeTheme.description}</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Computer Use mouse pointer scheme"
              data-testid="cursor-scheme-select"
              className="settings-select"
              value={activeTheme.id}
              onValueChange={(value) =>
                onUpdateConfig({ computerUseCursorTheme: value as ComputerUseCursorThemeId })
              }
              options={COMPUTER_USE_CURSOR_THEMES.map((scheme) => ({
                value: scheme.id,
                textLabel: scheme.label,
                label: (
                  <span className="settings-cursor-option">
                    <CursorPointerGraphic themeId={scheme.id} size={14} />
                    <span>{scheme.label}</span>
                  </span>
                ),
              }))}
            />
          </div>
        </div>
      </div>
    </>
  );
}
