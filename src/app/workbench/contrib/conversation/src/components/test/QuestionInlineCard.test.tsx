// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useQuestionStore } from "@app/state/questionStore";
import { QuestionInlineCard } from "../QuestionInlineCard";

const mockResolve = vi.hoisted(() => vi.fn(async () => ({ ok: true })));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  ninsorAgentResolveQuestion: mockResolve,
}));

describe("QuestionInlineCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useQuestionStore.setState({ queues: {}, lastResolution: {} });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders unlimited questions and options inside a scrollable container without truncating options", () => {
    useQuestionStore.getState().request({
      requestId: "q-req-1",
      sessionId: "sess-1",
      toolCallId: "tc-q-1",
      title: "Test harness scope",
      questions: [
        {
          id: "q1",
          question: "Test page-e konta dekhabo?",
          options: Array.from({ length: 8 }, (_, i) => ({
            label: `Option ${i + 1}`,
            description: `Description ${i + 1}`,
          })),
        },
        {
          id: "q2",
          question: "File gulo kothay thakbe?",
          options: [
            { label: "Scratch", description: "Repo outside" },
            { label: "Public", description: "Inside public/preview" },
          ],
        },
      ],
    });

    const { container } = render(<QuestionInlineCard sessionId="sess-1" />);

    expect(screen.getByText("2 questions")).toBeTruthy();
    expect(container.querySelectorAll(".question-inline-card__option").length).toBe(10);
    expect(container.querySelector(".question-inline-card__body")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit" })).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /Option 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(mockResolve).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("question-resolution-pill").textContent).toContain("Answered");
  });

  it("displays Recommended badge when option is marked recommended", () => {
    useQuestionStore.getState().request({
      requestId: "q-rec-1",
      sessionId: "sess-rec",
      toolCallId: "tc-rec-1",
      title: "Architecture choice",
      questions: [
        {
          id: "q1",
          question: "Choose store",
          options: [
            { label: "SQLite WAL", description: "Recommended storage", recommended: true },
            { label: "JSON", description: "Flat file" },
          ],
        },
      ],
    });

    render(<QuestionInlineCard sessionId="sess-rec" />);
    expect(screen.getByTestId("question-option-recommended").textContent).toBe("Recommended");
  });
});
