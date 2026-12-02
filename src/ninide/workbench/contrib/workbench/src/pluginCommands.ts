/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface PluginCommandPayload {
  id: string;
  label?: string;
  onExecute?(ctx?: { args?: string }): void;
}

export function pluginCommandLabel(command: PluginCommandPayload): string {
  const label = typeof command.label === "string" ? command.label.trim() : "";
  return label || "/" + command.id;
}

export function parseSlashQuery(query: string): { commandId: string; args: string } | null {
  const trimmed = query.trimStart();
  if (!trimmed.startsWith("/")) return null;
  const body = trimmed.slice(1);
  const sep = body.search(/\s/);
  if (sep < 0) return { commandId: body, args: "" };
  return { commandId: body.slice(0, sep), args: body.slice(sep + 1).trim() };
}

export function filterPluginCommands(
  commands: readonly PluginCommandPayload[],
  query: string,
): PluginCommandPayload[] {
  const valid = commands.filter((c) => c && typeof c.id === "string" && c.id.length > 0);
  const slash = parseSlashQuery(query);
  if (slash) {
    if (!slash.commandId) return valid;
    const needle = slash.commandId.toLowerCase();
    return valid.filter((c) => c.id.toLowerCase().startsWith(needle));
  }
  const needle = query.trim().toLowerCase();
  if (!needle) return valid;
  return valid.filter(
    (c) =>
      c.id.toLowerCase().includes(needle) ||
      pluginCommandLabel(c).toLowerCase().includes(needle),
  );
}

export function runPluginCommand(
  command: PluginCommandPayload,
  args = "",
  onError?: (error: unknown) => void,
): void {
  try {
    command.onExecute?.({ args });
  } catch (error) {
    onError?.(error);
  }
}

export function matchPluginSlashCommand(
  text: string,
  commands: readonly PluginCommandPayload[],
  reserved: readonly string[] = [],
): { command: PluginCommandPayload; args: string } | null {
  const slash = parseSlashQuery(text);
  if (!slash || !slash.commandId) return null;
  const name = slash.commandId.toLowerCase();
  const reservedSet = new Set(reserved.map((r) => r.toLowerCase()));
  if (reservedSet.has(name)) return null;
  const command = commands.find((c) => typeof c?.id === "string" && c.id.toLowerCase() === name);
  if (!command) return null;
  return { command, args: slash.args };
}
