/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Skeleton, SkeletonCard, SkeletonCardGrid, SkeletonShapeBlock } from "../Skeleton";

describe("SkeletonCard and extended SkeletonShapeBlock presets", () => {
  it("renders SkeletonCard variants using official react-loading-skeleton nodes", () => {
    for (const variant of ["media", "showcase", "catalog", "feature", "row", "project", "assistant", "directory"] as const) {
      const { container, unmount } = render(<SkeletonCard variant={variant} />);
      expect(container.querySelectorAll(".react-loading-skeleton").length).toBeGreaterThan(0);
      unmount();
    }
  });

  it("renders SkeletonCardGrid with accessible status metadata and requested count", () => {
    render(<SkeletonCardGrid variant="catalog" columns={2} count={4} label="Loading marketplace" />);
    const grid = screen.getByRole("status", { name: "Loading marketplace" });
    expect(grid.getAttribute("aria-busy")).toBe("true");
    expect(grid.children.length).toBe(4);
  });

  it("renders masonry media skeleton grid with zero fake avatars or text lines", () => {
    const { container } = render(
      <SkeletonCardGrid variant="media" columns="masonry" count={3} label="Loading media" />,
    );
    const grid = screen.getByRole("status", { name: "Loading media" });
    expect(grid.children.length).toBe(3);
    expect(container.querySelectorAll(".react-loading-skeleton").length).toBe(3);
  });

  it("renders chat-thread, settings-group, and diff-lines shape presets", () => {
    const chat = render(<SkeletonShapeBlock shape="chat-thread" count={2} />);
    expect(screen.getByRole("status", { name: "Loading conversation" }).getAttribute("aria-busy")).toBe("true");
    expect(chat.container.querySelectorAll(".react-loading-skeleton").length).toBeGreaterThanOrEqual(8);
    chat.unmount();

    const settings = render(<SkeletonShapeBlock shape="settings-group" count={4} />);
    expect(screen.getByRole("status", { name: "Loading settings" }).getAttribute("aria-busy")).toBe("true");
    expect(settings.container.querySelectorAll(".react-loading-skeleton").length).toBeGreaterThanOrEqual(15);
    settings.unmount();

    const diff = render(<SkeletonShapeBlock shape="diff-lines" count={5} />);
    expect(screen.getByRole("status", { name: "Loading diff" }).getAttribute("aria-busy")).toBe("true");
    expect(diff.container.querySelectorAll(".react-loading-skeleton").length).toBe(15);
    diff.unmount();

    const rows = render(<SkeletonShapeBlock shape="settings-rows" count={3} />);
    expect(screen.getByRole("status", { name: "Loading section" }).getAttribute("aria-busy")).toBe("true");
    expect(rows.container.querySelectorAll(".react-loading-skeleton").length).toBe(9);
    rows.unmount();

    const preview = render(<SkeletonShapeBlock shape="preview-page" count={5} />);
    expect(screen.getByRole("status", { name: "Loading preview" }).getAttribute("aria-busy")).toBe("true");
    expect(preview.container.querySelectorAll(".react-loading-skeleton").length).toBe(6);
    preview.unmount();

    const sheet = render(<SkeletonShapeBlock shape="sheet-grid" count={4} />);
    expect(screen.getByRole("status", { name: "Loading spreadsheet" }).getAttribute("aria-busy")).toBe("true");
    expect(sheet.container.querySelectorAll(".react-loading-skeleton").length).toBe(16);
    sheet.unmount();

    const entries = render(<SkeletonShapeBlock shape="entry-list" count={3} />);
    expect(entries.container.querySelectorAll(".react-loading-skeleton").length).toBe(9);
    entries.unmount();

    const accordion = render(<SkeletonShapeBlock shape="accordion-list" count={4} />);
    expect(screen.getByRole("status", { name: "Loading templates" }).getAttribute("aria-busy")).toBe("true");
    expect(accordion.container.querySelectorAll(".react-loading-skeleton").length).toBe(16);
    accordion.unmount();
  });

  it("propagates container wrapper sizing on aspect-ratio media cards and omits br inside inline skeletons", () => {
    const media = render(<SkeletonCard variant="media" aspectRatio="16 / 9" />);
    const mediaNode = media.container.querySelector(".react-loading-skeleton");
    expect(mediaNode?.parentElement?.className).toContain("fillContainer");
    expect((mediaNode as HTMLElement | null)?.style.height).toBe("100%");
    media.unmount();

    const inlineWrap = render(<Skeleton inline width={24} height={12} />);
    expect(inlineWrap.container.querySelectorAll("br").length).toBe(0);
    inlineWrap.unmount();
  });
});
