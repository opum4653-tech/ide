/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { listOutputStyles, resolveActiveOutputStyle, setOutputStyle } from "../../../platform/agent/node/resources/outputStyles";
import { wrapIpcHandler } from "./wrap";
import { optionalString, recordValue, requiredString } from "./validation";

function optionalCwd(value: unknown): string | undefined {
  const cwd = optionalString(value, "cwd");
  return cwd && cwd.trim() ? cwd : undefined;
}

export function registerOutputStylesIpc(): void {
  wrapIpcHandler("outputStyles:list", async (_e, args: unknown) => {
    const input = args && typeof args === "object" ? recordValue(args, "outputStyles:list payload") : {};
    const cwd = optionalCwd(input.cwd);
    const [styles, active] = await Promise.all([listOutputStyles(cwd), resolveActiveOutputStyle(cwd)]);
    return {
      active: active.name,
      styles: styles.map((style) => ({
        name: style.name,
        description: style.description,
        source: style.source,
        keepCodingInstructions: style.keepCodingInstructions,
        builtIn: style.source === "builtin",
      })),
    };
  });

  wrapIpcHandler("outputStyles:set", async (_e, args: unknown) => {
    const input = recordValue(args, "outputStyles:set payload");
    const name = requiredString(input.name, "name");
    const cwd = optionalCwd(input.cwd);
    const style = await setOutputStyle(name, cwd);
    return { active: style.name };
  });
}
