/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage } from "@app/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deriveFallbackSessionTitle,
  generateSessionTitle,
  isPlaceholderTitleName,
  normalizeGeneratedSessionTitle,
} from "../../../../node/brain/controller/sessionTitler";
import { BrainAgentController } from "../../../../node/brain/controller/agentController";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("sessionTitler & BrainAgentController auto-titling", () => {
  it("normalizes model titles cleanly without leaving quotes, think blocks, or mid-word junk", () => {
    expect(isPlaceholderTitleName("App")).toBe(true);
    expect(isPlaceholderTitleName("New Chat")).toBe(true);
    expect(isPlaceholderTitleName("Laravel SEO Review")).toBe(false);

    expect(
      normalizeGeneratedSessionTitle('<think>thinking</think>\n"Website Diff & Codebase Review."'),
    ).toBe("Website Diff & Codebase Review");

    const veryLong =
      "Refactor Laravel Blade Partials and Backend SEO Service Layer Across All Views Quickly";
    const normalizedLong = normalizeGeneratedSessionTitle(veryLong);
    expect(normalizedLong.length).toBeLessThanOrEqual(64);
    expect(normalizedLong).not.toMatch(/\s$/);
  });

  it("uses modelInvoker semantic title and falls back smartly without copying raw 'review koro'", async () => {
    const modelTitle = await generateSessionTitle({
      userText: "review koro",
      assistantText: "Checked git diff and Laravel SEO service refactor.",
      toolsUsed: ["git_status", "read_file"],
      cwd: "C:/repo/website",
      modelInvoker: async () => "  Laravel SEO Refactor Review  ",
    });
    expect(modelTitle).toBe("Laravel SEO Refactor Review");

    const fallbackTitle = deriveFallbackSessionTitle({
      userText: "review koro",
      assistantText: "Looked through git diff and controller files.",
      toolsUsed: ["git_status", "read_file"],
      cwd: "C:/repo/website",
    });
    expect(fallbackTitle).toBe("website Diff & Code Review");
    expect(fallbackTitle.toLowerCase()).not.toContain("review koro");
  });

  it("generates and emits semantic title once on agent_settled when session still has placeholder name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brain-title-"));
    tempDirs.push(dir);
    const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
    try {
      const storage = createBrainStorageFromDriver(opened.driver);

      const emitted: Array<{ sessionId: string; title: string }> = [];
      let currentSessionName: string | undefined = "App";
      const modelInvoker = vi.fn(async () => "Website Backend Diff Review");

      const controller = new BrainAgentController({
        storage,
        modelInvoker,
        shouldAutoTitleSession: () => isPlaceholderTitleName(currentSessionName),
        onSessionTitle: (ev) => {
          currentSessionName = ev.title;
          emitted.push(ev);
        },
      });

      const handlers = new Map<string, (ev: unknown, ctx: unknown) => Promise<unknown>>();
      const mockPi = {
        on: (name: string, fn: (ev: unknown, ctx: unknown) => Promise<unknown>) => handlers.set(name, fn),
        registerTool: () => undefined,
        registerCommand: () => undefined,
      };
      controller.registerExtension(mockPi as never, dir);

      const ctx = { cwd: dir, sessionManager: { getSessionId: () => "sess-auto-1" } };
      await handlers.get("agent_start")?.({}, ctx);
      await handlers.get("agent_end")?.(
        {
          messages: [
            { role: "user", content: "review koro" },
            { role: "assistant", content: [{ type: "text", text: "Reviewed backend refactor & git diff." }] },
          ],
        },
        ctx,
      );
      await handlers.get("agent_settled")?.({}, ctx);
      await vi.waitFor(() => expect(emitted).toHaveLength(1));

      expect(emitted[0]).toEqual({ sessionId: "sess-auto-1", title: "Website Backend Diff Review" });
      expect(modelInvoker).toHaveBeenCalledTimes(1);

      // Second turn must not overwrite the established or user-renamed title.
      await handlers.get("agent_settled")?.({}, ctx);
      await new Promise((r) => setTimeout(r, 30));
      expect(emitted).toHaveLength(1);
      controller.dispose();
    } finally {
      await closeStorage(opened);
    }
  });
});
