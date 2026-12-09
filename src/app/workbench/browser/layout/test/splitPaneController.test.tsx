/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  MAX_SPLIT_PANES,
  MIN_PANE_WIDTH_PX,
  countSplitPanes,
  findPaneById,
  getSubtreeMinSize,
  listSplitPanes,
  useSplitPaneStore,
} from "../splitPaneController";
import { SplitPaneHeader } from "../SplitPaneHeader";

describe("splitPaneController (VS Code group model)", () => {
  afterEach(() => {
    cleanup();
    useSplitPaneStore.getState().resetSinglePane(null);
  });

  it("splits same-direction panes into one equal SplitView group up to MAX_SPLIT_PANES and enforces minimum width", () => {
    const store = useSplitPaneStore.getState();
    const initial = listSplitPanes(store.root);
    expect(initial).toHaveLength(1);
    const p1 = initial[0]!.paneId;

    const r1 = store.splitPane(p1, "horizontal");
    expect(r1.ok).toBe(true);
    const r2 = store.splitPane(r1.newPaneId!, "horizontal");
    expect(r2.ok).toBe(true);
    const r3 = store.splitPane(r2.newPaneId!, "horizontal");
    expect(r3.ok).toBe(true);

    const root = useSplitPaneStore.getState().root;
    expect(countSplitPanes(root)).toBe(MAX_SPLIT_PANES);
    expect(root.kind).toBe("group");
    if (root.kind === "group") {
      // All 4 horizontal splits live side-by-side in one flat group for equal VS Code SplitView distribution
      expect(root.children).toHaveLength(4);
      expect(getSubtreeMinSize(root, "horizontal")).toBe(MIN_PANE_WIDTH_PX * 4);
    }

    // 5th split is blocked by hard cap MAX_SPLIT_PANES = 4
    const r4 = store.splitPane(r3.newPaneId!, "vertical");
    expect(r4.ok).toBe(false);
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(MAX_SPLIT_PANES);

    const leaves = listSplitPanes(useSplitPaneStore.getState().root);
    expect(new Set(leaves.map((l) => l.draftKey)).size).toBe(MAX_SPLIT_PANES);
  });

  it("nests orthogonal vertical splits inside horizontal groups and collapses single-child groups on close", () => {
    const store = useSplitPaneStore.getState();
    const p1 = store.activePaneId;
    const r1 = store.splitPane(p1, "horizontal");
    const p2 = r1.newPaneId!;
    const r2 = store.splitPane(p2, "vertical");
    const p3 = r2.newPaneId!;

    const root = useSplitPaneStore.getState().root;
    expect(root.kind).toBe("group");
    if (root.kind === "group") {
      expect(root.direction).toBe("horizontal");
      expect(root.children).toHaveLength(2);
      expect(root.children[1]?.kind).toBe("group");
    }

    const c1 = store.closePane(p3);
    expect(c1.closed).toBe(true);
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(2);
    const c2 = store.closePane(p2);
    expect(c2.closed).toBe(true);
    expect(useSplitPaneStore.getState().root.kind).toBe("leaf");
  });

  it("closes a pane cleanly and promotes sibling session focus while protecting the last pane", () => {
    const store = useSplitPaneStore.getState();
    const p1 = store.activePaneId;
    store.setPaneSession(p1, "sess-alpha");

    const r1 = store.splitPane(p1, "horizontal");
    const p2 = r1.newPaneId!;
    store.setPaneSession(p2, "sess-beta");
    expect(useSplitPaneStore.getState().activePaneId).toBe(p2);

    const closeRes = store.closePane(p2);
    expect(closeRes.closed).toBe(true);
    expect(closeRes.nextActivePaneId).toBe(p1);
    expect(closeRes.nextSessionId).toBe("sess-alpha");
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(1);

    // Cannot close the sole remaining pane
    const lastClose = store.closePane(p1);
    expect(lastClose.closed).toBe(false);
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(1);
  });

  it("migrates pending session IDs and syncs external session selection across split panes", () => {
    const store = useSplitPaneStore.getState();
    const p1 = store.activePaneId;
    store.setPaneSession(p1, "pending-1");

    const r1 = store.splitPane(p1, "horizontal");
    const p2 = r1.newPaneId!;
    store.setPaneSession(p2, "sess-two");

    store.migratePaneSession("pending-1", "real-one");
    expect(findPaneById(useSplitPaneStore.getState().root, p1)?.sessionId).toBe("real-one");

    store.focusPane(p2);
    store.syncExternalSession("real-one");
    expect(useSplitPaneStore.getState().activePaneId).toBe(p1);
    expect(findPaneById(useSplitPaneStore.getState().root, p2)?.sessionId).toBe("sess-two");
  });

  it("toggles maximize and resets maximize automatically on split", () => {
    const store = useSplitPaneStore.getState();
    const p1 = store.activePaneId;
    const r1 = store.splitPane(p1, "horizontal");
    const p2 = r1.newPaneId!;

    store.toggleMaximizePane(p2);
    expect(useSplitPaneStore.getState().maximizedPaneId).toBe(p2);

    store.splitPane(p2, "vertical");
    expect(useSplitPaneStore.getState().maximizedPaneId).toBeNull();
  });
});

describe("SplitPaneHeader dropdown menu", () => {
  afterEach(() => {
    cleanup();
  });

  it("hides Close Panel when single pane, shows Close Panel when split, removes New Chat in Panel, and renders no top-left agent pill", () => {
    const onSplit = vi.fn();
    const onClose = vi.fn();
    const onToggleMaximize = vi.fn();

    const { rerender } = render(
      <SplitPaneHeader
        paneId="pane-1"
        isActive
        isRunning={false}
        canSplit
        canClose={false}
        isMaximized={false}
        onSplit={onSplit}
        onClose={onClose}
        onToggleMaximize={onToggleMaximize}
      />,
    );

    expect(screen.queryByText(/New Agent/i)).toBeNull();
    expect(screen.queryByLabelText(/Close .* panel/i)).toBeNull();

    const trigger = screen.getByTestId("split-pane-menu-pane-1");
    fireEvent.click(trigger);

    const splitDown = screen.getByRole("menuitem", { name: /Split Down/i }) as HTMLButtonElement;
    const splitRight = screen.getByRole("menuitem", { name: /Split Right/i }) as HTMLButtonElement;
    expect(splitDown.disabled).toBe(false);
    expect(splitRight.disabled).toBe(false);
    expect(screen.queryByRole("menuitem", { name: /Close Panel/i })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /New Chat in Panel/i })).toBeNull();

    fireEvent.click(splitRight);
    expect(onSplit).toHaveBeenCalledWith("horizontal");

    rerender(
      <SplitPaneHeader
        paneId="pane-1"
        isActive
        isRunning
        canSplit={false}
        canClose
        isMaximized
        onSplit={onSplit}
        onClose={onClose}
        onToggleMaximize={onToggleMaximize}
      />,
    );

    fireEvent.click(screen.getByTestId("split-pane-menu-pane-1"));
    expect((screen.getByRole("menuitem", { name: /Split Down/i }) as HTMLButtonElement).disabled).toBe(true);
    const closePanel = screen.getByRole("menuitem", { name: /Close Panel/i }) as HTMLButtonElement;
    expect(closePanel.disabled).toBe(false);
    expect(screen.queryByRole("menuitem", { name: /New Chat in Panel/i })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: /Restore Split Layout/i }));
    expect(onToggleMaximize).toHaveBeenCalledTimes(1);
  });
});
