/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  findUrlSpans,
  getFaviconUrl,
  isSafeHttpUrl,
  textToComposerDoc,
} from "../linkUtils";

describe("composer linkUtils", () => {
  it("validates http/https URLs and derives direct origin favicon URLs", () => {
    expect(isSafeHttpUrl("https://github.com/microsoft/vscode")).toBe(true);
    expect(isSafeHttpUrl("http://example.com/path")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,hi")).toBe(false);

    expect(getFaviconUrl("https://github.com/microsoft/vscode")).toBe(
      "https://github.com/favicon.ico",
    );
    expect(getFaviconUrl("not-a-url")).toBeNull();
  });

  it("detects URLs via linkify-it cleanly alongside Unicode/Bengali text", () => {
    const spans = findUrlSpans("দেখুন https://github.com/microsoft/vscode এবং আরও");
    expect(spans).toHaveLength(1);
    expect(spans[0]!.href).toBe("https://github.com/microsoft/vscode");
  });

  it("converts bare URLs and Markdown links into Tiptap link marks", () => {
    const doc = textToComposerDoc(
      "Visit [VS Code](https://github.com/microsoft/vscode) or https://example.com",
    );
    const para = doc.content?.[0];
    expect(para?.type).toBe("paragraph");
    const nodes = para?.content ?? [];
    expect(nodes).toEqual([
      { type: "text", text: "Visit " },
      {
        type: "text",
        text: "VS Code",
        marks: [{ type: "link", attrs: { href: "https://github.com/microsoft/vscode" } }],
      },
      { type: "text", text: " or " },
      {
        type: "text",
        text: "https://example.com",
        marks: [{ type: "link", attrs: { href: "https://example.com" } }],
      },
    ]);
  });
});
