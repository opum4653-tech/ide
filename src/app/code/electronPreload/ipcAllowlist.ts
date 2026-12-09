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
  "browser:get-state",
  "browser:new-tab",
  "browser:switch-tab",
  "browser:close-tab",
  "browser:duplicate-tab",
  "browser:navigate",
  "browser:go-back",
  "browser:go-forward",
  "browser:reload",
  "browser:stop-load",
  "browser:set-zoom",
  "browser:set-bounds",
  "browser:set-overlay-hidden",
  "browser:toggle-detached",
  "browser:find-in-page",
  "browser:stop-find",
  "browser:bookmark-add",
  "browser:bookmark-remove",
  "browser:clear-history",
  "browser:clear-profile",
  "browser:update-settings",
  "browser:open-external",
  "browser:get-telemetry",
  "browser:clear-telemetry",
  "browser:stop-agent",
  "browser:resolve-confirm",
  "browser:toggle-devtools",
  "browser:set-inspect-mode",
  "browser:inspect-element",
  "browser:highlight-element",
  "browser:set-emulation",
  "browser:capture-screenshot",
  "browser:get-response-body",
  "browser:eval-console",
  "browser:get-application-data",
  "browser:mutate-storage",
  "browser:delete-cookie",
  "browser:clear-origin-data",
  "browser:run-review-audit",
  "browser:toggle-mute",
  "browser:toggle-pin",
  "browser:show-tab-menu",
  "browser:download-action",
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
