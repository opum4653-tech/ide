/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  BeforeAgentStartEvent,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import {
  listOutputStyles,
  renderOutputStyleSection,
  resolveActiveOutputStyle,
  setOutputStyle,
} from "../ninsorAgentResources/outputStyles";
import { defaultAgentWorkspaceDir } from "../../../../platform/agent/node/host/core/hostPaths";
import { resolve } from "node:path";

export interface NinsorAgentOutputStyleOptions {
  resolveCwd?: () => string;
}

function currentCwd(options: NinsorAgentOutputStyleOptions): string {
  return resolve(options.resolveCwd?.() ?? defaultAgentWorkspaceDir());
}

async function handleOutputStyleCommand(
  args: string,
  context: ExtensionCommandContext,
  options: NinsorAgentOutputStyleOptions,
): Promise<void> {
  const cwd = currentCwd(options);
  const wanted = args.trim();
  if (!wanted) {
    const [styles, active] = await Promise.all([listOutputStyles(cwd), resolveActiveOutputStyle(cwd)]);
    const lines = styles.map((style) => {
      const mark = style.name.toLowerCase() === active.name.toLowerCase() ? "*" : "-";
      return `${mark} ${style.name}${style.description ? `: ${style.description}` : ""}`;
    });
    context.ui.notify(`Output styles (current: ${active.name})\n${lines.join("\n")}`);
    return;
  }
  const style = await setOutputStyle(wanted, cwd);
  context.ui.notify(`Output style set to ${style.name}. It applies from your next message.`);
}

export function createNinsorOutputStyleExtension(options: NinsorAgentOutputStyleOptions = {}): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    ninsorAgent.on("before_agent_start", async (event: BeforeAgentStartEvent) => {
      const style = await resolveActiveOutputStyle(currentCwd(options)).catch(() => undefined);
      if (!style) return;
      const section = renderOutputStyleSection(style);
      if (!section) return;
      return { systemPrompt: `${event.systemPrompt}\n\n${section}` };
    });
    ninsorAgent.registerCommand("output-style", {
      description: "List output styles or switch to one: /output-style <name>",
      handler: (args, context) => handleOutputStyleCommand(args, context, options),
    });
  };
}
