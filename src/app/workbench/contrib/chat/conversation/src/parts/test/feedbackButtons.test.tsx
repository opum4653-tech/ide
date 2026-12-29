// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useFeedbackStore } from "@app/state/feedbackStore";
import { FeedbackButtons } from "../FeedbackButtons";

describe("FeedbackButtons single menu control", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useFeedbackStore.getState().__replace({});
  });

  afterEach(() => {
    cleanup();
  });

  it("renders one feedback icon button and opens Good/Bad response options matching ChatGPT", () => {
    render(<FeedbackButtons sessionId="sess-1" messageId="msg-1" />);

    expect(screen.queryByRole("button", { name: "Like" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Dislike" })).toBeNull();

    const trigger = screen.getByTestId("msg-feedback-trigger");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("msg-feedback-good").textContent).toContain("Good response");
    expect(screen.getByTestId("msg-feedback-bad").textContent).toContain("Bad response");
  });

  it("records Good response rating, toggles off on repeat click, and supports Bad response", () => {
    render(<FeedbackButtons sessionId="sess-2" messageId="msg-2" />);

    fireEvent.click(screen.getByTestId("msg-feedback-trigger"));
    fireEvent.click(screen.getByTestId("msg-feedback-good"));

    expect(useFeedbackStore.getState().getRating("sess-2", "msg-2")?.rating).toBe("up");
    expect(screen.getByRole("dialog", { name: "Message Feedback" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByTestId("msg-feedback-trigger"));
    fireEvent.click(screen.getByTestId("msg-feedback-good"));
    expect(useFeedbackStore.getState().getRating("sess-2", "msg-2")).toBeNull();

    fireEvent.click(screen.getByTestId("msg-feedback-trigger"));
    fireEvent.click(screen.getByTestId("msg-feedback-bad"));
    expect(useFeedbackStore.getState().getRating("sess-2", "msg-2")?.rating).toBe("down");
  });
});
