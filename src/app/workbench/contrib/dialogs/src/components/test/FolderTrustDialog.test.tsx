// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";

const { folderTrustRespondMock } = vi.hoisted(() => ({
  folderTrustRespondMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  folderTrustRespond: folderTrustRespondMock,
}));

import { FolderTrustDialog } from "../FolderTrustDialog";

describe("FolderTrustDialog", () => {
  it("renders official VS Code monaco-dialog-box structure inside ModalShell", async () => {
    const onResolve = vi.fn();
    const { getByTestId, getByText } = render(
      <FolderTrustDialog request={{ cwd: "C:/repo/demo" }} onResolve={onResolve} />,
    );

    const dialogBox = getByTestId("folder-trust-dialog");
    expect(dialogBox.classList.contains("monaco-dialog-box")).toBe(true);
    expect(dialogBox.querySelector(".dialog-message-row")).not.toBeNull();
    expect(dialogBox.querySelector(".dialog-buttons-row > .dialog-buttons")).not.toBeNull();

    fireEvent.click(getByText("Trust Workspace"));
    await waitFor(() => expect(onResolve).toHaveBeenCalledWith(true));
    expect(folderTrustRespondMock).toHaveBeenCalledWith("C:/repo/demo", true);
  });
});
