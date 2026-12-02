/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { localize } from "@ninide/nls";

export function DevPluginsHint() {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="dev-plugins-hint" aria-label={localize("mcp.devPlugins.ariaLabel", "Developer mode notes")}>
      <button
        type="button"
        className="dev-plugins-hint__toggle"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span aria-hidden="true">{expanded ? "▾" : "▸"}</span> {localize("mcp.devPlugins.toggleLabel", "Dev Mode — Local Dev Plugins Directory")}
      </button>
      {expanded && (
        <div className="dev-plugins-hint__body">
          <p>{localize("mcp.devPlugins.autoLoadDesc", "Developer mode automatically loads all directories containing manifest.json under ~/ninide-plugins/.")}</p>
          <p>{localize("mcp.devPlugins.hotReloadDesc", "Place your plugin in that directory to hot-load it:")}</p>
          <pre className="dev-plugins-hint__code">
{`mkdir -p ~/ninide-plugins/my-plugin
cd ~/ninide-plugins/my-plugin
# ${localize("mcp.devPlugins.commentCreateFiles", "Create manifest.json + index.tsx")}`}
          </pre>
          <p>{localize("mcp.devPlugins.reloadHint", "Restart NinIDE or click \"Refresh\" to rescan plugins.")}</p>
          <p>
            {localize("mcp.devPlugins.seeGuidePrefix", "See full guide at")} <a href="docs/EXTENSION_GUIDE.md" target="_blank" rel="noopener">docs/EXTENSION_GUIDE.md</a>.
          </p>
        </div>
      )}
    </section>
  );
}
