/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { LanguagePicker } from "@ninide/ui-locale/client";
import { ThemePicker } from "@ninide/ui-theme/client";
import { HomePage } from "./HomePage";
import { SettingsPanel } from "./SettingsPanel";
import { EXTENSION_POLICY_SECTIONS } from "../policy/controller/sections";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposeHome = ctx.slots.register(
    { name: "home", kind: "single", scope: "session-maybe", registrant: "@ninide/ui-settings" },
    HomePage as never
  );
  const disposeSettings = ctx.slots.register(
    { name: "shell.overlay", kind: "list", scope: "root", id: "settings", registrant: "@ninide/ui-settings" },
    SettingsPanel as never
  );
  const disposeNamedSettings = ctx.slots.register(
    { name: "overlay.settings", kind: "single", scope: "root", registrant: "@ninide/ui-settings" },
    SettingsPanel as never
  );
  const disposeThemeRow = ctx.slots.register(
    { name: "settings.appearance.theme", kind: "single", scope: "root", registrant: "@ninide/ui-settings" },
    ThemePicker as never
  );
  const disposeLanguageRow = ctx.slots.register(
    { name: "settings.appearance.language", kind: "single", scope: "root", registrant: "@ninide/ui-settings" },
    LanguagePicker as never
  );

  const disposePolicySections = EXTENSION_POLICY_SECTIONS.map((Section) =>
    ctx.slots.register(
      {
        name: "settings.policy.section",
        kind: "list",
        scope: "root",
        id: Section.policySection.id,
        registrant: "@ninide/ui-settings",
      },
      Section as never,
    ),
  );
  return () => {
    for (let i = disposePolicySections.length - 1; i >= 0; i--) disposePolicySections[i]();
    disposeLanguageRow();
    disposeThemeRow();
    disposeNamedSettings();
    disposeHome();
    disposeSettings();
  };
}
