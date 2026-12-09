/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = resolve(HERE, "../../../../../../..");

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/**
 * These tests lock in the two failure modes that made every skeleton in the app
 * render as a zero-sized, animation-less element:
 *
 *   1. The upstream `react-loading-skeleton` stylesheet being dropped by the bundler
 *      (the library JS shipped, but `skeleton.css` never made it into the bundle).
 *   2. Percentage widths inside flex rows collapsing to zero, because the library's
 *      base style is `width: 100%` with `flex-basis: auto`.
 */
describe("skeleton loading primitives", () => {
  it("imports the official library stylesheet from the module that renders skeletons", () => {
    const source = read("src/app/workbench/contrib/primitives/src/components/Skeleton.tsx");
    expect(source).toContain('from "react-loading-skeleton"');
    expect(source).toContain('import "react-loading-skeleton/dist/skeleton.css"');
  });

  it("imports the library stylesheet from the preserved primitives entry point", () => {
    // `client.ts` survives the bundler's tree-shaking pass, so the side-effect CSS
    // import anchored here guarantees the stylesheet is emitted and linked in the HTML.
    const client = read("src/app/workbench/contrib/primitives/src/controller/client.ts");
    expect(client).toContain("react-loading-skeleton");
  });

  it("declares react-loading-skeleton as a direct runtime dependency", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.dependencies?.["react-loading-skeleton"]).toBeTruthy();
  });

  it("uses pixel widths rather than percentages for flex-row placeholders", () => {
    const source = read("src/app/workbench/contrib/primitives/src/components/Skeleton.tsx");
    // Percentage widths collapse to zero inside a flex row with the library's base style.
    expect(source).toContain("const TEXT_WIDTHS = [248, 208, 232, 168, 224] as const;");
  });

  it("emits the library animation and base styles into the built bundle", () => {
    const rendererDir = join(ROOT, "dist/renderer");
    const assetsDir = join(rendererDir, "assets");
    if (!existsSync(rendererDir)) {
      // Build output is not part of the source tree; skip until `pnpm run build` ran.
      return;
    }
    const cssFiles: string[] = [];
    for (const dir of [rendererDir, assetsDir]) {
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) {
        if (f.endsWith(".css")) cssFiles.push(join(dir, f));
      }
    }
    const css = cssFiles.map((p) => readFileSync(p, "utf8")).join("\n");
    expect(css).toContain("@keyframes react-loading-skeleton");
    expect(css).toMatch(/display:\s*inline-flex/);
    expect(css).toContain("--base-color");
  });
});
