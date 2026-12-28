// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CriticResultCard } from "../CriticResultCard";
import { GoalStatusBanner } from "../GoalStatusBanner";
import { BtwSideCard } from "../BtwSideCard";
import { SecretRequestCard } from "../SecretRequestCard";
import { EventSignalCard } from "../EventSignalCard";
import { useSessionSignalStore } from "../../controller/sessionSignalStore";

const secretSpy = vi.fn().mockResolvedValue({ ok: true, key: "OPENAI_API_KEY", encrypted: true });

vi.mock("@app/platform/electronApi", () => ({
  listen: vi.fn().mockResolvedValue(() => undefined),
  invoke: vi.fn().mockResolvedValue({}),
}));

vi.mock("@app/contract/ninsorAgentClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@app/contract/ninsorAgentClient")>();
  return {
    ...actual,
    submitSessionSecret: (...args: unknown[]) => secretSpy(...args),
  };
});

afterEach(() => {
  cleanup();
  secretSpy.mockClear();
  useSessionSignalStore.setState({ goals: {}, notices: {}, secretPrompts: {}, btw: {} });
});

describe("Conversation Stage 4 Parity Cards", () => {
  it("renders CriticResultCard with expandable reasons", () => {
    const { getByTestId, getByText } = render(
      <CriticResultCard
        verdict={{
          score: 0.65,
          passed: false,
          reason: "Build succeeded but 1 test needs update",
          missingChecks: ["Update assertion in planWorkflow.test.ts"],
          evaluatedAt: Date.now(),
        }}
      />,
    );

    expect(getByText("Verification Needs Revision")).toBeTruthy();
    fireEvent.click(getByTestId("critic-result-toggle"));
    expect(getByTestId("critic-result-body").textContent).toContain("Update assertion");
  });

  it("renders active GoalStatusBanner and allows stopping", () => {
    const stopSpy = vi.fn();
    useSessionSignalStore.getState().setGoal("s1", {
      objective: "Fix all Vitest failures",
      status: "active",
      runsUsed: 2,
      maxRuns: 8,
      updatedAt: Date.now(),
    });
    const { getByTestId, queryByTestId } = render(<GoalStatusBanner sessionId="s1" onStopGoal={stopSpy} />);
    expect(getByTestId("goal-status-banner").textContent).toContain("Fix all Vitest failures");
    fireEvent.click(getByTestId("goal-status-stop"));
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(queryByTestId("goal-status-banner")).toBeNull();
  });

  it("renders BtwSideCard and SecretRequestCard without writing plaintext into chat", async () => {
    const toastSpy = vi.fn();
    useSessionSignalStore.getState().setBtw("s1", {
      question: "Where is brainDir defined?",
      answer: "packages/runtime/storage/src/paths.ts",
      loading: false,
    });
    useSessionSignalStore.getState().setSecretPrompt("s1", {
      requestId: "sec-1",
      sessionId: "s1",
      key: "OPENAI_API_KEY",
      label: "OpenAI API Key",
    });

    const { getByTestId, getByLabelText } = render(
      <>
        <BtwSideCard sessionId="s1" />
        <SecretRequestCard sessionId="s1" onToast={toastSpy} />
        <EventSignalCard sessionId="s1" />
      </>,
    );

    expect(getByTestId("btw-side-card").textContent).toContain("packages/runtime/storage/src/paths.ts");
    const secretInput = getByLabelText("Secret value for OPENAI_API_KEY") as HTMLInputElement;
    expect(secretInput.type).toBe("password");
    fireEvent.change(secretInput, { target: { value: "sk-test-12345" } });
    fireEvent.click(getByTestId("secret-request-save"));

    await waitFor(() => {
      expect(secretSpy).toHaveBeenCalledWith("OPENAI_API_KEY", "sk-test-12345");
    });

    window.dispatchEvent(
      new CustomEvent("app:session-signal", {
        detail: {
          sessionId: "s1",
          signalType: "hook",
          title: "PreToolUse hook approved bash",
        },
      }),
    );
    await waitFor(() => {
      expect(getByTestId("event-signal-card").textContent).toContain("PreToolUse hook approved bash");
    });
  });
});
