/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MediaLibraryStore,
  captureGeneratedMedia,
  captureMediaParts,
  resetMediaLibraryForTests,
} from "../../../node/sessions/mediaLibrary";

const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "media-library-test-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  resetMediaLibraryForTests();
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

describe("MediaLibraryStore", () => {
  it("saves, lists, reads, dedupes and removes media", async () => {
    const store = new MediaLibraryStore(tempRoot());
    const saved = await store.save({ source: "upload", mediaType: "image/png", data: PNG_BASE64, name: "shot.png", sessionId: "s1" });
    expect(saved).not.toBeNull();
    expect(saved?.kind).toBe("image");
    expect(saved?.source).toBe("upload");
    expect(saved?.name).toBe("shot.png");

    const duplicate = await store.save({ source: "generated", mediaType: "image/png", data: PNG_BASE64 });
    expect(duplicate?.id).toBe(saved?.id);

    const list = await store.list();
    expect(list).toHaveLength(1);

    const read = await store.read(saved!.id);
    expect(read.data.toString("base64")).toBe(PNG_BASE64);

    expect(await store.remove(saved!.id)).toBe(true);
    expect(await store.list()).toHaveLength(0);
  });

  it("rejects unsupported media types", async () => {
    const store = new MediaLibraryStore(tempRoot());
    expect(await store.save({ source: "upload", mediaType: "application/pdf", data: PNG_BASE64 })).toBeNull();
  });

  it("captures uploaded and generated image parts", async () => {
    resetMediaLibraryForTests(tempRoot());
    await captureMediaParts(
      [{ type: "text", text: "hi" }, { type: "image", mediaType: "image/png", data: PNG_BASE64, name: "upload.png" }],
      "upload",
      "s1",
    );
    captureGeneratedMedia({ content: [{ type: "image", mimeType: "image/png", data: `data:image/png;base64,${PNG_BASE64}` }] }, "s1");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const { mediaLibrary } = await import("../../../node/sessions/mediaLibrary");
    const list = await mediaLibrary().list();
    expect(list).toHaveLength(1);
    expect(list[0]?.source).toBe("upload");
  });
});
