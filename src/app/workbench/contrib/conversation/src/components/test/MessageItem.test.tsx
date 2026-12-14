// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@app/ui-state/session-store";
import { MessageItem } from "../MessageItem";

vi.mock("@app/ui-workbench", () => ({
  MonacoDiffView: () => null,
  MonacoCodePreview: () => null,
  RendererContributionView: () => null,
  RendererSlotView: () => null,
}));
vi.mock("@app/ui-theme/client", () => ({
  useThemeSnapshot: (selector: (s: { current: () => { id: string; isDark: boolean } }) => unknown) =>
    selector({ current: () => ({ id: "light", isDark: false }) }),
}));

describe("MessageItem turn-final footer guard", () => {
  afterEach(() => {
    cleanup();
  });

  const sampleAssistant: ChatMessage = {
    id: "msg-a1",
    role: "assistant",
    parts: [{ kind: "text", text: "Step finished." }],
    complete: true,
    createdAt: Date.now() - 5000,
    completedAt: Date.now(),
  };

  it("hides rewind, feedback, and timestamp footer for intermediate assistant messages", () => {
    const { container } = render(
      <MessageItem
        message={sampleAssistant}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={false}
      />,
    );
    expect(container.querySelector(".msg__footer")).toBeNull();
  });

  it("renders footer on turn-final assistant messages", () => {
    const { container } = render(
      <MessageItem
        message={sampleAssistant}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={true}
      />,
    );
    expect(container.querySelector(".msg__footer")).not.toBeNull();
  });
});
