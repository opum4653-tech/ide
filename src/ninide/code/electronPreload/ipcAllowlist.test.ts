/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  CHANNEL_ALIASES,
  isAllowedInvokeChannel,
  normalizeInvokeChannel,
} from "./ipcAllowlist.ts";

const allowed = new Set([
  "shell:open-external",
  "shellfs:open-path",
  "shellfs:list-dir",
  "agent:prompt",
  "rust-agent:prompt",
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
    expect(isAllowedInvokeChannel("rust-agent:prompt", allowed)).toBe(true);
  });

  it("rejects unknown channels", () => {
    expect(isAllowedInvokeChannel("not:a-real-channel", allowed)).toBe(false);
    expect(isAllowedInvokeChannel("shellfs:write-text", allowed)).toBe(false);
  });
});
