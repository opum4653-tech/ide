/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { localize } from "@app/nls";
import { Button } from "@app/ui-primitives";
import {
  DEFAULT_SHORTCUTS,
  getSavedShortcuts,
  saveShortcuts,
  type ShortcutBinding,
} from "../controller/settingsPreferences";

export function ShortcutsSettingsPage() {
  const [shortcuts, setShortcuts] = useState<ShortcutBinding[]>(() => getSavedShortcuts());

  useEffect(() => {
    saveShortcuts(shortcuts);
  }, [shortcuts]);

  return (
    <div className="settings-section" data-testid="settings-page-shortcuts">
      <h2 className="settings-section__title">
        {localize("settings.shortcuts.title", "Keyboard Shortcuts")}
      </h2>

      <div className="settings-group">
        {shortcuts.map((s) => (
          <div key={`${s.key}:${s.action}`} className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">{s.action}</div>
            </div>
            <div className="settings-group__control">
              <kbd className="shortcuts-list__key">{s.key}</kbd>
            </div>
          </div>
        ))}
      </div>

      <div className="settings-actions">
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<RotateCcw size={12} strokeWidth={1.75} />}
          onClick={() => setShortcuts(DEFAULT_SHORTCUTS)}
          data-testid="shortcuts-reset-defaults"
        >
          {localize("settings.shortcuts.resetDefault", "Reset to Defaults")}
        </Button>
      </div>
    </div>
  );
}
