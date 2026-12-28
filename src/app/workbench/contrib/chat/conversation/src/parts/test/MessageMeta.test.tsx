// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MessageMeta } from "../MessageMeta";

describe("MessageMeta", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders relative time and elapsed duration without any model chip", () => {
    const now = Date.now();
    const createdAt = now - 65 * 60_000;
    const durationMs = (26 * 60 + 22) * 1000;

    const { container } = render(
      <MessageMeta
        createdAt={createdAt}
        durationMs={durationMs}
        isStreaming={false}
      />,
    );

    expect(container.querySelector(".msg__meta-time")?.textContent).toBeTruthy();
    expect(container.querySelector(".msg__meta-detail")?.textContent).toContain("26m 22s");
    expect(container.querySelector(".msg__meta-chip--model")).toBeNull();
  });
});
