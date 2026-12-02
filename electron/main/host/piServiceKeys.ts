/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const PI_SERVICE_KEYS = [
  "mcpClient",
  "webSearch",
  "permission",
  "memory",
  "team",
  "plan",
  "task",
  "automation",
  "folder-trust",
  "notification",
  "sessions",
  "fsLocal",
  "lens",
  "simplify",
  "hashline",
  "worktree",
] as const;

export type ServiceKey = (typeof PI_SERVICE_KEYS)[number];

export type ServiceKeyResolver = (key: ServiceKey) => unknown;

export function isServiceKey(value: string): value is ServiceKey {
  return (PI_SERVICE_KEYS as readonly string[]).includes(value);
}
