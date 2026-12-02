/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { CloudStoragePanel } from "./CloudStoragePanel";
export { KnowledgeBasePanel } from "./KnowledgeBasePanel";
export { MyFilesPanel } from "./MyFilesPanel";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "placeholder.my-files": { kind: "single"; scope: "root" };

    "placeholder.cloud-storage": { kind: "single"; scope: "root" };

    "placeholder.knowledge-base": { kind: "single"; scope: "root" };
  }
}
