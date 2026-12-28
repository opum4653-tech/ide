/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface SessionTask {
  id: string;
  content: string;
  status: string;
  blockedBy?: string[];
  createdAt: string;
  updatedAt: string;
  order: number;
}
