/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";

import {
  parseAgentAbortArgs,
  parseAgentEventLogQuery,
  parseAgentInitArgs,
  parseAgentNewSessionArgs,
  parseAgentPromptArgs,
  parseAgentSetModelArgs,
  parseDeepSeekCordisInvokeRequest,
  parseOptionalBoolean,
  parseOptionalFiniteInteger,
  parseRequiredBoolean,
  parseRequiredString,
} from "./validation";

describe("platform/agent/common/validation", () => {
  it("normalizes lifecycle, prompt, and model payloads", () => {
    expect(parseAgentInitArgs()).toBeUndefined();
    expect(parseAgentInitArgs(" C:\\repo ", { traceId: " t-1 " })).toEqual({
      cwd: "C:\\repo",
      traceId: "t-1",
    });

    expect(parseAgentNewSessionArgs(undefined, "gpt-5", { traceId: "t-2" })).toEqual({
      modelId: "gpt-5",
      traceId: "t-2",
    });

    expect(parseAgentPromptArgs("  hello  ", " s-1 ", { traceId: " t-3 ", autoMode: true })).toEqual({
      text: "hello",
      sessionId: "s-1",
      traceId: "t-3",
      autoMode: true,
    });

    expect(parseAgentAbortArgs()).toBeUndefined();
    expect(parseAgentAbortArgs("s-1")).toEqual({ sessionId: "s-1" });

    expect(parseAgentSetModelArgs(" claude ", " s-1 ")).toEqual({
      modelId: "claude",
      sessionId: "s-1",
    });
  });

  it("validates event log queries and deepseek cordis requests", () => {
    expect(parseAgentEventLogQuery()).toBeUndefined();
    expect(
      parseAgentEventLogQuery({ sessionId: " s-1 ", sinceSequence: 0, limit: 500 }),
    ).toEqual({
      sessionId: "s-1",
      sinceSequence: 0,
      limit: 500,
    });
    expect(() => parseAgentEventLogQuery({ limit: 0 })).toThrow(
      "limit must be an integer between 1 and 2000",
    );

    expect(
      parseDeepSeekCordisInvokeRequest({
        service: " svc ",
        method: " run ",
        args: [1, "a"],
        parameters: [" p1 "],
      }),
    ).toEqual({
      service: "svc",
      method: "run",
      args: [1, "a"],
      parameters: ["p1"],
    });
    expect(() =>
      parseDeepSeekCordisInvokeRequest({ service: "svc", method: "run", parameters: "bad" }),
    ).toThrow("parameters must be an array of strings");
  });

  it("rejects empty strings, invalid booleans, and out-of-range integers", () => {
    expect(() => parseRequiredString("   ", "prompt")).toThrow(
      "prompt must be a non-empty string",
    );
    expect(() => parseRequiredBoolean("true", "enabled")).toThrow("enabled must be a boolean");
    expect(parseOptionalBoolean(undefined, "force")).toBeUndefined();
    expect(() => parseOptionalFiniteInteger(1.5, "limit", 1, 10)).toThrow(
      "limit must be an integer between 1 and 10",
    );
  });
});
