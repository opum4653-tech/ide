/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  BROWSER_INVOKE_CHANNELS,
  CHANNEL_ALIASES,
  isAllowedInvokeChannel,
  normalizeInvokeChannel,
  SESSION_FILE_REVIEW_INVOKE_CHANNELS,
} from "../ipcAllowlist.ts";

const allowed = new Set([
  "shell:open-external",
  "shellfs:open-path",
  "shellfs:list-dir",
  "agent:prompt",
]);

describe("normalizeInvokeChannel", () => {
  it("maps legacy aliases onto canonical shell channels", () => {
    expect(normalizeInvokeChannel("open_url")).toBe("shell:open-external");
    expect(normalizeInvokeChannel("list_dir")).toBe("shellfs:list-dir");
    expect(normalizeInvokeChannel("agent:prompt")).toBe("agent:prompt");
  });

  it("keeps CHANNEL_ALIASES entries aligned with shellfs contracts", () => {
    expect(CHANNEL_ALIASES.open_path).toBe("shellfs:open-path");
    expect(CHANNEL_ALIASES.export_text_file).toBe("shellfs:export-text");
  });
});

describe("isAllowedInvokeChannel", () => {
  it("accepts allowlisted channels and their aliases", () => {
    expect(isAllowedInvokeChannel("agent:prompt", allowed)).toBe(true);
    expect(isAllowedInvokeChannel("open_url", allowed)).toBe(true);
  });

  it("rejects unknown channels", () => {
    expect(isAllowedInvokeChannel("not:a-real-channel", allowed)).toBe(false);
    expect(isAllowedInvokeChannel("shellfs:write-text", allowed)).toBe(false);
    expect(isAllowedInvokeChannel("rust-agent:prompt", allowed)).toBe(false);
  });

  it("allows all session file-review operations through the preload bridge", () => {
    expect(SESSION_FILE_REVIEW_INVOKE_CHANNELS).toEqual([
      "session:file-decisions",
      "session:keep-file",
      "session:undo-file",
    ]);
    for (const channel of SESSION_FILE_REVIEW_INVOKE_CHANNELS) {
      expect(isAllowedInvokeChannel(channel, new Set(SESSION_FILE_REVIEW_INVOKE_CHANNELS))).toBe(true);
    }
  });

  it("enumerates the 43 browser:* invoke channels and rejects arbitrary browser:* names", () => {
    expect(BROWSER_INVOKE_CHANNELS.length).toBe(43);
    const browserAllowed = new Set<string>(BROWSER_INVOKE_CHANNELS);
    expect(isAllowedInvokeChannel("browser:get-state", browserAllowed)).toBe(true);
    expect(isAllowedInvokeChannel("browser:eval-console", browserAllowed)).toBe(true);
    expect(isAllowedInvokeChannel("browser:arbitrary-unlisted", browserAllowed)).toBe(false);
    expect(isAllowedInvokeChannel("browser:execute-shell", browserAllowed)).toBe(false);
  });
});
