/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { dataRoot } from "@app/storage";
import { type ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { AppThinkingLevel } from "../../ipc/validation";
import { cachedListAllNinsorSessions } from "../../../../platform/agent/node/host/core/cache";
import { type SessionHeaderSummary, scanSessionDir } from "../sessions/sessionMetadata";
import { type AgentHostState, type NinsorAgentToolRegistry } from "../../../../platform/agent/node/host/core/stateShape";

let state: AgentHostState | null = null;
let ninsorAgentHomeImpl: () => string = () => "";
let getSessionImpl: () => any = () => null;
let getModelImpl: () => any = () => null;
let promptImpl: (text: string, options?: any) => Promise<unknown> = async () => undefined;
let abortImpl: (options?: any) => Promise<unknown> = async () => undefined;
let setModelImpl: (modelId: string, options?: any) => Promise<unknown> = async () => undefined;
let setThinkingLevelImpl: (level: any, options?: any) => Promise<unknown> = async () => undefined;
let promptContentImpl: (content: readonly unknown[], mode?: "queue" | "steer") => Promise<unknown> = async () => undefined;
let onEventImpl: (handler: any) => unknown = () => undefined;

export interface InstallNinsorRuntimeFactoriesDeps {
  state: AgentHostState;
   
  ninsorAgentHome: () => string;
   
  getSession: () => any;
   
  getModel: () => any;
   
  prompt: (text: string, options?: any) => Promise<unknown>;
   
  abort: (options?: any) => Promise<unknown>;
   
  setModel: (modelId: string, options?: any) => Promise<unknown>;
   
  setThinkingLevel: (level: any, options?: any) => Promise<unknown>;
   
  promptContent: (content: readonly unknown[], mode?: "queue" | "steer") => Promise<unknown>;
   
  onEvent: (handler: any) => unknown;
}

export function installNinsorRuntimeFactories(deps: InstallNinsorRuntimeFactoriesDeps): void {
  if (deps.state) state = deps.state;
  if (deps.ninsorAgentHome) ninsorAgentHomeImpl = deps.ninsorAgentHome;
  if (deps.getSession) getSessionImpl = deps.getSession;
  if (deps.getModel) getModelImpl = deps.getModel;
  if (deps.prompt) promptImpl = deps.prompt;
  if (deps.abort) abortImpl = deps.abort;
  if (deps.setModel) setModelImpl = deps.setModel;
  if (deps.setThinkingLevel) setThinkingLevelImpl = deps.setThinkingLevel;
  if (deps.promptContent) promptContentImpl = deps.promptContent;
  if (deps.onEvent) onEventImpl = deps.onEvent;
}

export function __resetNinsorRuntimeFactoriesForTest(): void {
  state = null;
  ninsorAgentHomeImpl = () => "";
  getSessionImpl = () => null;
  getModelImpl = () => null;
  promptImpl = async () => undefined;
  abortImpl = async () => undefined;
  setModelImpl = async () => undefined;
  setThinkingLevelImpl = async () => undefined;
  promptContentImpl = async () => undefined;
  onEventImpl = () => undefined;
}

export function createToolRegistry(onChange?: () => void): NinsorAgentToolRegistry {
  if (!state) throw new Error("pi-runtime-factories: not installed");
  const tools = new Map<string, ToolDefinition>();
  return {
    registerTool: (tool) => {
      if (!tool?.name) throw new Error("app-tool: name is required");
      tools.set(tool.name, tool);
      state!.toolRegistryRevision += 1;
      state!.deepSeekNinsorToolSync?.();
      onChange?.();
      return () => {
        if (tools.get(tool.name) !== tool) return false;
        const deleted = tools.delete(tool.name);
        if (deleted) {
          state!.toolRegistryRevision += 1;
          state!.deepSeekNinsorToolSync?.();
          onChange?.();
        }
        return deleted;
      };
    },
    list: () => [...tools.values()],
    listLocal: () => [...tools.values()],
  };
}

export interface NinsorAgentAgentRuntime {
  tools: NinsorAgentToolRegistry;
  getSession: () => any;
  getModel: () => any;
  prompt: (text: string, options?: any) => Promise<unknown>;
  abort: (options?: any) => Promise<unknown>;
  setModel: (modelId: string, options?: any) => Promise<unknown>;
  onEvent: (handler: any) => unknown;
}

export function createNinsorRuntime(): NinsorAgentAgentRuntime {
  if (!state) throw new Error("pi-runtime-factories: not installed");
  return {
    tools: state.toolRegistry,
    getSession: getSessionImpl,
    getModel: getModelImpl,
    prompt: promptImpl,
    abort: abortImpl,
    setModel: setModelImpl,
    onEvent: onEventImpl,
  };
}

export interface NinsorAgentSessionFacade {
  readonly sessionId?: string;
  readonly model?: any;
  readonly thinkingLevel?: AppThinkingLevel;
  getSession: () => any;
  subscribe: (handler: any) => unknown;
  prompt: (text: string) => Promise<unknown>;
  promptContent: (content: readonly unknown[], mode?: "queue" | "steer") => Promise<unknown>;
  abort: () => Promise<unknown>;
  setModel: (modelId: string) => Promise<unknown>;
  setThinkingLevel: (level: any, sessionId?: string) => Promise<unknown>;
}

export function createNinsorSessionFacade(): NinsorAgentSessionFacade {
  if (!state) throw new Error("pi-runtime-factories: not installed");
  return {
    get sessionId() { return state!.session?.sessionId; },
    get model() { return state!.session?.model; },
    get thinkingLevel() {

      const session = state!.session;
      return session ? (session.thinkingLevel as AppThinkingLevel) : undefined;
    },
    getSession: getSessionImpl,
    subscribe: (handler) => onEventImpl(handler),
    prompt: (text) => promptImpl(text),
    promptContent: (content, mode) => promptContentImpl(content, mode),
    abort: () => abortImpl(),
    setModel: (modelId) => setModelImpl(modelId),
    setThinkingLevel: (level, sessionId) => setThinkingLevelImpl(level, sessionId ? { sessionId } : undefined),
  };
}

export async function listAllNinsorSessions(): Promise<SessionHeaderSummary[]> {
  return cachedListAllNinsorSessions(() => listAllNinsorSessionsImpl());
}

async function listAllNinsorSessionsImpl(): Promise<SessionHeaderSummary[]> {
  const root = ninsorAgentHomeImpl();
  const sessionRoots = [root, join(root, "sessions")];
  try {
    for (const entry of await readdir(join(root, "sessions"), { withFileTypes: true })) {
      if (entry.isDirectory() || entry.isSymbolicLink()) sessionRoots.push(join(root, "sessions", entry.name));
    }
  } catch {
     
  }
  const projectsRoot = join(dataRoot(), "projects");
  try {
    for (const entry of await readdir(projectsRoot, { withFileTypes: true })) {
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        sessionRoots.push(join(projectsRoot, entry.name, "agent-transcripts"));
      }
    }
  } catch {
    // projects directory may not exist before first project session
  }
  const sessions = (await Promise.all(sessionRoots.map((directory) => scanSessionDir(directory)))).flat();
  return [...new Map(sessions.map((session) => [session.path, session])).values()]
    .sort((left, right) => right.modified.getTime() - left.modified.getTime());
}

export async function persistedSessionPath(sessionId: string | undefined): Promise<string | undefined> {
  if (!state) throw new Error("pi-runtime-factories: not installed");
  if (!sessionId) return undefined;
  const active = state.session;
  if (active?.sessionId === sessionId) return active.sessionManager.getSessionFile();
  try {
    return (await listAllNinsorSessions()).find((session) => session.id === sessionId)?.path;
  } catch {
    return undefined;
  }
}

export function createToolRegistryStub(): NinsorAgentToolRegistry {
  const stubTools = new Map<string, ToolDefinition>();
  return {
    registerTool: (tool) => {
      stubTools.set(tool.name, tool);
      return () => stubTools.delete(tool.name);
    },
    list: () => [...stubTools.values()],
    listLocal: () => [...stubTools.values()],
  } as NinsorAgentToolRegistry;
}
