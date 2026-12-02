/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { ProjectsPanel } from "../components/ProjectsPanel";
export { SubagentPanel } from "../components/SubagentPanel";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "placeholder.projects": { kind: "single"; scope: "root" };

    "placeholder.subagent": { kind: "single"; scope: "root" };
  }
}
