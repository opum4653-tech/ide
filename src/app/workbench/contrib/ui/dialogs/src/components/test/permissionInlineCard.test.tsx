// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionInlineCard, assessPermissionRisk } from "../PermissionDialog";
import { usePermissionStore } from "@app/state/permissionStore";

const resolvePermSpy = vi.fn().mockResolvedValue({ ok: true });

vi.mock("@app/contract/ninsorAgentClient", () => ({
  ninsorAgentResolvePermission: (...args: unknown[]) => resolvePermSpy(...args),
}));

beforeEach(() => {
  resolvePermSpy.mockClear();
  usePermissionStore.setState({ queues: {} });
});

afterEach(() => {
  cleanup();
});

describe("PermissionInlineCard RiskAlert and confirmation shortcuts", () => {
  it("flags destructive shell commands as HIGH risk and confirms on Ctrl+Enter", async () => {
    expect(assessPermissionRisk("Run command", { command: "rm -rf ./dist" })).toBe("high");
    expect(assessPermissionRisk("Git push", { command: "git push origin main" })).toBe("medium");
    expect(assessPermissionRisk("Read file", { path: "README.md" })).toBe("low");

    usePermissionStore.getState().request({
      requestId: "perm-1",
      sessionId: "sess-perm",
      toolCallId: "tc-1",
      toolKind: "run_terminal_command",
      title: "Run destructive cleanup command?",
      rawInput: { command: "rm -rf ./tmp-build" },
      options: [
        { optionId: "allow", title: "Allow", kind: "allow" },
        { optionId: "deny", title: "Deny", kind: "deny" },
      ],
    });

    const { getByTestId } = render(<PermissionInlineCard sessionId="sess-perm" />);
    expect(getByTestId("risk-alert-high").textContent).toContain("High Risk");

    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(resolvePermSpy).toHaveBeenCalledWith("perm-1", { optionId: "allow", cancelled: false });
    });
  });

  it("denies permission on Ctrl+Shift+Backspace", async () => {
    usePermissionStore.getState().request({
      requestId: "perm-2",
      sessionId: "sess-perm",
      toolCallId: "tc-2",
      toolKind: "edit",
      title: "Write file",
      rawInput: { path: "package.json" },
      options: [
        { optionId: "allow", title: "Allow", kind: "allow" },
        { optionId: "deny", title: "Deny", kind: "deny" },
      ],
    });

    render(<PermissionInlineCard sessionId="sess-perm" />);
    fireEvent.keyDown(window, { key: "Backspace", ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(resolvePermSpy).toHaveBeenCalledWith("perm-2", { optionId: "deny", cancelled: true });
    });
  });
});
