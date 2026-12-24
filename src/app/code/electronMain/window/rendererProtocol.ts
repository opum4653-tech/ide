/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { net, protocol } from "electron";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Like VS Code's `vscode-file://` scheme, the renderer is served from a
// privileged custom scheme instead of `file://`. This lets the browser load
// ES modules and code-split chunks (ES module scripts are blocked over file://).
export const RENDERER_SCHEME = "app-file";
const RENDERER_HOST = "bundle";
const RENDERER_ENTRY = "workbench.html";

export function registerRendererScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: RENDERER_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        codeCache: true,
      },
    },
  ]);
}

export function rendererUrl(): string {
  return `${RENDERER_SCHEME}://${RENDERER_HOST}/${RENDERER_ENTRY}`;
}

export function registerRendererProtocol(rendererIndex: string): void {
  const rootDir = resolve(dirname(rendererIndex));
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : rootDir + sep;
  protocol.handle(RENDERER_SCHEME, (request) => {
    try {
      const url = new URL(request.url);
      const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (!relativePath) {
        return new Response("Not found", { status: 404 });
      }
      const target = resolve(rootDir, relativePath);
      if (!target.startsWith(rootPrefix)) {
        return new Response("Forbidden", { status: 403 });
      }
      return net.fetch(pathToFileURL(target).toString());
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}
