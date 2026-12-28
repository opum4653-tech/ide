/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import { getAgentHostDeps } from "../../common/contracts/hostDeps";
import { createMcpServerAdapterForRuntime } from "../extensions/mcp/mcpServerAdapter";
import * as resources from "../extensions/extensionResources";

export const name = "app-core";
export const inject = ["agentHost"] as const;

export function collaborationRuntimeBridge(): { mount: (ctx: Context) => () => void; getRuntime: () => unknown } {
  return {
    mount: (ctx) => {
      const mount = getAgentHostDeps().collaboration?.mountRuntime;
      if (!mount) return () => undefined;
      let disposePromise: Promise<(() => Promise<void>) | (() => void)> | undefined;
      disposePromise = Promise.resolve(mount(ctx, {
        resources,
        defaultTaskService: () => undefined,
        createMcpServerAdapterForRuntime: createMcpServerAdapterForRuntime as never,
      })) as Promise<(() => Promise<void>) | (() => void)>;
      return () => {
        void disposePromise?.then((dispose) => dispose?.()).catch(() => undefined);
      };
    },
    getRuntime: () => getAgentHostDeps().collaboration?.getRuntime?.() ?? null,
  };
}

export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const { defaultTaskService } = await import("./taskService");
  const mount = getAgentHostDeps().collaboration?.mountRuntime;
  if (!mount) {
    ctx.provide("task", defaultTaskService());
    ctx.provide("emailKnowledgeContextValidator", { validate: resources.validateKnowledgeContextCitation });
    return async () => undefined;
  }
  const dispose = await mount(ctx, {
    resources,
    defaultTaskService,
    createMcpServerAdapterForRuntime: createMcpServerAdapterForRuntime as never,
  });
  return async () => {
    await dispose?.();
  };
}
