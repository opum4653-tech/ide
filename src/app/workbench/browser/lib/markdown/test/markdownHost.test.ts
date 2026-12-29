// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MouseEvent as ReactMouseEvent } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@app/platform/electronApi", () => ({
  invoke: vi.fn(),
  save: vi.fn(),
}));

import { createMarkdownHostConfig } from "../markdownHost";

describe("markdownHost #Lstart-end file navigation", () => {
  it("dispatches app:open-file with line and endLine from pathClickHandler, openCodeLink, and onLinkClick", () => {
    const received: Array<{ path?: string; line?: number; endLine?: number }> = [];
    const listener = (ev: Event) => {
      received.push((ev as CustomEvent<{ path?: string; line?: number; endLine?: number }>).detail);
    };
    window.addEventListener("app:open-file", listener);

    try {
      const config = createMarkdownHostConfig({ cwd: "/repo" });

      config.pathClickHandler?.onPathClick("src/a.ts", "file", { start: 415, end: 490 });
      config.openCodeLink?.("r1", "src/b.ts#L10-25", "file");

      const preventDefault = vi.fn();
      const handled = config.onLinkClick?.({
        href: "src/c.ts#L415-490",
        children: "src/c.ts#L415-490",
        event: { preventDefault } as unknown as ReactMouseEvent<HTMLAnchorElement>,
      });

      expect(handled).toBe(false);
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(received).toEqual([
        { path: "src/a.ts", cwd: "/repo", line: 415, endLine: 490 },
        { path: "src/b.ts", cwd: "/repo", line: 10, endLine: 25 },
        { path: "src/c.ts", cwd: "/repo", line: 415, endLine: 490 },
      ]);
    } finally {
      window.removeEventListener("app:open-file", listener);
    }
  });

  it("resolves document-relative links against currentFilePath while keeping workspace-root links anchored to cwd", () => {
    const received: Array<{ path?: string; line?: number; endLine?: number }> = [];
    const listener = (ev: Event) => {
      received.push((ev as CustomEvent<{ path?: string; line?: number; endLine?: number }>).detail);
    };
    window.addEventListener("app:open-file", listener);

    try {
      const config = createMarkdownHostConfig({
        cwd: "/repo",
        currentFilePath: "/repo/docs/README.md",
      });
      const preventDefault = vi.fn();

      config.onLinkClick?.({
        href: "./architecture.md",
        children: "Architecture",
        event: { preventDefault } as unknown as ReactMouseEvent<HTMLAnchorElement>,
      });
      config.onLinkClick?.({
        href: "../FEATURE_ROADMAP.md",
        children: "Roadmap",
        event: { preventDefault } as unknown as ReactMouseEvent<HTMLAnchorElement>,
      });
      config.onLinkClick?.({
        href: "src/app/editor/WorkspaceEditorPane.tsx#L10-20",
        children: "Editor",
        event: { preventDefault } as unknown as ReactMouseEvent<HTMLAnchorElement>,
      });

      expect(received).toEqual([
        { path: "/repo/docs/architecture.md", cwd: "/repo" },
        { path: "/repo/FEATURE_ROADMAP.md", cwd: "/repo" },
        { path: "src/app/editor/WorkspaceEditorPane.tsx", cwd: "/repo", line: 10, endLine: 20 },
      ]);
    } finally {
      window.removeEventListener("app:open-file", listener);
    }
  });
});
