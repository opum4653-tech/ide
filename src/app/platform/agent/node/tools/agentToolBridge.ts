/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";

export interface AdapterToolSpec<TParams extends TSchema = TSchema> {
  name: string;
  description: string;
  parameters: TParams;

  serializeArgs: (args: unknown) => string;

  describeInvocation?: (service: unknown, args: string) => string | Promise<string>;
}

export interface AdapterToolContext {
  cwd?: string;
   
  sessionId?: string;

  sessionManager?: { getSessionId?: () => string };
}

export interface RegisterAdapterToolOptions {
  invokeInvocation: (service: unknown, args: string, context: AdapterToolContext) => Promise<string | undefined>;
  resolveService: () => unknown;
}

export function registerAdapterTool<TParams extends TSchema>(
  ninsorAgent: ExtensionAPI,
  spec: AdapterToolSpec<TParams>,
  options: RegisterAdapterToolOptions,
): void {
  if (typeof ninsorAgent.registerTool !== "function") return;
  ninsorAgent.registerTool({
    name: spec.name,
    label: spec.name.replace(/_/g, " "),
    description: spec.description,
    parameters: spec.parameters,
    execute: async (_toolCallId, args, _signal, _onUpdate, ctx) => {
      const service = options.resolveService();
      const argString = spec.serializeArgs(args);
      const context = buildContextFromExtension(ctx);
      try {
        const summary = await options.invokeInvocation(service, argString, context);

        const text = summary ?? (spec.describeInvocation ? await spec.describeInvocation(service, argString) : undefined)
          ?? "App adapter tool completed without text summary.";
        return {
          content: [{ type: "text", text }],
          details: { ok: true, summary: text, capability: spec.name },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `App adapter tool ${spec.name} failed: ${message}` }],
          isError: true,
          details: { ok: false, error: message, capability: spec.name },
        };
      }
    },
  });
}

export function registerDescribeFallbackTool<TParams extends TSchema>(
  ninsorAgent: ExtensionAPI,
  spec: AdapterToolSpec<TParams> & {
    describeInvocation: (service: unknown, args: string) => string | Promise<string>;
    resolveService: () => unknown;
  },
): void {
  if (typeof ninsorAgent.registerTool !== "function") return;
  ninsorAgent.registerTool({
    name: spec.name,
    label: spec.name.replace(/_/g, " "),
    description: spec.description,
    parameters: spec.parameters,
    execute: async (_toolCallId, args, _signal, _onUpdate, _ctx) => {
      const service = spec.resolveService();
      try {
        const text = await spec.describeInvocation(service, spec.serializeArgs(args));
        return {
          content: [{ type: "text", text }],
          details: { ok: true, summary: text, capability: spec.name, fallback: true },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `App adapter tool ${spec.name} failed: ${message}` }],
          isError: true,
          details: { ok: false, error: message, capability: spec.name, fallback: true },
        };
      }
    },
  });
}

function buildContextFromExtension(ctx: ExtensionContext | undefined): AdapterToolContext {
  const sessionManager = ctx?.sessionManager as { getSessionId?: () => string } | undefined;
  let sessionId: string | undefined;
  if (sessionManager && typeof sessionManager.getSessionId === "function") {
    try {
      const candidate = sessionManager.getSessionId();
      sessionId = typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
    } catch {
      sessionId = undefined;
    }
  }

  const shim = sessionId ? { getSessionId: () => sessionId as string } : undefined;
  return {
    cwd: typeof ctx?.cwd === "string" ? ctx.cwd : undefined,
    sessionId,
    sessionManager: shim,
  };
}
