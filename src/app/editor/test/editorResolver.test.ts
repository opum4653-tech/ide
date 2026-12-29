// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
}));

vi.mock("@app/platform/electronApi", () => ({
  invoke: invokeMock,
}));

import { getAlternateEditorViews, resolveEditorContribution } from "../editorResolver";
import { openResource, parseSafeExternalUrl } from "../openerService";
import { useWorkspaceTabsStore } from "../workspaceTabsController";

describe("editorResolver & openerService", () => {
  beforeEach(() => {
    invokeMock.mockClear();
    useWorkspaceTabsStore.setState({
      tabs: [],
      activeTabId: null,
      previewEditorsEnabled: true,
      groupLocked: false,
    });
  });

  it("resolves canonical editor view IDs matching VS Code resolver semantics", () => {
    expect(resolveEditorContribution("src/main.ts").viewId).toBe("monacoCode");
    expect(resolveEditorContribution("src/main.ts", { tabKind: "diff" }).viewId).toBe("monacoDiff");
    expect(resolveEditorContribution("assets/photo.png").viewId).toBe("mediaImage");
    expect(resolveEditorContribution("assets/photo.png").readAsBase64).toBe(true);
    expect(resolveEditorContribution("docs/README.md").viewId).toBe("markdownPreview");
    expect(resolveEditorContribution("docs/spec.pdf").viewId).toBe("pdfPreview");
    expect(resolveEditorContribution("docs/sheet.xlsx").viewId).toBe("officePreview");
    expect(resolveEditorContribution("media/clip.mp3").viewId).toBe("mediaAudio");
    expect(resolveEditorContribution("media/clip.mp4").viewId).toBe("mediaVideo");
    expect(resolveEditorContribution("bin/app.exe").viewId).toBe("binaryFallback");
    expect(resolveEditorContribution("brain/s/widget.html", { isBrainHtmlWidget: true }).viewId).toBe("htmlWidget");
  });

  it("supports SVG alternate views (svgPreview <-> svgSource) loaded as editable XML text", () => {
    expect(getAlternateEditorViews("icons/logo.svg")).toEqual(["svgPreview", "svgSource"]);
    const previewRes = resolveEditorContribution("icons/logo.svg");
    expect(previewRes.viewId).toBe("svgPreview");
    expect(previewRes.readAsBase64).toBe(false);
    expect(previewRes.isEditableText).toBe(true);

    const sourceRes = resolveEditorContribution("icons/logo.svg", { overrideViewId: "svgSource" });
    expect(sourceRes.viewId).toBe("svgSource");
    expect(sourceRes.readAsBase64).toBe(false);
  });

  it("routes safe http/https URLs to shell:open-external and blocks unsafe schemes", async () => {
    expect(parseSafeExternalUrl("https://github.com/microsoft/vscode")?.href).toBe(
      "https://github.com/microsoft/vscode",
    );
    expect(parseSafeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(parseSafeExternalUrl("data:text/html,<script>alert(1)</script>")).toBeNull();

    expect(await openResource("javascript:alert(1)")).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();

    expect(await openResource("https://github.com/microsoft/vscode")).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("shell:open-external", {
      url: "https://github.com/microsoft/vscode",
    });
  });

  it("routes file:// URIs and workspace paths into workspace tabs store", async () => {
    invokeMock.mockResolvedValueOnce("export const ok = true;\n");
    const opened = await openResource("file:///C:/repo/src/index.ts", {
      pinned: true,
      line: 3,
    });
    expect(opened).toBe(true);
    const openedTab = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(openedTab).toMatchObject({
      path: "C:/repo/src/index.ts",
      line: 3,
    });
    expect(openedTab.isPreview).toBeUndefined();
  });
});
