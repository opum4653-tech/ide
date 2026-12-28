// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "../Markdown";

const SAMPLE_GITHUB_DOC = [
  "# Roadmap Title",
  "",
  "## Phase One",
  "",
  "| Feature | Priority |",
  "| --- | --- |",
  "| Web Vitals | High |",
  "",
  "- [x] Done task",
  "- [ ] Pending task",
  "",
  "> [!NOTE]",
  "> Verified GitHub callout alert.",
  "",
  "<details><summary>More info</summary>Hidden body with <kbd>Ctrl</kbd></details>",
  "",
  "<script>window.__xss = true;</script>",
].join("\n");

describe("Markdown documentMode & zero-source-flash streaming", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders formatted GFM tables, alerts, details/kbd, and headings synchronously on first paint without <pre> source flash", () => {
    const { container } = render(
      <Markdown complete documentMode theme="light">
        {SAMPLE_GITHUB_DOC}
      </Markdown>,
    );

    expect(container.querySelector("pre")).toBeNull();
    expect(container.querySelector("table")).not.toBeNull();

    const docRoot = container.querySelector(".markdown-body.markdown-body--document");
    expect(docRoot).not.toBeNull();
    expect(container.querySelectorAll("th").length).toBe(2);
    expect(container.querySelectorAll("td").length).toBe(2);

    const checkboxes = container.querySelectorAll<HTMLInputElement>("input[type='checkbox']");
    expect(checkboxes.length).toBe(2);
    expect(checkboxes[0]?.checked).toBe(true);
    expect(checkboxes[1]?.checked).toBe(false);

    const alertBox = container.querySelector(".markdown-alert.markdown-alert-note");
    expect(alertBox).not.toBeNull();
    expect(alertBox?.querySelector("svg.octicon path")).not.toBeNull();

    expect(container.querySelector("details summary")?.textContent).toContain("More info");
    expect(container.querySelector("kbd")?.textContent).toBe("Ctrl");
    expect(container.querySelector("h2")?.id).toContain("phase-one");
    expect(container.querySelector("script")).toBeNull();
  });

  it("self-heals incomplete streaming tokens via remend without leaking raw **, `, or [url syntax", () => {
    const { container } = render(
      <Markdown complete={false} markdownTheme="loose" theme="light">
        {"First paragraph\n\nInspecting **streaming bold text and `inlineCode"}
      </Markdown>,
    );

    expect(container.querySelector("pre")).toBeNull();
    expect(container.querySelector("strong")?.textContent).toContain("streaming bold text");
    expect(container.querySelector("code")?.textContent).toBe("inlineCode");
    expect(container.textContent).not.toContain("**");

    const { container: linkContainer } = render(
      <Markdown complete={false} markdownTheme="loose" theme="light">
        {"Read [architecture guide](https://example.com/unfinished"}
      </Markdown>,
    );
    expect(linkContainer.textContent).toContain("Read architecture guide");
    expect(linkContainer.textContent).not.toContain("[architecture guide]");
  });

  it("renders a diagram skeleton while mermaid fence is streaming instead of flashing raw mermaid source", () => {
    const { container } = render(
      <Markdown complete={false} markdownTheme="loose" theme="light">
        {"```mermaid\ngraph TD;\nA-->B;"}
      </Markdown>,
    );

    expect(container.querySelector(".md-mermaid-loading")).not.toBeNull();
    expect(container.querySelector("pre.md-mermaid-source")).toBeNull();
  });
});
