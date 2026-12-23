/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { casdoorAuth } from "../../../../src/app/code/electronMain/casdoor/casdoorAuth";
import { casdoorResources } from "../../../../src/app/code/electronMain/casdoor/casdoorResources";
import { createDefaultAgentHostState } from "../src/core/defaultState";
import {
  followUp,
  installAgentPrompt,
  prompt,
  promptContent,
  steer,
} from "../src/agentPrompt";

describe("agentPrompt AbortSignal handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupSessionMocks() {
    vi.spyOn(casdoorAuth, "status").mockReturnValue({
      status: "configuration_needed",
      config: { configured: false },
      identity: null,
      tenantContext: { activeTenantId: undefined, availableTenantIds: [] },
    } as unknown as ReturnType<typeof casdoorAuth.status>);
    vi.spyOn(casdoorResources, "assertRuntimePolicy").mockResolvedValue(null);
    vi.spyOn(casdoorResources, "assertAiModelCapability").mockResolvedValue();

    const busyTransitions: boolean[] = [];
    const sessionPrompt = vi.fn(async (_text?: string): Promise<void> => undefined);
    const sessionSteer = vi.fn(async () => undefined);
    const sessionFollowUp = vi.fn(async () => undefined);
    const sessionSendUserMessage = vi.fn(async () => undefined);
    const sessionAbort = vi.fn(async () => undefined);

    const state = createDefaultAgentHostState();
    state.extensionsBound = Promise.resolve();
    state.setSessionBusy = (_sid, busy) => {
      busyTransitions.push(busy);
    };
    state.session = {
      sessionId: "sess-abort",
      isStreaming: false,
      model: { provider: "openai", id: "gpt-4o" },
      getSessionStats: () => ({ tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }),
      prompt: sessionPrompt,
      steer: sessionSteer,
      followUp: sessionFollowUp,
      sendUserMessage: sessionSendUserMessage,
      abort: sessionAbort,
    } as never;

    installAgentPrompt({
      state,
      emitPluginEvent: () => undefined,
      emitRendererEvent: () => undefined,
      publicQueueItems: () => [],
    });

    return {
      busyTransitions,
      sessionPrompt,
      sessionSteer,
      sessionFollowUp,
      sessionSendUserMessage,
      sessionAbort,
    };
  }

  it("rejects immediately when pre-aborted across prompt, promptContent, steer, and followUp", async () => {
    const mocks = setupSessionMocks();
    const controller = new AbortController();
    controller.abort(new Error("user cancelled"));

    await expect(prompt("hi", { sessionId: "sess-abort", signal: controller.signal })).rejects.toThrow("user cancelled");
    await expect(promptContent([{ type: "text", text: "hi" }], "queue", { sessionId: "sess-abort", signal: controller.signal })).rejects.toThrow("user cancelled");
    await expect(steer("adjust", { sessionId: "sess-abort", signal: controller.signal })).rejects.toThrow("user cancelled");
    await expect(followUp("next", { sessionId: "sess-abort", signal: controller.signal })).rejects.toThrow("user cancelled");

    expect(mocks.sessionPrompt).not.toHaveBeenCalled();
    expect(mocks.sessionSendUserMessage).not.toHaveBeenCalled();
    expect(mocks.sessionSteer).not.toHaveBeenCalled();
    expect(mocks.sessionFollowUp).not.toHaveBeenCalled();
    expect(mocks.busyTransitions).toEqual([]);
  });

  it("forwards mid-flight aborts to session.abort(), clears busy state, and detaches listeners on completion", async () => {
    const mocks = setupSessionMocks();
    const controller = new AbortController();
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");

    mocks.sessionPrompt.mockImplementation(async () => {
      controller.abort("midflight cancel");
    });

    await expect(prompt("run task", { sessionId: "sess-abort", signal: controller.signal })).rejects.toThrow("midflight cancel");
    expect(mocks.sessionAbort).toHaveBeenCalledTimes(1);
    expect(mocks.busyTransitions).toEqual([true, false]);
    expect(removeSpy).toHaveBeenCalled();

    // Non-aborted completion must also detach abort listener cleanly so later aborts do not trigger old handlers
    const c2 = new AbortController();
    mocks.sessionPrompt.mockResolvedValueOnce(undefined);
    await prompt("clean run", { sessionId: "sess-abort", signal: c2.signal });
    c2.abort();
    expect(mocks.sessionAbort).toHaveBeenCalledTimes(1);
  });

  it("recovers via agent.continue() when pi-coding-agent resolves with a retryable stopReason error", async () => {
    const mocks = setupSessionMocks();
    const stateSession = (await import("../src/agentPrompt")).getSession("sess-abort") as unknown as {
      messages: Array<Record<string, unknown>>;
      agent: {
        replaceMessages: (next: Array<Record<string, unknown>>) => void;
        continue: () => Promise<void>;
      };
    };

    stateSession.messages = [];
    let continueCalls = 0;
    mocks.sessionPrompt.mockImplementation(async (text?: string) => {
      stateSession.messages.push(
        { role: "user", content: text ?? "hello" },
        {
          role: "assistant",
          stopReason: "error",
          errorMessage: "The service is busy right now. Please try again in a moment.",
          content: [],
        },
      );
      return undefined;
    });
    stateSession.agent = {
      replaceMessages: (next) => {
        stateSession.messages = next;
      },
      continue: async () => {
        continueCalls += 1;
        stateSession.messages.push({
          role: "assistant",
          stopReason: "stop",
          content: [{ type: "text", text: "Recovered answer" }],
        });
      },
    };

    await prompt("hello", { sessionId: "sess-abort" });

    expect(mocks.sessionPrompt).toHaveBeenCalledTimes(1);
    expect(continueCalls).toBe(1);
    expect(stateSession.messages).toHaveLength(2);
    expect(stateSession.messages[0]?.role).toBe("user");
    expect(stateSession.messages[1]?.stopReason).toBe("stop");
  });
});
