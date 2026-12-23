/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

import { parseSshConfigHosts } from "../startupActions";

describe("parseSshConfigHosts", () => {
  it("parses real Host entries and ignores wildcard blocks", () => {
    const parsed = parseSshConfigHosts(`
Host *
  ServerAliveInterval 60

Host dev-server
  HostName 192.168.1.50
  User alice
  Port 2222

Host staging
  HostName staging.example.com
`);
    expect(parsed).toEqual([
      { alias: "dev-server", hostName: "192.168.1.50", user: "alice", port: 2222 },
      { alias: "staging", hostName: "staging.example.com", port: 22 },
    ]);
  });
});
