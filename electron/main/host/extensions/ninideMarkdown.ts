/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

const ninideMarkdown: ExtensionFactory = (pi: ExtensionAPI) => {

  const api = pi as unknown as {
    registerMarkdownTransformer?: (transformer: {
      transformAssistant?: (markdown: string) => string | Promise<string>;
      transformUser?: (markdown: string) => string | Promise<string>;
    }) => void;
    registerMessageRenderer?: (
      customType: string,
      renderer: (message: unknown, ctx: unknown) => unknown,
    ) => void;
  };

  if (typeof api.registerMarkdownTransformer === "function") {
    api.registerMarkdownTransformer({

      transformAssistant: (md: string) => md,
      transformUser: (md: string) => md,
    });
  }

  if (typeof api.registerMessageRenderer === "function") {
    api.registerMessageRenderer(
      "ninide_markdown",
      (_message, _ctx) => {

        return null;
      },
    );
  }
};

export default ninideMarkdown;
