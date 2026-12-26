// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactPlanBar } from "../ArtifactPlanBar";
import { useSessionStore } from "@app/state/sessionStore";

const approveSpy = vi.fn().mockResolvedValue({ ok: true });
const reviseSpy = vi.fn().mockResolvedValue({ ok: true });

vi.mock("@app/contract/ninsorAgentClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@app/contract/ninsorAgentClient")>();
  return {
    ...actual,
    ninsorAgentApprovePlan: (...args: unknown[]) => approveSpy(...args),
    ninsorAgentRevisePlan: (...args: unknown[]) => reviseSpy(...args),
  };
});

describe("ArtifactPlanBar Review and Proceed workflow", () => {
  beforeEach(() => {
    approveSpy.mockClear();
    reviseSpy.mockClear();
    useSessionStore.setState({
      sessionId: "sess-plan-ui",
      planProposals: {
        "sess-plan-ui": {
          planId: "plan-1",
          sessionId: "sess-plan-ui",
          title: "Implementation Plan",
          markdown: "# Plan\n- Step 1",
          planFilePath: "C:/data/brain/sess-plan-ui/implementation_plan.md",
          affectedFiles: [],
          steps: [{ content: "Step 1", status: "pending" }],
          status: "awaiting_approval",
          updatedAt: Date.now(),
        },
      },
    });
  });

  it("renders Review dropdown + Proceed button and dispatches ninsorAgentApprovePlan and ninsorAgentRevisePlan", async () => {
    const onToast = vi.fn();
    const { getByTestId, getByLabelText } = render(
      <ArtifactPlanBar
        tab={{
          id: "file:C:/data/brain/sess-plan-ui/implementation_plan.md",
          kind: "file",
          path: "C:/data/brain/sess-plan-ui/implementation_plan.md",
          title: "implementation_plan.md",
          language: "markdown",
          isBrainArtifact: true,
          content: "# Plan",
          savedContent: "# Plan",
          loading: false,
          saving: false,
        }}
        onClose={vi.fn()}
        onToast={onToast}
      />,
    );

    fireEvent.click(getByTestId("artifact-plan-review-trigger"));
    fireEvent.click(getByTestId("artifact-plan-review-comment"));
    const input = getByLabelText("Plan review comment") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Split stage 2 into two steps" } });
    fireEvent.click(getByTestId("artifact-plan-review-submit"));

    await waitFor(() => {
      expect(reviseSpy).toHaveBeenCalledWith("sess-plan-ui", "Split stage 2 into two steps", "plan-1");
    });

    fireEvent.click(getByTestId("artifact-plan-proceed"));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith("sess-plan-ui", "plan-1");
    });
  });
});
