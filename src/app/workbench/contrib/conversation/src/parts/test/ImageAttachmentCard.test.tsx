// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  ComposerImageStrip,
  isImageAttachment,
  MessageImageGallery,
} from "../ImageAttachmentCard";

afterEach(cleanup);

describe("isImageAttachment", () => {
  it("detects image parts by mediaType even when filename has no extension", () => {
    expect(isImageAttachment({ name: "attachment", mediaType: "image/png" })).toBe(true);
    expect(isImageAttachment({ mediaType: "image/webp" })).toBe(true);
  });

  it("falls back to filename extension when mediaType is missing", () => {
    expect(isImageAttachment({ name: "photo.jpg" })).toBe(true);
    expect(isImageAttachment({ name: "report.pdf", mediaType: "application/pdf" })).toBe(false);
    expect(isImageAttachment({ name: "notes.txt", mediaType: "text/plain" })).toBe(false);
  });
});

describe("ComposerImageStrip", () => {
  it("renders borderless image thumbnails, handles remove, and opens preview modal", () => {
    const onRemove = vi.fn();
    render(
      <ComposerImageStrip
        images={[
          { id: "img-1", name: "first.png", mediaType: "image/png", data: "AAAA" },
          { id: "img-2", name: "second.png", mediaType: "image/png", data: "BBBB" },
        ]}
        onRemove={onRemove}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove first.png" }));
    expect(onRemove).toHaveBeenCalledWith("img-1");

    fireEvent.click(screen.getByRole("button", { name: "Preview first.png" }));
    expect(screen.getByRole("dialog", { name: "first.png" })).toBeTruthy();
    expect(screen.getByText("1 / 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next image" }));
    expect(screen.getByText("2 / 2")).toBeTruthy();
  });
});

describe("MessageImageGallery", () => {
  it("uses single layout for one image and grid layout for multiple images", () => {
    const { rerender } = render(
      <MessageImageGallery
        images={[{ name: "solo.png", mediaType: "image/png", data: "AAAA" }]}
      />,
    );
    expect(document.querySelector(".msg-images--single")).toBeTruthy();

    rerender(
      <MessageImageGallery
        images={[
          { name: "one.png", mediaType: "image/png", data: "AAAA" },
          { name: "two.png", mediaType: "image/png", data: "BBBB" },
        ]}
      />,
    );
    expect(document.querySelector(".msg-images--grid")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Preview two.png" }));
    expect(screen.getByText("2 / 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
