/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const CHANNEL_ALIASES: Readonly<Record<string, string>> = {
  open_url: "shell:open-external",
  open_path: "shellfs:open-path",
  reveal_in_folder: "shellfs:reveal",
  browse_directory: "shellfs:browse-directory",
  list_dir: "shellfs:list-dir",
  path_stat: "shellfs:stat",
  read_text_file: "shellfs:read-text",
  write_text_file: "shellfs:write-text",
  export_text_file: "shellfs:export-text",
};

export const SESSION_FILE_REVIEW_INVOKE_CHANNELS = [
  "session:file-decisions",
  "session:keep-file",
  "session:undo-file",
] as const;

export const BROWSER_INVOKE_CHANNELS = [
  "browser:get-settings",
  "browser:update-settings",
  "browser:open-external",
  "browser:get-bridge-status",
  "browser:open-extension-setup",
] as const;

export function normalizeInvokeChannel(
  channel: string,
  aliases: Readonly<Record<string, string>> = CHANNEL_ALIASES,
): string {
  return aliases[channel] ?? channel;
}

export function isAllowedInvokeChannel(
  channel: string,
  allowed: ReadonlySet<string>,
  aliases: Readonly<Record<string, string>> = CHANNEL_ALIASES,
): boolean {
  return allowed.has(normalizeInvokeChannel(channel, aliases));
}
