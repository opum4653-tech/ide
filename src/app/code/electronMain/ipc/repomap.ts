/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, relative } from "node:path";
import {
  buildWorkspaceRepoMap,
  queryWorkspaceImpact,
  queryWorkspaceSymbols,
  type RepoMapBuildOptions,
  type RepoMapFileSummary,
  type SymbolEntry,
} from "../../../platform/agent/node/context/repoMap";
import { optionalFiniteInteger, optionalString, recordValue, requiredString } from "./validation";
import { wrapIpcHandler } from "./wrap";

export {
  buildWorkspaceRepoMap,
  queryWorkspaceImpact,
  queryWorkspaceSymbols,
  type RepoMapBuildOptions,
  type RepoMapFileSummary,
  type SymbolEntry,
};

export function registerRepoMapIpc(options: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const assertTrusted = async (cwd: string) => {
    if (!isAbsolute(cwd)) throw new Error("repomap: cwd must be an absolute path");
    const root = options.getTrustedRoot();
    const contained = root
      ? (() => {
          const rel = relative(root, cwd);
          return !rel.startsWith("..") && !isAbsolute(rel);
        })()
      : false;
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`repomap: cwd is not a trusted workspace: ${cwd}`);
    }
  };

  wrapIpcHandler("repomap:summary", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:summary payload");
    const cwd = requiredString(input.cwd, "cwd");
    const maxFiles = optionalFiniteInteger(input.maxFiles, "maxFiles", 40, 1, 200);
    await assertTrusted(cwd);
    return buildWorkspaceRepoMap(cwd, maxFiles);
  });

  wrapIpcHandler("repomap:symbols", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:symbols payload");
    const cwd = requiredString(input.cwd, "cwd");
    const query = typeof input.query === "string" ? input.query.trim() : "";
    const limit = optionalFiniteInteger(input.limit, "limit", 120, 1, 400);
    await assertTrusted(cwd);
    return { symbols: await queryWorkspaceSymbols(cwd, query, limit) };
  });

  wrapIpcHandler("repomap:impact", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:impact payload");
    const cwd = requiredString(input.cwd, "cwd");
    const target = optionalString(input.target, "target");
    const fromFile = optionalString(input.fromFile, "fromFile");
    const limit = optionalFiniteInteger(input.limit, "limit", 60, 1, 200);
    await assertTrusted(cwd);
    return queryWorkspaceImpact(cwd, { target, fromFile, limit });
  });
}
