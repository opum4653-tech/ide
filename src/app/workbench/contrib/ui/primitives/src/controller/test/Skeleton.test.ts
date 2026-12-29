/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("skeleton loading primitives", () => {
  it("imports the official library stylesheet once at the top of globals.css before theme overrides", () => {
    const globals = read("src/app/workbench/browser/styles/globals.css");
    const importIdx = globals.indexOf('@import "react-loading-skeleton/dist/skeleton.css";');
    const overrideIdx = globals.indexOf(":root .react-loading-skeleton");
    expect(importIdx).toBeGreaterThanOrEqual(0);
    expect(overrideIdx).toBeGreaterThan(importIdx);
    expect(globals).toContain("--wb-skeleton-base:");
    expect(globals).toContain("--wb-skeleton-highlight:");
    expect(globals).toContain("--animation-duration: var(--wb-skeleton-duration);");
    expect(globals).not.toContain("#e8e8e8");
    expect(globals).not.toContain("#f7f7f7");

    const skeletonSource = read("src/app/workbench/contrib/ui/primitives/src/components/Skeleton.tsx");
    expect(skeletonSource).toContain('from "react-loading-skeleton"');
    expect(skeletonSource).not.toContain('import "react-loading-skeleton/dist/skeleton.css"');

    const clientSource = read("src/app/workbench/contrib/ui/primitives/src/controller/client.ts");
    expect(clientSource).not.toContain('import "react-loading-skeleton/dist/skeleton.css"');
  });

  it("defines opaque Light and Dark theme skeleton tokens after the VS Code theme bridge", () => {
    const globals = read("src/app/workbench/browser/styles/globals.css");
    expect(globals).toContain(
      "--wb-skeleton-base: color-mix(in srgb, var(--wb-text-strong) 9%, var(--wb-bg-primary));",
    );
    expect(globals).toContain(
      "--wb-skeleton-base: color-mix(in srgb, var(--wb-palette-white-100) 10%, var(--wb-bg-primary));",
    );
    expect(globals).toContain(
      "--wb-skeleton-highlight: color-mix(in srgb, var(--wb-palette-white-100) 18%, var(--wb-bg-primary));",
    );
    expect(globals).toContain("--wb-skeleton-card-bg:");
  });

  it("declares react-loading-skeleton in package.json (bundled by Vite into renderer)", () => {
    const pkg = JSON.parse(read("package.json"));
    const declared = pkg.dependencies?.["react-loading-skeleton"] ?? pkg.devDependencies?.["react-loading-skeleton"];
    expect(declared).toBeTruthy();
  });

  it("uses pixel widths rather than percentages for flex-row placeholders", () => {
    const source = read("src/app/workbench/contrib/ui/primitives/src/components/Skeleton.tsx");
    expect(source).toContain("const TEXT_WIDTHS = [248, 208, 232, 168, 224] as const;");
  });

  it("emits the library animation and theme variables into the built bundle", () => {
    const rendererDir = join(ROOT, "dist/renderer");
    const assetsDir = join(rendererDir, "assets");
    if (!existsSync(rendererDir)) return;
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
    expect(css).toContain("--wb-skeleton-base");
    expect(css).toContain("--wb-skeleton-highlight");
  });
});
