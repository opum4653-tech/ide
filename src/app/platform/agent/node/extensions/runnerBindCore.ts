/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionContextActions, ExtensionActions, ExtensionRunner } from "@earendil-works/pi-coding-agent";

export interface BindCoreHostFunctions {
  getSession: () => unknown;
  getModel: () => unknown;
  prompt: (text: string, options?: unknown) => Promise<unknown>;
  promptContent?: (content: readonly unknown[], mode?: "queue" | "steer") => Promise<unknown>;
  abort: (options?: unknown) => Promise<unknown>;
  setModel: (modelId: string, options?: unknown) => Promise<unknown>;
  setThinkingLevel?: (level: unknown, options?: unknown) => Promise<unknown>;
  onEvent?: (handler: (event: unknown) => void) => () => void;
}

export function bindCoreForSession(
  extensionRunner: ExtensionRunner,
  host: BindCoreHostFunctions,
): void {
  const actions: ExtensionActions = {
    sendMessage: (message, options) => {
      void host.prompt(String(message.content ?? ""), options);
    },
    sendUserMessage: (content, options) => {
      if (host.promptContent) {
        const parts = typeof content === "string" ? [{ type: "text", text: content }] : content;
        void host.promptContent(parts, options?.deliverAs === "steer" ? "steer" : "queue");
      } else {
        const text = typeof content === "string"
          ? content
          : content.map((part) => part.type === "text" ? part.text : JSON.stringify(part)).join("\n");
        void host.prompt(text, options);
      }
    },
    appendEntry: (customType, data) => {
      console.debug(`[pi-extension-runner-bind-core] appendEntry(${customType}) called; no host bridge — payload: ${JSON.stringify(data)}`);
    },
    appendUsage: (record) => {
      const session = host.getSession() as {
        sessionManager?: { appendUsage?: (entry: unknown) => void };
      } | undefined;
      session?.sessionManager?.appendUsage?.(record);
    },
    setSessionName: (name) => {
      console.debug(`[pi-extension-runner-bind-core] setSessionName(${name}) called`);
    },
    getSessionName: () => undefined,
    setLabel: (entryId, label) => {
      console.debug(`[pi-extension-runner-bind-core] setLabel(${entryId}, ${label}) called`);
    },
    getActiveTools: () => {
      const session = host.getSession() as { getActiveToolNames?: () => string[] } | undefined;
      return typeof session?.getActiveToolNames === "function" ? session.getActiveToolNames() : [];
    },
    getAllTools: () => {
      const session = host.getSession() as { getAllTools?: () => ReturnType<ExtensionActions["getAllTools"]> } | undefined;
      return typeof session?.getAllTools === "function" ? session.getAllTools() : [];
    },
    getSettings: () => {
      const session = host.getSession() as {
        settingsManager?: { getSettings?: () => unknown };
      } | undefined;
      return (session?.settingsManager?.getSettings?.() ?? {}) as ReturnType<ExtensionActions["getSettings"]>;
    },
    setActiveTools: (toolNames) => {
      const session = host.getSession() as { setActiveToolsByName?: (names: string[]) => void } | undefined;
      session?.setActiveToolsByName?.(toolNames);
    },
    refreshTools: () => {
      const session = host.getSession() as { _refreshToolRegistry?: () => void } | undefined;
      session?._refreshToolRegistry?.();
    },
    getCommands: () => [],
    setModel: async (model) => {
      await host.setModel(String(model.id ?? ""), {});
      return true;
    },
    getThinkingLevel: () => {
      const session = host.getSession() as { thinkingLevel?: ReturnType<ExtensionActions["getThinkingLevel"]> } | undefined;
      return (session?.thinkingLevel ?? "off") as ReturnType<ExtensionActions["getThinkingLevel"]>;
    },
    setThinkingLevel: (level) => { void host.setThinkingLevel?.(level, {}); },
  };

  const contextActions: ExtensionContextActions = {
    getModel: () => host.getModel() as ReturnType<ExtensionContextActions["getModel"]>,
    getScopedModels: () => [],
    isIdle: () => {
      const session = host.getSession() as { isIdle?: boolean } | undefined;
      return typeof session?.isIdle === "boolean" ? session.isIdle : true;
    },
    isProjectTrusted: () => {
      const session = host.getSession() as { settingsManager?: { isProjectTrusted?: () => boolean } } | undefined;
      return session?.settingsManager?.isProjectTrusted?.() ?? true;
    },
    getSignal: () => {
      const session = host.getSession() as { agent?: { signal?: AbortSignal } } | undefined;
      return session?.agent?.signal;
    },
    abort: () => { void host.abort(); },
    hasPendingMessages: () => {
      const session = host.getSession() as { pendingMessageCount?: number } | undefined;
      return (session?.pendingMessageCount ?? 0) > 0;
    },
    shutdown: () => undefined,
    getContextUsage: () => {
      const session = host.getSession() as { getContextUsage?: () => ReturnType<ExtensionContextActions["getContextUsage"]> } | undefined;
      return session?.getContextUsage?.();
    },
    compact: (options) => {
      const session = host.getSession() as { compact?: (opts?: unknown) => Promise<unknown> } | undefined;
      void session?.compact?.(options);
    },
    getSystemPrompt: () => {
      const session = host.getSession() as { systemPrompt?: string } | undefined;
      return typeof session?.systemPrompt === "string" ? session.systemPrompt : "";
    },
  };

  extensionRunner.bindCore(actions, contextActions);
}

export type BindCoreActions = ExtensionActions;
export type BindCoreContextActions = ExtensionContextActions;
