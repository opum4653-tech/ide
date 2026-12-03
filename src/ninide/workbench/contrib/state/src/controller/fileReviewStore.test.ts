/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it } from "vitest";

import {
  findDecisionForFile,
  isFileChangePending,
  isToolCallUndone,
  normalizeReviewPath,
  useFileReviewStore,
} from "./fileReviewStore";

describe("fileReviewStore persistent Keep / Undo tracking", () => {
  beforeEach(() => {
    useFileReviewStore.getState().resetAll();
  });

  it("normalizes Windows drive casing, slashes, and relative paths against cwd", () => {
    const abs = normalizeReviewPath("C:\\Repo\\src\\App.tsx");
    const lowerSlash = normalizeReviewPath("c:/repo/src/app.tsx");
    const fromRel = normalizeReviewPath("src\\app.tsx", "C:\\Repo\\");
    expect(fromRel).toBe(abs);
    expect(lowerSlash).toBe(abs);
  });

  it("keeps resolved files hidden across session switches and reloads unless a new toolCallId modifies them", () => {
    const store = useFileReviewStore.getState();
    store.hydrateSession("sess-a", [
      {
        path: "C:\\Repo\\src\\app.ts",
        action: "keep",
        toolCallIds: ["tc-1", "tc-2"],
        decidedAt: 1000,
      },
    ]);

    const decisions = useFileReviewStore.getState().decisionsBySession["sess-a"];
    expect(
      isFileChangePending(decisions, { path: "src/app.ts", toolCallIds: ["tc-1", "tc-2"] }, "C:\\Repo"),
    ).toBe(false);
    expect(
      isFileChangePending(decisions, { path: "C:\\Repo\\src\\app.ts", toolCallIds: ["tc-1", "tc-2", "tc-3"] }, "C:\\Repo"),
    ).toBe(true);
    expect(isToolCallUndone(decisions, "src/app.ts", "tc-1", "C:\\Repo")).toBe(false);
  });

  it("marks only undone tool calls as reverted and avoids cross-format false positives", () => {
    const store = useFileReviewStore.getState();
    store.recordDecisions(
      "sess-u",
      [{ path: "src/demo.ts", action: "undo", toolCallIds: ["tc-10"] }],
      "C:\\Work",
    );

    const decisions = useFileReviewStore.getState().decisionsBySession["sess-u"];
    expect(findDecisionForFile(decisions, "C:\\work\\src\\demo.ts")).toMatchObject({ action: "undo" });
    expect(isToolCallUndone(decisions, "C:\\Work\\src\\demo.ts", "tc-10")).toBe(true);
    expect(isToolCallUndone(decisions, "C:\\Work\\src\\demo.ts", "tc-11")).toBe(false);
    expect(
      isFileChangePending(decisions, { path: "C:\\Work\\src\\demo.ts", toolCallIds: ["tc-10", "tc-11"] }),
    ).toBe(true);
  });
});
