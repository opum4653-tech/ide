/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Switch } from "@app/ui-primitives";

export interface SettingsToggleRowProps {
  title: string;
  desc: string;
  checked: boolean;
  onToggle: () => void;
  testId?: string;
}

/** Shared settings row with accessible Radix toggle switch. */
export function SettingsToggleRow({ title, desc, checked, onToggle, testId }: SettingsToggleRowProps) {
  return (
    <div className="settings-group__row">
      <div className="settings-group__info">
        <div className="settings-group__title">{title}</div>
        <div className="settings-group__desc">{desc}</div>
      </div>
      <div className="settings-group__control">
        <Switch
          checked={checked}
          onCheckedChange={() => onToggle()}
          aria-label={title}
          data-testid={testId}
        />
      </div>
    </div>
  );
}
