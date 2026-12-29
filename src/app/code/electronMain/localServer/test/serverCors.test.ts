/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { applyCorsHeaders, resolveAllowedCorsOrigin } from "../serverFrames";

function mockRequest(origin?: string): IncomingMessage {
  return { headers: origin === undefined ? {} : { origin } } as unknown as IncomingMessage;
}

function mockResponse(): { res: ServerResponse; headers: Map<string, string> } {
  const headers = new Map<string, string>();
  const res = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
  } as unknown as ServerResponse;
  return { res, headers };
}

describe("local loopback server CORS policy", () => {
  it("allows only the bundled app-file origin and sets Vary: Origin", () => {
    expect(resolveAllowedCorsOrigin(mockRequest("app-file://bundle"))).toBe("app-file://bundle");
    const { res, headers } = mockResponse();
    applyCorsHeaders(res, mockRequest("app-file://bundle"));
    expect(headers.get("access-control-allow-origin")).toBe("app-file://bundle");
    expect(headers.get("vary")).toBe("Origin");
    expect(headers.get("access-control-allow-methods")).toContain("GET");
  });

  it("rejects external, loopback web, file, malformed, and missing origins", () => {
    for (const origin of [
      undefined,
      "",
      "https://evil.example",
      "http://127.0.0.1:5173",
      "http://localhost:3000",
      "app-file://other",
      "file:///C:/Windows/System32",
      "not a url",
    ]) {
      expect(resolveAllowedCorsOrigin(mockRequest(origin))).toBeUndefined();
      const { res, headers } = mockResponse();
      applyCorsHeaders(res, mockRequest(origin));
      expect(headers.has("access-control-allow-origin")).toBe(false);
    }
  });
});
