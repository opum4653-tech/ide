/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import { registerGuardedTool } from "../../../node/tools/common/toolSafety";

describe("registerGuardedTool OpenHands SDK parity", () => {
  it("exposes optional summary schema, strips injected summary, heals malformed args, and attaches securityRisk", async () => {
    let registeredDef: Record<string, unknown> | undefined;
    const executeSpy = vi.fn(async (_id: string, params: Record<string, unknown>) => ({
      content: [{ type: "text" as const, text: `ok ${JSON.stringify(params)}` }],
      details: { ok: true },
    }));

    const fakePi = {
      registerTool: (def: Record<string, unknown>) => {
        registeredDef = def;
      },
    } as unknown as ExtensionAPI;

    registerGuardedTool(fakePi, {
      name: "demoBatchRead",
      label: "Demo Read",
      description: "Read paths",
      access: "destructive",
      parameters: {
        type: "object",
        properties: {
          paths: { type: "array", items: { type: "string" } },
          body: { type: "string" },
        },
        required: ["paths"],
      },
      execute: executeSpy,
    });

    const schemaProps = (registeredDef?.parameters as { properties?: Record<string, unknown> })?.properties;
    expect(schemaProps).toHaveProperty("summary");

    const exec = registeredDef?.execute as (
      id: string,
      params: unknown,
    ) => Promise<{ content: Array<{ type: string; text?: string }>; details: Record<string, unknown> }>;

    const result = await exec("tc-1", {
      paths: "[\"a.ts\", \"b.ts\"]</parameter>",
      body: ["first", "second"],
      summary: "Remove unused temporary artifacts",
    });

    expect(executeSpy).toHaveBeenCalledTimes(1);
    const forwardedArgs = executeSpy.mock.calls[0]?.[1];
    expect(forwardedArgs).toEqual({
      paths: ["a.ts", "b.ts"],
      body: "first\nsecond",
    });
    expect(forwardedArgs).not.toHaveProperty("summary");
    expect(result.details).toMatchObject({
      ok: true,
      actionSummary: "Remove unused temporary artifacts",
      securityRisk: "high",
    });
  });
});
