// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolCallView } from "@app/state/sessionStore";
import { formatToolCardPresentation } from "../../controller/tool/card";
import { isTerminalToolKind, normalizeTerminalInvocation } from "../../controller/terminalInvocation";
import { ToolCallCard } from "../UnifiedChatCard";
import { ThoughtCard } from "../UnifiedChatCardShell";

vi.mock("@app/theme/client", () => ({
  useThemeSnapshot: (sel: (s: { current: () => "light" | "dark" }) => unknown) =>
    sel({ current: () => "dark" }),
}));

vi.mock("../conversationSlots", () => ({
  ConversationMarkdown: ({ text }: { text: string }) => <div data-testid="mock-md">{text}</div>,
}));

afterEach(() => {
  cleanup();
});

describe("ToolCard metadata, Thought deduplication & Bottom Terminal routing", () => {
  it("shows search pattern ahead of path and omits clickable targetPath when read failed", () => {
    const searchTc: ToolCallView = {
      toolCallId: "grep-1",
      title: "grep",
      kind: "grep",
      status: "completed",
      rawInput: { pattern: "decode_imei", path: "C:/Users/Sajala/Downloads/imei/mtk.py" },
      content: [],
    };
    const searchPres = formatToolCardPresentation(searchTc);
    expect(searchPres.target).toBe("decode_imei in mtk.py");

    const failedReadTc: ToolCallView = {
      toolCallId: "read-fail-1",
      title: "read",
      kind: "read",
      status: "failed",
      rawInput: { path: "C:/Users/Sajala/Downloads/imei/mtk_crypto.py", offset: 110, limit: 100 },
      content: [{ type: "text", text: "ENOENT" }],
    };
    const failedPres = formatToolCardPresentation(failedReadTc);
    expect(failedPres.targetPath).toBeUndefined();
    expect(failedPres.displayFileName).toBe("mtk_crypto.py");

    const leakedHintTc: ToolCallView = {
      toolCallId: "read-fail-hint-1",
      title: "read",
      kind: "read",
      status: "failed",
      rawInput: { path: "C:/Users/Sajala/Downloads/imei/mtk_gui.py" },
      content: [
        {
          type: "text",
          text:
            "Error: ENOENT: no such file\n" +
            '<toolRecoveryHint tool="read" streak="1">\ninternal hint\n</toolRecoveryHint>',
        },
      ],
    };
    const { container } = render(<ToolCallCard tc={leakedHintTc} expandMode="expanded" />);
    expect(container.textContent).toContain("ENOENT: no such file");
    expect(container.textContent).not.toContain("<toolRecoveryHint");
    expect(container.textContent).not.toContain("internal hint");
  });

  it("hides headline suffix in expanded ThoughtCard so thought line 1 is never rendered twice", () => {
    const { container } = render(
      <ThoughtCard
        messageId="msg-thought-1"
        part={{ kind: "thought", text: "Checking config first", complete: true }}
        isStreaming={false}
        complete
        isLastPart
      />,
    );

    const card = container.querySelector(".chat-card--thinking")!;
    expect(card).toBeTruthy();
    expect(card.textContent).toContain("Thought · Checking config first");
    const toggle = screen.getByRole("button");
    fireEvent.click(toggle);
    expect(toggle.textContent).not.toContain("Thought · Checking config first");
    expect(screen.getByTestId("mock-md").textContent).toBe("Checking config first");
  });

  it("routes terminal expand action directly to app:open-terminal instead of right ToolSidePanel and recognizes ptySpawn", () => {
    expect(isTerminalToolKind("ptySpawn")).toBe(true);
    expect(isTerminalToolKind("ptySend")).toBe(true);
    expect(isTerminalToolKind("bgStart")).toBe(true);

    const termTc: ToolCallView = {
      toolCallId: "cmd-route-1",
      title: "powershell",
      kind: "powershell",
      status: "completed",
      rawInput: { command: "python mtk.py --help", cwd: "C:/Users/Sajala/Downloads/imei" },
      content: [
        {
          type: "command_output",
          command: "python mtk.py --help",
          output: "MTK Client help output",
          exitCode: 0,
          ptySessionId: "pty-99",
          cwd: "C:/Users/Sajala/Downloads/imei",
        },
      ],
    };

    const norm = normalizeTerminalInvocation(termTc);
    expect(norm.ptySessionId).toBe("pty-99");
    expect(norm.cdDirectory).toBe("C:/Users/Sajala/Downloads/imei");

    const onOpenSidePanel = vi.fn();
    const events: CustomEvent[] = [];
    const onOpenBottomTerminal = (e: Event) => events.push(e as CustomEvent);
    window.addEventListener("app:open-terminal", onOpenBottomTerminal);
    try {
      render(<ToolCallCard tc={termTc} expandMode="compact" onOpen={onOpenSidePanel} />);
      const btn = screen.getByLabelText("Open in bottom terminal");
      fireEvent.click(btn);
      expect(onOpenSidePanel).not.toHaveBeenCalled();
      expect(events).toHaveLength(1);
      expect(events[0]?.detail).toMatchObject({
        ptySessionId: "pty-99",
        command: "python mtk.py --help",
        cwd: "C:/Users/Sajala/Downloads/imei",
        output: "MTK Client help output",
        exitCode: 0,
      });
    } finally {
      window.removeEventListener("app:open-terminal", onOpenBottomTerminal);
    }
  });
});
